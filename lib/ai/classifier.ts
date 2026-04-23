import type { ClassificationResult, RawMessage } from "@/lib/types";

export interface FollowUpDraft {
  subject: string;
  body: string;
  /** Internal marker for telemetry only; never shown to the user verbatim. */
  provider: "rules" | "local";
}

/**
 * Optional revision context for iterative refinement of a follow-up draft.
 * Passed in when the user already has a draft (edited or AI-generated) and
 * wants to revise it further with their own instructions.
 */
export interface RevisionContext {
  currentSubject: string;
  currentBody: string;
  instructions: string; // user's plain-English request, e.g. "make it shorter"
}

export interface AiClassifier {
  /** Classify a whole thread given its messages, oldest first. */
  classifyThread(messages: RawMessage[], ownerAddress: string): Promise<ClassificationResult>;

  /**
   * Generate (or revise) a professional follow-up DRAFT. Never sent automatically; the user
   * reviews, edits, and copies/edits/sends manually from their mail client.
   *
   * Pass `revision` to iterate on an existing draft: the implementation will apply the
   * user's instructions on top of the current subject + body, preserving their edits
   * wherever the instructions don't conflict.
   */
  draftFollowUp(
    messages: RawMessage[],
    ownerAddress: string,
    supplier?: string | null,
    revision?: RevisionContext,
  ): Promise<FollowUpDraft>;
}
