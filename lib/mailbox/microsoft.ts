import type { MailboxAdapter } from "./adapter";
import type { RawMessage } from "@/lib/types";

/**
 * Microsoft Graph mailbox adapter — app-only (client credentials) flow.
 *
 * Reads messages from a target mailbox passed in per call (the signed-in
 * user's address) using the Azure AD tenant's app registration:
 *   AZURE_TENANT_ID / AZURE_CLIENT_ID / AZURE_CLIENT_SECRET
 *
 * Required Azure setup (one-time):
 *   1. Azure Portal → App registrations → your app → API permissions →
 *      Add Microsoft Graph → Application permissions → Mail.Read
 *   2. Click "Grant admin consent for {tenant}"
 *   3. If you've configured an Application Access Policy, the policy MUST
 *      include every mailbox that signs in (or be removed) — otherwise
 *      Graph returns 403 for any address outside the allow-list:
 *        https://learn.microsoft.com/en-us/graph/auth-limit-mailbox-access
 *
 * Read-only by design: no send/reply/move/delete Graph calls are made.
 */

interface AzureConfig {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  mailboxAddress: string;
  fetchLimit: number;
}

interface CachedToken {
  token: string;
  expiresAt: number; // epoch ms
}

const TOKEN_ENDPOINT = (tenantId: string) =>
  `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

const MESSAGE_FIELDS = [
  "id",
  "conversationId",
  "subject",
  "from",
  "toRecipients",
  "ccRecipients",
  "bodyPreview",
  "body",
  "receivedDateTime",
  "sentDateTime",
  "isDraft",
].join(",");

export class MicrosoftMailboxAdapter implements MailboxAdapter {
  private cached: CachedToken | null = null;

  constructor(private cfg: AzureConfig) {}

  ownerAddress(): string {
    return this.cfg.mailboxAddress;
  }

  /**
   * Exchange client credentials for a short-lived access token, cached in-
   * memory until ~30 s before expiry to avoid a round-trip per Graph call.
   */
  private async getAccessToken(): Promise<string> {
    if (this.cached && this.cached.expiresAt > Date.now() + 30_000) {
      return this.cached.token;
    }

    const body = new URLSearchParams({
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      scope: this.cfg.scopes,
      grant_type: "client_credentials",
    });

    let res: Response;
    try {
      res = await fetch(TOKEN_ENDPOINT(this.cfg.tenantId), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
    } catch (err) {
      throw new Error(
        `Microsoft auth request failed before response: ${(err as Error).message}. ` +
          `Check network connectivity to https://login.microsoftonline.com.`,
      );
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      let hint = "";
      if (res.status === 400 || res.status === 401) {
        hint =
          ` Check AZURE_TENANT_ID, AZURE_CLIENT_ID, and AZURE_CLIENT_SECRET in .env. ` +
          `If the secret was rotated recently, update it here.`;
      }
      throw new Error(
        `Microsoft auth failed (HTTP ${res.status}): ${text.slice(0, 400)}.${hint}`,
      );
    }

    const data = (await res.json()) as { access_token: string; expires_in: number };
    if (!data.access_token) {
      throw new Error(
        "Microsoft auth returned no access_token — the response shape was unexpected. " +
          "Confirm AZURE_TENANT_ID points at the correct tenant.",
      );
    }
    this.cached = {
      token: data.access_token,
      expiresAt: Date.now() + Math.max(30_000, (data.expires_in ?? 3600) * 1000),
    };
    return data.access_token;
  }

  /**
   * Fetch up to `fetchLimit` most recent messages from the configured mailbox,
   * newest first, paginating via @odata.nextLink. Drafts are skipped.
   */
  async fetchAllMessages(): Promise<RawMessage[]> {
    const token = await this.getAccessToken();

    const initialUrl =
      `${GRAPH_BASE}/users/${encodeURIComponent(this.cfg.mailboxAddress)}/messages` +
      `?$select=${MESSAGE_FIELDS}` +
      `&$orderby=receivedDateTime desc` +
      `&$top=${Math.min(50, this.cfg.fetchLimit)}`;

    const out: RawMessage[] = [];
    let nextUrl: string | null = initialUrl;

    while (nextUrl && out.length < this.cfg.fetchLimit) {
      let res: Response;
      try {
        res = await fetch(nextUrl, {
          headers: {
            Authorization: `Bearer ${token}`,
            // Ask Graph to return plain-text bodies instead of HTML. Cleaner
            // for classification prompts; saves us stripping HTML.
            Prefer: 'outlook.body-content-type="text"',
            Accept: "application/json",
          },
        });
      } catch (err) {
        throw new Error(
          `Microsoft Graph request failed before response: ${(err as Error).message}. ` +
            `Check network connectivity to https://graph.microsoft.com.`,
        );
      }

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw this.humanizeGraphError(res.status, text);
      }

      const data = (await res.json()) as {
        value: GraphMessage[];
        "@odata.nextLink"?: string;
      };

      for (const m of data.value ?? []) {
        if (m.isDraft) continue;
        out.push(this.normalize(m));
        if (out.length >= this.cfg.fetchLimit) break;
      }

      nextUrl = data["@odata.nextLink"] ?? null;
    }

    return out;
  }

  private humanizeGraphError(status: number, body: string): Error {
    const snippet = body ? body.slice(0, 400) : "(empty body)";
    const mailbox = this.cfg.mailboxAddress;
    const tenant = this.cfg.tenantId;

    if (status === 401) {
      return new Error(
        `Microsoft Graph returned 401 Unauthorized. The access token was rejected.\n` +
          `  - Verify AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET in .env.\n` +
          `  - Confirm the client secret hasn't expired in Azure Portal.\n` +
          `Response: ${snippet}`,
      );
    }
    if (status === 403) {
      return new Error(
        `Microsoft Graph returned 403 Forbidden. Most likely one of:\n` +
          `  1. The app registration is missing the Mail.Read (Application) permission.\n` +
          `  2. Admin consent has not been granted — go to Azure Portal → ` +
          `App registrations → your app → API permissions → "Grant admin consent for {tenant}".\n` +
          `  3. An Application Access Policy is restricting this app to specific mailboxes ` +
          `and ${mailbox} isn't on the list.\n` +
          `Response: ${snippet}`,
      );
    }
    if (status === 404) {
      return new Error(
        `Microsoft Graph returned 404 Not Found. The mailbox ${mailbox} was not found ` +
          `in tenant ${tenant}.\n` +
          `  - Verify MICROSOFT_MAILBOX_ADDRESS is spelled correctly.\n` +
          `  - Confirm the account exists and is a mailbox-enabled user (not a group / shared ` +
          `mailbox without a Graph-visible identity).\n` +
          `Response: ${snippet}`,
      );
    }
    if (status === 429) {
      return new Error(
        `Microsoft Graph returned 429 Too Many Requests (throttled). Retry after a short wait. ` +
          `Response: ${snippet}`,
      );
    }
    if (status >= 500) {
      return new Error(
        `Microsoft Graph returned ${status} — server-side error. Try again in a minute. ` +
          `Response: ${snippet}`,
      );
    }
    return new Error(`Microsoft Graph request failed (HTTP ${status}). Response: ${snippet}`);
  }

  private normalize(m: GraphMessage): RawMessage {
    const fromAddr =
      (m.from?.emailAddress?.address ?? "unknown@unknown").toString().toLowerCase().trim();
    const fromName = m.from?.emailAddress?.name?.trim() || undefined;

    const recipients = [
      ...(m.toRecipients ?? [])
        .map((r) => r?.emailAddress?.address)
        .filter((x): x is string => !!x),
      ...(m.ccRecipients ?? [])
        .map((r) => r?.emailAddress?.address)
        .filter((x): x is string => !!x),
    ].map((a) => a.toLowerCase());

    const bodyType = m.body?.contentType?.toLowerCase() ?? "text";
    let body = m.body?.content ?? "";
    if (bodyType === "html") body = stripHtml(body);
    body = body.trim();

    const snippet = (m.bodyPreview ?? body).slice(0, 240);

    const sentAt =
      normaliseIso(m.receivedDateTime) ??
      normaliseIso(m.sentDateTime) ??
      new Date().toISOString();

    return {
      externalThreadId: m.conversationId || m.id,
      externalMessageId: m.id,
      subject: (m.subject ?? "(no subject)").trim() || "(no subject)",
      sender: fromAddr,
      senderName: fromName,
      recipients,
      body,
      snippet,
      sentAt,
    };
  }
}

/**
 * Construct an adapter targeting a specific mailbox address. Falls back to
 * MICROSOFT_MAILBOX_ADDRESS / MAILBOX_OWNER_ADDRESS only when no address is
 * passed (e.g. the legacy code path that still expects a singleton).
 */
export function createMicrosoftAdapter(targetAddress?: string): MicrosoftMailboxAdapter {
  const tenantId = requireEnv("AZURE_TENANT_ID");
  const clientId = requireEnv("AZURE_CLIENT_ID");
  const clientSecret = requireEnv("AZURE_CLIENT_SECRET");
  const scopes =
    process.env.MICROSOFT_GRAPH_SCOPES?.trim() || "https://graph.microsoft.com/.default";

  const mailboxAddress =
    targetAddress?.trim() ||
    process.env.MICROSOFT_MAILBOX_ADDRESS?.trim() ||
    process.env.MAILBOX_OWNER_ADDRESS?.trim() ||
    "";
  if (!mailboxAddress) {
    throw new Error(
      "Microsoft mailbox is not configured: pass a target mailbox address (the signed-in user's email) or set MICROSOFT_MAILBOX_ADDRESS as a fallback.",
    );
  }

  const fetchLimit = parsePositiveInt(process.env.MICROSOFT_MAILBOX_FETCH_LIMIT, 500);

  return new MicrosoftMailboxAdapter({
    tenantId,
    clientId,
    clientSecret,
    scopes,
    mailboxAddress,
    fetchLimit,
  });
}

// ---- utilities -----------------------------------------------------------

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v || !v.trim()) {
    throw new Error(
      `Microsoft mailbox is not configured: missing env var ${name}. ` +
        `Required: AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, MICROSOFT_MAILBOX_ADDRESS. ` +
        `Optional: MICROSOFT_GRAPH_SCOPES (default "https://graph.microsoft.com/.default"), ` +
        `MICROSOFT_MAILBOX_FETCH_LIMIT (default 500).`,
    );
  }
  return v.trim();
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.floor(n);
}

function normaliseIso(value: string | undefined | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---- Graph response shapes ----------------------------------------------

interface EmailRecipient {
  emailAddress?: { address?: string; name?: string };
}

interface GraphMessage {
  id: string;
  conversationId?: string;
  subject?: string;
  from?: EmailRecipient;
  toRecipients?: EmailRecipient[];
  ccRecipients?: EmailRecipient[];
  bodyPreview?: string;
  body?: { contentType?: string; content?: string };
  receivedDateTime?: string;
  sentDateTime?: string;
  isDraft?: boolean;
}
