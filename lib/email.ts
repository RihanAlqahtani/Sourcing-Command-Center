import nodemailer, { type Transporter } from "nodemailer";
import { getGraphAppToken, graphAppConfig, humanizeGraphError } from "./microsoft-graph";

/**
 * Transactional-email layer for Sourcing Command Center.
 *
 * Used by:
 *   - Reminder creation  (confirmation email to the creator)
 *   - Reminder-due sweep (alert email to the creator)
 *
 * Transport is chosen by env var MAIL_SEND_PROVIDER:
 *   microsoft  → Microsoft Graph /users/{from}/sendMail (recommended; reuses
 *                the app registration already used for mailbox read)
 *   smtp       → Any SMTP server via nodemailer (SMTP_HOST etc.)
 *   (unset)    → Auto: prefer microsoft if Azure creds + MAIL_SEND_FROM_ADDRESS
 *                are present, else smtp if SMTP_HOST is set, else no-op.
 *
 * Either transport skips cleanly (warns + returns {ok:false, skipped:true})
 * when credentials are absent, so the rest of the system never blocks on mail.
 */

export interface SendResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  provider?: "microsoft" | "smtp" | "none";
}

export interface EmailPayload {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

interface MailSender {
  name: "microsoft" | "smtp";
  send(p: EmailPayload): Promise<SendResult>;
}

// ---- Transport selection --------------------------------------------------

function pickSender(): MailSender | null {
  const explicit = (process.env.MAIL_SEND_PROVIDER || "").toLowerCase();
  if (explicit === "microsoft") return microsoftSender();
  if (explicit === "smtp") return smtpSender();

  // Auto: prefer microsoft if both Azure and a from address are present.
  if (graphAppConfig() && process.env.MAIL_SEND_FROM_ADDRESS) return microsoftSender();
  if (process.env.SMTP_HOST) return smtpSender();
  return null;
}

// ---- Microsoft Graph sender ----------------------------------------------

function microsoftSender(): MailSender | null {
  const cfg = graphAppConfig();
  const from = process.env.MAIL_SEND_FROM_ADDRESS?.trim();
  if (!cfg || !from) return null;

  return {
    name: "microsoft",
    async send(p: EmailPayload): Promise<SendResult> {
      const token = await getGraphAppToken(cfg);
      const payload = {
        message: {
          subject: p.subject,
          body: {
            contentType: p.html ? "HTML" : "Text",
            content: p.html ?? p.text,
          },
          toRecipients: [{ emailAddress: { address: p.to } }],
        },
        saveToSentItems: false,
      };

      let res: Response;
      try {
        res = await fetch(
          `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/sendMail`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
          },
        );
      } catch (err) {
        console.error(`[email:microsoft] network error: ${(err as Error).message}`);
        return { ok: false, provider: "microsoft", reason: (err as Error).message };
      }
      if (res.status === 202) return { ok: true, provider: "microsoft" };
      const text = await res.text().catch(() => "");
      const err = humanizeGraphError(res.status, text, {
        action: `send mail from ${from}`,
        target: from,
      });
      console.error(`[email:microsoft] ${err.message}`);
      return { ok: false, provider: "microsoft", reason: err.message };
    },
  };
}

// ---- SMTP sender (nodemailer) --------------------------------------------

declare global {
  // eslint-disable-next-line no-var
  var __sccMailTransporter: Transporter | undefined;
}

function smtpSender(): MailSender | null {
  if (!process.env.SMTP_HOST) return null;

  return {
    name: "smtp",
    async send(p: EmailPayload): Promise<SendResult> {
      const transporter = getOrCreateSmtpTransporter();
      const from =
        process.env.EMAIL_FROM || "Sourcing Command Center <no-reply@3lines.com.sa>";
      try {
        await transporter.sendMail({
          from,
          to: p.to,
          subject: p.subject,
          text: p.text,
          html: p.html,
        });
        return { ok: true, provider: "smtp" };
      } catch (err) {
        console.error(`[email:smtp] send failed → to=${p.to}: ${(err as Error).message}`);
        return { ok: false, provider: "smtp", reason: (err as Error).message };
      }
    },
  };
}

function getOrCreateSmtpTransporter(): Transporter {
  if (globalThis.__sccMailTransporter) return globalThis.__sccMailTransporter;
  const port = Number(process.env.SMTP_PORT || 587);
  const secure =
    process.env.SMTP_SECURE === "true" ||
    (process.env.SMTP_SECURE === undefined && port === 465);
  const t = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" }
      : undefined,
  });
  if (process.env.NODE_ENV !== "production") globalThis.__sccMailTransporter = t;
  return t;
}

// ---- Public API ----------------------------------------------------------

export async function sendEmail(p: EmailPayload): Promise<SendResult> {
  const sender = pickSender();
  if (!sender) {
    console.warn(
      `[email] SKIPPED (no mail transport configured) → to=${p.to} subject="${p.subject}". ` +
        `Set MAIL_SEND_PROVIDER=microsoft + MAIL_SEND_FROM_ADDRESS, or SMTP_HOST+SMTP_USER+SMTP_PASS.`,
    );
    return { ok: false, skipped: true, reason: "no_transport", provider: "none" };
  }
  return sender.send(p);
}

export function describeActiveSender(): string {
  const sender = pickSender();
  if (!sender) return "none (no mail transport configured)";
  if (sender.name === "microsoft") {
    return `microsoft graph (from: ${process.env.MAIL_SEND_FROM_ADDRESS})`;
  }
  return `smtp (${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587})`;
}

// ---- Templates (unchanged) -----------------------------------------------

function appUrl(path: string): string {
  const base = (process.env.NEXTAUTH_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export function buildReminderConfirmationEmail(input: {
  recipientName: string;
  threadSubject: string;
  supplier: string | null;
  remindAt: Date;
  note: string | null;
  threadId: string;
}) {
  const link = appUrl(`/threads/${input.threadId}`);
  const whenLocal = input.remindAt.toLocaleString();
  const supplierLine = input.supplier ? `Supplier: ${input.supplier}\n` : "";
  const noteLine = input.note ? `Note: ${input.note}\n` : "";

  const text =
    `Hi ${input.recipientName.split(" ")[0]},\n\n` +
    `Your reminder has been scheduled.\n\n` +
    `Thread: ${input.threadSubject}\n` +
    supplierLine +
    `Fires on: ${whenLocal}\n` +
    noteLine +
    `\nOpen the thread: ${link}\n\n` +
    `— Sourcing Command Center`;

  const html =
    `<p>Hi ${escape(input.recipientName.split(" ")[0])},</p>` +
    `<p>Your reminder has been scheduled.</p>` +
    `<table style="font-size:14px;line-height:1.5;border-collapse:collapse">` +
    `<tr><td style="color:#64748b;padding:2px 8px 2px 0">Thread</td><td><strong>${escape(input.threadSubject)}</strong></td></tr>` +
    (input.supplier
      ? `<tr><td style="color:#64748b;padding:2px 8px 2px 0">Supplier</td><td>${escape(input.supplier)}</td></tr>`
      : "") +
    `<tr><td style="color:#64748b;padding:2px 8px 2px 0">Fires on</td><td>${escape(whenLocal)}</td></tr>` +
    (input.note
      ? `<tr><td style="color:#64748b;padding:2px 8px 2px 0">Note</td><td>${escape(input.note)}</td></tr>`
      : "") +
    `</table>` +
    `<p><a href="${link}" style="display:inline-block;margin-top:8px;padding:8px 14px;background:#2E6FA8;color:#fff;border-radius:8px;text-decoration:none;font-weight:500">Open thread</a></p>` +
    `<p style="color:#8e8e8e;font-size:12px">— Sourcing Command Center</p>`;

  return { subject: `Reminder scheduled: ${input.threadSubject}`, text, html };
}

export function buildReminderDueEmail(input: {
  recipientName: string;
  threadSubject: string;
  supplier: string | null;
  note: string | null;
  threadId: string;
}) {
  const link = appUrl(`/threads/${input.threadId}`);
  const supplierLine = input.supplier ? `Supplier: ${input.supplier}\n` : "";
  const noteLine = input.note ? `Note: ${input.note}\n` : "";

  const text =
    `Hi ${input.recipientName.split(" ")[0]},\n\n` +
    `Your reminder is due now.\n\n` +
    `Thread: ${input.threadSubject}\n` +
    supplierLine +
    noteLine +
    `\nOpen the thread: ${link}\n\n` +
    `— Sourcing Command Center`;

  const html =
    `<p>Hi ${escape(input.recipientName.split(" ")[0])},</p>` +
    `<p><strong>Your reminder is due now.</strong></p>` +
    `<table style="font-size:14px;line-height:1.5;border-collapse:collapse">` +
    `<tr><td style="color:#64748b;padding:2px 8px 2px 0">Thread</td><td><strong>${escape(input.threadSubject)}</strong></td></tr>` +
    (input.supplier
      ? `<tr><td style="color:#64748b;padding:2px 8px 2px 0">Supplier</td><td>${escape(input.supplier)}</td></tr>`
      : "") +
    (input.note
      ? `<tr><td style="color:#64748b;padding:2px 8px 2px 0">Note</td><td>${escape(input.note)}</td></tr>`
      : "") +
    `</table>` +
    `<p><a href="${link}" style="display:inline-block;margin-top:8px;padding:8px 14px;background:#2E6FA8;color:#fff;border-radius:8px;text-decoration:none;font-weight:500">Open thread</a></p>` +
    `<p style="color:#8e8e8e;font-size:12px">— Sourcing Command Center</p>`;

  return { subject: `Reminder due: ${input.threadSubject}`, text, html };
}

function escape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
