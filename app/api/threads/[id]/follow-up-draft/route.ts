import { NextResponse } from "next/server";
import { z } from "zod";
import { activity, messages, threads } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { getClassifier } from "@/lib/ai";
import { resolveThreadMailbox } from "@/lib/active-mailbox";
import type { RawMessage } from "@/lib/types";

/**
 * Generate OR revise a follow-up DRAFT.
 *
 * POST body (all optional):
 *   revision?: {
 *     currentSubject: string   // the draft subject the user is iterating on (may be edited)
 *     currentBody:    string   // the draft body the user is iterating on (may be edited)
 *     instructions:   string   // plain-English revision request: "make it shorter", etc.
 *   }
 *
 * With no body (or no `revision`): produces a fresh draft from the thread.
 * With `revision`: revises the current draft per the instructions, preserving
 * user edits wherever they don't conflict.
 *
 * The draft is NEVER sent. It's returned for review + manual send.
 */
const schema = z
  .object({
    revision: z
      .object({
        currentSubject: z.string().min(1).max(500),
        currentBody: z.string().min(1).max(20_000),
        instructions: z.string().min(1).max(2000),
      })
      .optional(),
  })
  .optional();

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const user = await requireUser();
  const raw = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "bad_request", issues: parsed.error.issues }, { status: 400 });
  }
  const revision = parsed.data?.revision;

  const thread = await threads.findById(params.id);
  if (!thread) return NextResponse.json({ error: "not_found" }, { status: 404 });

  // Cross-mailbox guard: only the user whose mailbox owns this thread can
  // draft follow-ups on it. The thread's mailbox is the "me" address.
  const mailbox = await resolveThreadMailbox(user, thread);
  if (!mailbox) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const msgs = await messages.listByThread(thread.id);
  const rawMsgs: RawMessage[] = msgs.map((m) => ({
    externalThreadId: thread.externalThreadId,
    externalMessageId: m.externalMessageId,
    subject: m.subject,
    sender: m.sender,
    senderName: m.senderName ?? undefined,
    recipients: m.recipients,
    body: m.body,
    snippet: m.snippet,
    sentAt: m.sentAt.toISOString(),
  }));

  const classifier = getClassifier();
  const draft = await classifier.draftFollowUp(rawMsgs, mailbox.address, thread.supplier, revision);

  await activity.create({
    threadId: thread.id,
    userId: user.id,
    action: revision ? "FOLLOWUP_DRAFT_REVISED" : "FOLLOWUP_DRAFT_GENERATED",
    meta: {
      provider: draft.provider,
      subject: draft.subject,
      ...(revision ? { instructions: revision.instructions.slice(0, 200) } : {}),
    },
  });

  return NextResponse.json({ ok: true, draft });
}
