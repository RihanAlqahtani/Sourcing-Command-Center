import type { AiClassifier, FollowUpDraft, RevisionContext } from "./classifier";
import type { Category, ClassificationResult, RawMessage, Urgency } from "@/lib/types";

/**
 * Deterministic keyword/regex classifier.
 * Acts as the safe fallback whenever the local LLM endpoint is unreachable.
 * Order matters: first matching category wins — arrange so specific beats generic.
 */
const CATEGORY_RULES: { category: Category; patterns: RegExp[]; relevant: boolean }[] = [
  // NOT_RELEVANT first: obvious marketing/social noise often re-uses industry keywords
  // ("top procurement trends!", "sourcing webinar!"), so shortcut out before category matching.
  {
    category: "NOT_RELEVANT",
    relevant: false,
    patterns: [
      /\bunsubscribe\b/i,
      /\bnewsletter\b/i,
      /\bwebinar\b/i,
      /\bconference\s+invitation\b/i,
      /\blinkedin\b/i,
      /\bteam\s+lunch\b/i,
      /\boffice\s+(party|holiday)\b/i,
      /\bnew\s+connection\s+requests?\b/i,
      /\bregister\s+now\b/i,
      /\bearly\s+bird\b/i,
    ],
  },
  // DELIVERY before INVOICE: a customs/shipment email often mentions "commercial invoice"
  // as a document, but it's still a delivery thread.
  {
    category: "DELIVERY",
    relevant: true,
    patterns: [
      /\bshipment\b/i,
      /\bcontainer\s+[A-Z]{4}\d+/,
      /\bETA\b/,
      /\btracking\s+(number|id)?\b/i,
      /\bdispatch(ed)?\b/i,
      /\bcustoms\b/i,
      /\bdelivery\s+(confirmation|receipt|note)\b/i,
    ],
  },
  {
    category: "INVOICE",
    relevant: true,
    patterns: [
      /\binvoice\s+(INV|#|number|due|for)/i,
      /\bINV[-\s]?\d+/,
      /\bpayment\s+(due|terms|schedule)\b/i,
      /\bnet\s+\d+\s+(days?)?\b/i,
      /\bVAT\b/,
      /\bdue\s+(date|on)\b/i,
    ],
  },
  {
    category: "SUPPLIER_RESPONSE",
    relevant: true,
    patterns: [
      /\bquotation\b/i,
      /\bquote\b/i,
      /\bproforma\b/i,
      /\bprice\s+list\b/i,
      /\bMOQ\b/,
      /\bcatalog(ue)?\b/i,
      /\bper\s+your\s+request\b/i,
    ],
  },
  {
    category: "SOURCING",
    relevant: true,
    patterns: [
      /\bsource\b/i,
      /\bsourcing\b/i,
      /\bsupplier\s+(search|list|selection)\b/i,
      /\bvendor\s+(search|qualification)\b/i,
      /\bRFQ\b/,
      /\bRFP\b/,
      /\brequest\s+for\s+(quotation|proposal)\b/i,
    ],
  },
  {
    category: "PROCUREMENT",
    relevant: true,
    patterns: [
      /\bprocurement\b/i,
      /\bpurchase\s+order\b/i,
      /\bPO\s*#?\d*/i,
      /\bcontract\s+(renewal|extension|terms)\b/i,
    ],
  },
];

const URGENCY_RULES: { urgency: Urgency; patterns: RegExp[] }[] = [
  { urgency: "HIGH", patterns: [/\burgent\b/i, /\bASAP\b/, /\bby\s+(today|tomorrow|EOD|COB)\b/i, /\bcritical\b/i, /\bdeadline\b/i] },
  { urgency: "MED", patterns: [/\bthis\s+week\b/i, /\bfollow[-\s]?up\b/i, /\bawaiting\b/i, /\bpending\b/i, /\breminder\b/i] },
];

const FOLLOW_UP_HINTS = [/\bplease\s+confirm\b/i, /\bkindly\s+revert\b/i, /\bawaiting\s+your\b/i, /\blet\s+us\s+know\b/i];

function corpusOf(messages: RawMessage[]): string {
  return messages.map((m) => `${m.subject}\n${m.body}`).join("\n---\n");
}

function detectCategory(text: string): { category: Category; isRelevant: boolean; confidence: number } {
  for (const rule of CATEGORY_RULES) {
    const hits = rule.patterns.reduce((acc, re) => acc + (re.test(text) ? 1 : 0), 0);
    if (hits > 0) {
      return { category: rule.category, isRelevant: rule.relevant, confidence: Math.min(0.5 + 0.15 * hits, 0.95) };
    }
  }
  return { category: "UNCLASSIFIED", isRelevant: false, confidence: 0.3 };
}

function detectUrgency(text: string): Urgency {
  for (const rule of URGENCY_RULES) if (rule.patterns.some((re) => re.test(text))) return rule.urgency;
  return "LOW";
}

function extractSupplier(messages: RawMessage[], ownerAddress: string): string | undefined {
  const fromOthers = messages.filter((m) => m.sender.toLowerCase() !== ownerAddress.toLowerCase());
  if (!fromOthers.length) return undefined;
  const domain = fromOthers[0].sender.split("@")[1] || "";
  const host = domain.split(".")[0];
  if (!host) return undefined;
  if (fromOthers[0].senderName) return fromOthers[0].senderName.split(" ")[0] + ` (${host})`;
  return host.charAt(0).toUpperCase() + host.slice(1);
}

function suggestNextAction(
  messages: RawMessage[],
  ownerAddress: string,
  category: Category,
): string | undefined {
  if (!messages.length) return undefined;
  const last = messages[messages.length - 1];
  const lastFromMe = last.sender.toLowerCase() === ownerAddress.toLowerCase();
  if (!lastFromMe && category === "SUPPLIER_RESPONSE") return "Review quote and reply with decision or clarifying questions.";
  if (!lastFromMe && category === "INVOICE") return "Forward to finance / confirm payment schedule.";
  if (!lastFromMe && category === "DELIVERY") return "Confirm receipt / log delivery details.";
  if (!lastFromMe && FOLLOW_UP_HINTS.some((re) => re.test(last.body))) return "Reply to the supplier's open question.";
  if (lastFromMe && category !== "NOT_RELEVANT") return "Follow up if no reply in 48h.";
  return undefined;
}

/** Strip tenant-added boilerplate so summaries don't leak "[EXTERNAL]" or phishing banners. */
function cleanSubject(s: string): string {
  return s
    .replace(/^(re|fwd):\s*/i, "")
    .replace(/\[\s*EXTERNAL\s*\]\s*/gi, "")
    .replace(/^(re|fwd):\s*/i, "")
    .trim();
}

function cleanSnippet(s: string): string {
  return s
    .replace(/^\s*Phishing\s*Alert[\s\S]{0,400}?(?=\n\n|$)/i, "")
    .replace(/You don't often get email from[^\n]*\n?(?:Learn why this is important[^\n]*\n?)?/i, "")
    .replace(/^\s*\[?EXTERNAL\]?\s*[:\-–]?[^\n]*\n+/i, "")
    .replace(/^\s*CAUTION:\s*This email originated from[^\n]*\n+/i, "")
    .replace(/^The source of this mail is a third party[\s\S]{0,400}?(?=\n\n|$)/i, "")
    .trim();
}

function summarize(messages: RawMessage[]): string {
  if (!messages.length) return "";
  const first = messages[0];
  const last = messages[messages.length - 1];
  const subject = cleanSubject(first.subject) || "(no subject)";
  const lastBody = cleanSnippet(last.snippet || last.body);
  if (messages.length === 1) return `${subject} — ${lastBody.slice(0, 160)}`;
  return `${subject} — ${messages.length} messages. Latest from ${last.sender}: ${lastBody.slice(0, 140)}`;
}

export class RuleBasedClassifier implements AiClassifier {
  async classifyThread(messages: RawMessage[], ownerAddress: string): Promise<ClassificationResult> {
    const sorted = [...messages].sort((a, b) => +new Date(a.sentAt) - +new Date(b.sentAt));
    const text = corpusOf(sorted);
    const { category, isRelevant, confidence } = detectCategory(text);
    const urgency = detectUrgency(text);
    return {
      category,
      urgency,
      isRelevant,
      confidence,
      summary: summarize(sorted),
      supplier: extractSupplier(sorted, ownerAddress),
      nextAction: suggestNextAction(sorted, ownerAddress, category),
      provider: "rules",
    };
  }

  async draftFollowUp(
    messages: RawMessage[],
    ownerAddress: string,
    supplier?: string | null,
    revision?: RevisionContext,
  ): Promise<FollowUpDraft> {
    return ruleBasedFollowUp(messages, ownerAddress, supplier, revision);
  }
}

/**
 * Template-based professional follow-up draft.
 * Works offline and serves as the safe fallback for every AI provider.
 * Extracts the original subject, the last external sender, and the latest outstanding ask.
 * Never includes auto-send instructions — this is a draft for human review only.
 */
/**
 * Best-effort rule-based revision. We can't understand arbitrary instructions,
 * but we handle the three most common asks offline:
 *   - "shorter" / "brief" / "concise"           → trim body to 2–3 sentences
 *   - "more formal" / "formal"                  → swap greeting + signoff
 *   - "less formal" / "friendly" / "casual"     → softer greeting
 * For anything else we return the current draft unchanged so the user's edits
 * aren't lost. The local LLM does the real work; this is the safety net.
 */
function applyRuleBasedRevision(draft: { subject: string; body: string }, revision: RevisionContext) {
  const instr = revision.instructions.toLowerCase();
  let subject = revision.currentSubject || draft.subject;
  let body = revision.currentBody || draft.body;

  if (/\b(shorter|brief|concise|trim)\b/.test(instr)) {
    const sentences = body.split(/(?<=[.!?])\s+/);
    body = sentences.slice(0, 3).join(" ").trim();
  }
  if (/\b(more\s+)?formal\b/.test(instr)) {
    body = body
      .replace(/^Hi\b/m, "Dear")
      .replace(/^Hey\b/m, "Dear")
      .replace(/Thanks,\s*$/m, "Best regards,");
  }
  if (/\b(less\s+formal|friendly|casual|warmer)\b/.test(instr)) {
    body = body.replace(/^Dear\b/m, "Hi").replace(/Best regards,\s*$/m, "Thanks,");
  }

  return { subject, body };
}

export function ruleBasedFollowUp(
  messages: RawMessage[],
  ownerAddress: string,
  supplier?: string | null,
  revision?: RevisionContext,
): FollowUpDraft {
  const sorted = [...messages].sort((a, b) => +new Date(a.sentAt) - +new Date(b.sentAt));
  const baseSubject = (sorted[0]?.subject || "Follow-up").replace(/^(re|fwd):\s*/i, "");
  const subject = `Follow-up: ${baseSubject}`;

  const latest = sorted[sorted.length - 1];
  const lastFromMe = latest?.sender.toLowerCase() === ownerAddress.toLowerCase();
  const lastExternal = [...sorted].reverse().find((m) => m.sender.toLowerCase() !== ownerAddress.toLowerCase());
  const recipientName =
    (lastFromMe ? lastExternal?.senderName : latest?.senderName) ||
    (supplier ? supplier.split(" ")[0] : null) ||
    "team";
  const supplierName = supplier ? supplier.replace(/\s*\([^)]*\)\s*/g, "").trim() : null;

  const howLong = sorted.length
    ? Math.max(0, Math.round((Date.now() - +new Date(latest.sentAt)) / 86_400_000))
    : 0;
  const sinceLine =
    lastFromMe && howLong > 0
      ? `I'm following up on my previous email${howLong > 1 ? ` from ${howLong} days ago` : ""} regarding "${baseSubject}".`
      : lastFromMe
        ? `I'm following up on my previous email regarding "${baseSubject}".`
        : `I wanted to follow up on our thread regarding "${baseSubject}".`;

  const askLine = lastFromMe
    ? "Could you please share an update at your earliest convenience? Happy to clarify anything or hop on a quick call if that's easier."
    : "Could you please confirm next steps on your side so we can keep things moving?";

  const body = [
    `Hi ${recipientName},`,
    ``,
    sinceLine,
    ``,
    askLine,
    ``,
    `Thanks,`,
    `Sourcing team — 3Lines`,
    supplierName ? `(Ref: ${supplierName})` : null,
  ]
    .filter((l) => l !== null)
    .join("\n");

  const fresh = { subject, body, provider: "rules" as const };
  if (revision) {
    const revised = applyRuleBasedRevision(fresh, revision);
    return { ...revised, provider: "rules" };
  }
  return fresh;
}
