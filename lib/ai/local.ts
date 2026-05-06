import type { AiClassifier, FollowUpDraft, RevisionContext } from "./classifier";
import type { Category, ClassificationResult, RawMessage, Urgency } from "@/lib/types";
import { CATEGORIES, URGENCIES } from "@/lib/types";
import { RuleBasedClassifier, ruleBasedFollowUp } from "./rules";

/**
 * OpenAI-compatible chat completions classifier.
 * Talks to whatever self-hosted model is reachable at LLM_ENDPOINT
 * (e.g. vLLM, LM Studio, Ollama, Fireworks) as long as it speaks the
 * /v1/chat/completions contract.
 *
 * Any failure (timeout, non-JSON reply, schema mismatch) falls back to the
 * rule-based classifier so sync never blocks on the model being down.
 */
export class LocalLlmClassifier implements AiClassifier {
  private fallback = new RuleBasedClassifier();

  constructor(
    private endpoint: string,
    private apiKey: string,
    private model: string,
    private timeoutMs: number = 30_000,
    private maxTokens: number = 500,
    private temperature: number = 0.3,
  ) {}

  private async chat(system: string, user: string, maxTokens = this.maxTokens): Promise<string> {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(this.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          max_tokens: maxTokens,
          temperature: this.temperature,
          stream: false,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        throw new Error(`local LLM HTTP ${res.status}: ${errBody.slice(0, 200)}`);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error("local LLM returned empty content");
      return content.trim();
    } finally {
      clearTimeout(t);
    }
  }

  async classifyThread(messages: RawMessage[], ownerAddress: string): Promise<ClassificationResult> {
    const sorted = [...messages].sort((a, b) => +new Date(a.sentAt) - +new Date(b.sentAt));
    try {
      const transcript = sorted
        .map((m, i) => {
          const me = m.sender.toLowerCase() === ownerAddress.toLowerCase();
          // Direction labels deliberately don't mention "external" — the model
          // was latching onto that word and parroting it back in summaries.
          const direction = me ? "SENT BY US" : "RECEIVED";
          const cleaned = stripBoilerplate(m.body);
          return (
            `# Message ${i + 1} — ${direction}\n` +
            `From: ${m.senderName ? `${m.senderName} <${m.sender}>` : m.sender}\n` +
            `To: ${m.recipients.join(", ")}\n` +
            `Date: ${m.sentAt}\n` +
            `Subject: ${m.subject}\n\n` +
            `--- BODY (read in full) ---\n` +
            cleaned +
            `\n--- END BODY ---`
          );
        })
        .join("\n\n==============================\n\n");
      const text = await this.chat(
        CLASSIFY_SYSTEM,
        `Active mailbox (this is "us" / "me"): ${ownerAddress}\n` +
          `Thread has ${sorted.length} message(s), oldest first.\n` +
          `Read every body END-TO-END before classifying. Your summary must\n` +
          `cite a concrete detail (name, item, number, date) that actually\n` +
          `appears below — not a generic restatement.\n\n` +
          `${transcript}\n\n` +
          `Now classify the thread based on the FULL content above. Respond with JSON only.`,
        600,
      );
      const match = text.match(/\{[\s\S]*\}/);
      if (!match) throw new Error("no JSON in response");
      const parsed = JSON.parse(match[0]);
      return {
        category: coerce(parsed.category, CATEGORIES as readonly string[], "UNCLASSIFIED") as Category,
        urgency: coerce(parsed.urgency, URGENCIES as readonly string[], "LOW") as Urgency,
        isRelevant: Boolean(parsed.isRelevant),
        confidence:
          typeof parsed.confidence === "number" ? Math.max(0, Math.min(1, parsed.confidence)) : 0.7,
        summary: typeof parsed.summary === "string" ? parsed.summary : undefined,
        supplier: typeof parsed.supplier === "string" ? parsed.supplier : undefined,
        nextAction: typeof parsed.nextAction === "string" ? parsed.nextAction : undefined,
        provider: "local",
      };
    } catch (err) {
      console.warn("[ai] local LLM classification failed, falling back to rules:", (err as Error).message);
      return this.fallback.classifyThread(sorted, ownerAddress);
    }
  }

  async draftFollowUp(
    messages: RawMessage[],
    ownerAddress: string,
    supplier?: string | null,
    revision?: RevisionContext,
  ): Promise<FollowUpDraft> {
    const sorted = [...messages].sort((a, b) => +new Date(a.sentAt) - +new Date(b.sentAt));
    try {
      const transcript = sorted
        .map(
          (m) =>
            `From: ${m.sender}${m.sender.toLowerCase() === ownerAddress.toLowerCase() ? " (me)" : ""}\nSubject: ${m.subject}\nDate: ${m.sentAt}\n\n${m.body}`,
        )
        .join("\n\n---\n\n");

      const system = revision ? REVISE_SYSTEM : FOLLOWUP_SYSTEM;
      const user = revision
        ? `Thread supplier: ${supplier || "unknown"}\nOwner address: ${ownerAddress}\n\n` +
          `Thread transcript (oldest first):\n\n${transcript}\n\n` +
          `Current draft the user is iterating on:\nSubject: ${revision.currentSubject}\n\n${revision.currentBody}\n\n` +
          `User's revision instructions:\n${revision.instructions}\n\n` +
          `Return the REVISED draft as JSON {"subject":"...","body":"..."} only.`
        : `Thread supplier: ${supplier || "unknown"}\nOwner address: ${ownerAddress}\n\n` +
          `Thread transcript (oldest first):\n\n${transcript}\n\n` +
          `Return JSON {"subject":"...","body":"..."} only.`;

      const text = await this.chat(system, user, 600);
      const match = text.match(/\{[\s\S]*\}/);
      if (!match) throw new Error("no JSON");
      const parsed = JSON.parse(match[0]);
      if (typeof parsed.subject !== "string" || typeof parsed.body !== "string") {
        throw new Error("missing subject or body");
      }
      return { subject: parsed.subject, body: parsed.body, provider: "local" };
    } catch (err) {
      console.warn("[ai] local LLM follow-up failed, falling back to rules:", (err as Error).message);
      return ruleBasedFollowUp(sorted, ownerAddress, supplier, revision);
    }
  }
}

function coerce<T extends string>(v: unknown, allowed: readonly string[], fallback: T): string {
  return typeof v === "string" && allowed.includes(v) ? v : fallback;
}

const CLASSIFY_SYSTEM = `You are an expert email triage classifier for a sourcing / procurement workflow.

You are reading the inbox of a single ACTIVE MAILBOX. That mailbox may be a personal
work mailbox (e.g. alice@company) or a shared role mailbox (e.g. procurement@company).
Either way, the address you'll be told is "us / me" for direction purposes, and you
must classify based on the ACTUAL CONTENT of the thread — never on assumptions about
who the mailbox belongs to.

Many emails will come from people outside the company (suppliers, vendors, freight
forwarders, customs agents, finance contacts, etc.). External origin is COMPLETELY
NORMAL and conveys ZERO classification signal on its own. Many other emails will be
internal (a colleague forwarding a quote, a finance teammate confirming payment, an
operations update). Internal vs external is also irrelevant by itself — what matters
is what the email is ABOUT and what STATE the thread is in.

You MUST read every body in full before classifying. Your summary must cite at least
one concrete detail from the bodies — a person/company name, item, quantity, price,
date, PO #, invoice #, shipment ID, decision, or explicit request. If you cannot
quote a specific detail, you have not actually read the thread.

OUTPUT (STRICT JSON — no prose, no markdown fence, no trailing commas):
{
  "category":   one of SOURCING | PROCUREMENT | SUPPLIER_RESPONSE | FOLLOW_UP_NEEDED | WAITING_INTERNAL | DELIVERY | INVOICE | NOT_RELEVANT | UNCLASSIFIED,
  "urgency":    one of LOW | MED | HIGH,
  "isRelevant": boolean,
  "confidence": number 0..1,
  "summary":    1–2 sentence concrete summary (see SUMMARY RULES below),
  "supplier":   vendor / counterparty / company name from the body, else null,
  "nextAction": short imperative next step, or null
}

CATEGORY — pick the most specific match (don't default to NOT_RELEVANT just because
the sender is unfamiliar):
  SOURCING           We sent an RFQ / actively seeking a supplier / outbound inquiry
                     to potential vendors. (Our outbound RFQ = SOURCING; a vendor's
                     quote in reply = SUPPLIER_RESPONSE.)
  PROCUREMENT        Purchase orders, contract renewals, vendor master-data updates,
                     account-level communication with an existing vendor, PO revisions.
  SUPPLIER_RESPONSE  A supplier has sent a quote, proforma, price list, MOQ info,
                     catalogue, or substantive reply to one of our sourcing queries.
  FOLLOW_UP_NEEDED   Thread explicitly asks US for confirmation / a document / an
                     update, and that action is still outstanding on our side.
  WAITING_INTERNAL   We are blocked on another internal team (finance, legal, ops,
                     engineering) before we can respond externally.
  DELIVERY           Shipment created, dispatched, in-transit, ETA, customs hold,
                     delivered, tracking update, freight / logistics status.
  INVOICE            Invoice #, payment due / overdue, payment terms, VAT, statement
                     of account, credit note, bank-details change for payment.
  NOT_RELEVANT       Newsletters, webinars, marketing blasts, cold-sales outreach
                     from an unknown vendor we never engaged, LinkedIn / social
                     notifications, generic company announcements, automated meeting
                     summaries, unrelated chit-chat. Set isRelevant=false here.
  UNCLASSIFIED       Use ONLY when genuinely ambiguous and not any of the above.

RELEVANCE — be liberal with true:
  true  — anything that is a real sourcing/procurement/supplier/operational signal,
          internal OR external. A teammate forwarding pricing for review is relevant.
          A vendor reply about delivery is relevant. A finance question about a PO
          is relevant.
  false — newsletters, marketing, LinkedIn, cold sales from first-touch unknown
          vendors, automated meeting summaries, banner-only / disclaimer-only
          messages, unrelated chatter.
  A reply to one of OUR outbound RFQs (even from a brand new vendor) → SUPPLIER_RESPONSE,
  isRelevant=true. Do NOT mark as NOT_RELEVANT just because the sender wasn't recognised.

URGENCY:
  HIGH — customs hold, demurrage threat, payment becoming overdue, confirmed delivery
         delay affecting operations, explicit deadline today / tomorrow / EOD / ASAP.
  MED  — pending reply / decision, follow-up expected this week, quote waiting on us.
  LOW  — routine, informational, no time pressure.

NOISE TO IGNORE — do NOT mention in the summary, do NOT let influence classification:
  • Tenant-added banners ("Phishing Alert", "You don't often get email from…",
    "CAUTION: external sender") — these are automatic disclaimers on inbound mail.
  • "[EXTERNAL]" subject prefixes — purely tenant-added.
  • Email signatures, legal disclaimers, unsubscribe links — irrelevant when summarising.

SUMMARY RULES — this is where past output has been weak. Read carefully:
  • NEVER use the word "external" in the summary. NEVER say "incoming email",
    "external sender", "received from outside", "third party email", or anything
    that just describes that the mail came from another company. That conveys no
    information — the user can already see who the sender is. Mentioning it is the
    single most common failure mode and you must avoid it absolutely.
  • NEVER write generic placeholders like "discusses procurement", "about a
    supplier", "regarding a request", "an inquiry", "an update", "a notification"
    without naming the actual thing. If your summary works for any random email,
    it is wrong.
  • DO state the concrete substance of the thread:
      - WHO it's with (supplier / counterparty / colleague name from the body)
      - WHAT the email is about (specific product, service, RFQ#, PO#, invoice#,
        shipment ID, item description that appears in the body)
      - WHAT happened most recently (a quote was sent / a delivery is delayed /
        a payment is due / we asked for revised pricing / they're awaiting our
        decision)
      - The summary should describe STATE; the imperative belongs in nextAction.
  • Use real concrete details lifted from the body when present: USD 42.50, MOQ 250,
    6-week delivery, INV-2026-0241, PO-7845, container MSKU7841023, ETA April 28.
  • Never fabricate a number, name, or date that does not appear in the thread.
  • 1–2 sentences. Skim-friendly. Specific.

NEXT ACTION RULES:
  • Short imperative phrasing: "Confirm proforma to ChemPro and forward to finance".
  • If we sent the last message and they haven't replied, only suggest a follow-up
    if a meaningful gap warrants one (the system flags overdue separately).
  • If they sent the last message asking for a decision, name it: "Approve
    USD 42.50/unit MOQ 250 with 6-week delivery, or counter".
  • If nothing concrete is needed, return null.

CONFIDENCE:
  0.85–0.95 for clear-cut cases (proforma, invoice with #, dispatch with tracking).
  0.6–0.8  for inferred / implicit category.
  Below 0.6 means you should probably use UNCLASSIFIED.`;

const FOLLOWUP_SYSTEM = `You draft a single professional follow-up email for a sourcing/procurement team.
Rules:
- Output STRICT JSON: {"subject": "...", "body": "..."}  — nothing else, no code fences.
- Tone: polite, direct, concise. No marketing fluff, no apologies, no emoji.
- 4–8 lines in the body.
- Reference the original subject and any concrete item / PO / quote number present.
- Never invent prices, dates, or quantities that aren't in the thread.
- End with "Thanks," and "Sourcing team — 3Lines".
- Do not claim action was already taken. This is a DRAFT for human review.`;

const REVISE_SYSTEM = `You are revising an existing follow-up email draft for a sourcing/procurement team.
Rules:
- You will receive: the email thread context, the current draft, and the user's revision instructions.
- Apply the user's instructions faithfully. Preserve the user's edits wherever they don't conflict with the instructions.
- Output STRICT JSON: {"subject": "...", "body": "..."}  — nothing else, no code fences.
- Never invent prices, dates, quantities, names, or commitments that aren't in the thread or the current draft.
- Keep the tone professional (no marketing fluff, no apologies, no emoji) unless the user explicitly asks otherwise.
- Do not claim action was already taken. This is still a DRAFT for human review.`;

/**
 * Drop tenant-added noise from an email body before it reaches the LLM so the
 * classifier doesn't over-weight "[EXTERNAL]" warnings, phishing-alert
 * banners, or long legal disclaimers. Keeps the rest of the body verbatim.
 */
function stripBoilerplate(body: string): string {
  let s = body;

  // Common Microsoft / Mimecast / Proofpoint phishing / external-sender
  // banners, typically inserted as the first 2–5 lines of the body.
  const banners = [
    /^\s*\[?EXTERNAL\]?\s*[:\-–]?[^\n]*\n+/i,
    /^\s*Phishing\s*Alert\s*\n+[\s\S]{0,600}?(?=\n\n|\n[A-Z])/i,
    /You don't often get email from[^\n]*\n+(?:Learn why this is important[^\n]*\n+)?/i,
    /^\s*CAUTION:\s*This email originated from[^\n]*\n+/i,
    /^\s*\[EXTERNAL\]\s*/im,
    /The source of this mail is a third party[\s\S]{0,400}?(?=\n\n)/i,
  ];
  for (const re of banners) s = s.replace(re, "");

  // Trim very long auto-disclaimers / confidentiality footers. Keep up to ~8k
  // chars per message — more than enough for any real procurement thread, and
  // prevents signature sprawl from pushing useful content out of the context.
  if (s.length > 8000) s = s.slice(0, 8000) + "\n\n…(truncated)";

  return s.replace(/\n{3,}/g, "\n\n").trim();
}
