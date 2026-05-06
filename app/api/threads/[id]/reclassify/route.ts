import { NextResponse } from "next/server";
import { classifications, messages, threads } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { getClassifier } from "@/lib/ai";
import { resolveThreadMailbox } from "@/lib/active-mailbox";
import type { RawMessage } from "@/lib/types";

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const user = await requireUser();
  const thread = await threads.findById(params.id);
  if (!thread) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const mailbox = await resolveThreadMailbox(user, thread);
  if (!mailbox) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const msgs = await messages.listByThread(thread.id);
  const raw: RawMessage[] = msgs.map((m) => ({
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
  const c = await classifier.classifyThread(raw, mailbox.address);

  const updated = await threads.update(thread.id, {
    category: c.category,
    urgency: c.urgency,
    isRelevant: c.isRelevant,
    summary: c.summary ?? null,
    supplier: c.supplier ?? null,
    suggestedNextAction: c.nextAction ?? null,
    classificationConfidence: c.confidence,
  });
  await classifications.create({
    threadId: thread.id,
    category: c.category,
    urgency: c.urgency,
    isRelevant: c.isRelevant,
    confidence: c.confidence,
    summary: c.summary,
    supplier: c.supplier,
    nextAction: c.nextAction,
    provider: c.provider,
  });
  return NextResponse.json({ ok: true, thread: updated, classification: c });
}
