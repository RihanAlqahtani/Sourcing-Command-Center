import {
  activity,
  classifications as classificationsRepo,
  mailboxes,
  messages,
  notifications,
  threads,
  users,
} from "@/lib/db";
import { getMailboxAdapter } from "./mailbox";
import { getClassifier } from "./ai";
import type { RawMessage } from "./types";

export interface SyncReport {
  mailboxesProcessed: number;
  messagesIngested: number;
  threadsCreated: number;
  threadsUpdated: number;
  repliesDetected: number;
  awaitingReplyUpdated: number;
  notificationsCreated: number;
}

/**
 * Pulls every message from the configured mailbox adapter, groups into threads,
 * classifies each thread, auto-sets AWAITING_REPLY when our side sent the last
 * message on a relevant thread, detects new supplier replies, and emits
 * notifications.
 *
 * Shared-mailbox semantics:
 *   - The mailbox belongs to an account but is *visible* to every active user.
 *   - NEW_RELEVANT and unowned REPLY_RECEIVED / OVERDUE broadcast to every user
 *     so the whole team sees new shared mail land.
 *   - Once a thread has an ownerId, notifications narrow to that owner.
 *
 * Safe to re-run: externalMessageId / externalThreadId dedupe at the DB layer.
 */
export async function runSync(): Promise<SyncReport> {
  const adapter = getMailboxAdapter();
  const classifier = getClassifier();
  const ownerAddress = adapter.ownerAddress();

  const report: SyncReport = {
    mailboxesProcessed: 0,
    messagesIngested: 0,
    threadsCreated: 0,
    threadsUpdated: 0,
    repliesDetected: 0,
    awaitingReplyUpdated: 0,
    notificationsCreated: 0,
  };

  const activeMailboxes = await mailboxes.listActiveByAddress(ownerAddress);
  if (!activeMailboxes.length) {
    console.warn(
      `[sync] No mailbox registered for ${ownerAddress}. Run \`npm run db:seed\` to create the mailbox row.`,
    );
    return report;
  }

  // Everyone with an account is a "team member" of the shared procurement mailbox.
  const teamUserIds = await users.listIds();

  const raw = await adapter.fetchAllMessages();
  const byThread = new Map<string, RawMessage[]>();
  for (const m of raw) {
    const arr = byThread.get(m.externalThreadId) || [];
    arr.push(m);
    byThread.set(m.externalThreadId, arr);
  }

  const MANUAL_STATUSES = new Set(["FLAGGED", "FOLLOW_UP_NEEDED", "WAITING_INTERNAL", "RESOLVED"]);

  // Bulk pre-load per mailbox: all existing threads and all their message IDs
  // in two round-trips instead of N-per-thread during the sync loop. This is
  // the biggest practical speedup for repeat syncs of large mailboxes.
  const preloadByMailbox = new Map<
    string,
    {
      existingThreadsByExt: Map<string, Awaited<ReturnType<typeof threads.listAllForMailbox>>[number]>;
      existingMsgIdsByThreadId: Map<string, Set<string>>;
    }
  >();
  for (const mailbox of activeMailboxes) {
    const list = await threads.listAllForMailbox(mailbox.id);
    const existingThreadsByExt = new Map(list.map((t) => [t.externalThreadId, t]));
    const candidateThreadIds = list
      .filter((t) => byThread.has(t.externalThreadId))
      .map((t) => t.id);
    const existingMsgIdsByThreadId = await messages.externalIdsByThread(candidateThreadIds);
    preloadByMailbox.set(mailbox.id, { existingThreadsByExt, existingMsgIdsByThreadId });
  }

  // Classify + persist one thread. Kept as a closure so the concurrency pool
  // can schedule many of these in parallel without duplicating state.
  async function processThread(
    mailbox: (typeof activeMailboxes)[number],
    externalThreadId: string,
    msgs: RawMessage[],
  ) {
    const sorted = [...msgs].sort((a, b) => +new Date(a.sentAt) - +new Date(b.sentAt));
    const latest = sorted[sorted.length - 1];

    const preload = preloadByMailbox.get(mailbox.id)!;
    const existingThread = preload.existingThreadsByExt.get(externalThreadId) ?? null;
    const existingIds = existingThread
      ? preload.existingMsgIdsByThreadId.get(existingThread.id) ?? new Set<string>()
      : new Set<string>();
    const newMsgs = sorted.filter((m) => !existingIds.has(m.externalMessageId));

    // Fast path: existing thread, no new messages, no classification change.
    // Nothing to write; nothing to notify; we can skip this thread entirely.
    if (existingThread && newMsgs.length === 0) return;
    const priorStatus = existingThread?.status ?? null;
    const priorLatestFromMe = existingThread?.lastMessageFromMe ?? false;

    // Only classify when there's actually something new to reason about:
    //   • brand-new thread, or
    //   • new inbound/outbound messages on an existing thread.
    // Re-classifying unchanged threads on every sync is the biggest hidden
    // cost (seconds per thread × hundreds of threads); users who want to
    // force a fresh classification can use the "Re-run AI classification"
    // button on the thread page, which still calls the classifier directly.
    const needsClassification = !existingThread || newMsgs.length > 0;

    const classification = needsClassification
      ? await classifier.classifyThread(sorted, ownerAddress)
      : {
          category: existingThread!.category,
          urgency: existingThread!.urgency,
          isRelevant: existingThread!.isRelevant,
          confidence: existingThread!.classificationConfidence ?? 0.7,
          summary: existingThread!.summary ?? undefined,
          supplier: existingThread!.supplier ?? undefined,
          nextAction: existingThread!.suggestedNextAction ?? undefined,
          provider: "cached" as const,
        };
    const latestFromMe = latest.sender.toLowerCase() === ownerAddress.toLowerCase();
    const participants = Array.from(new Set(sorted.flatMap((m) => [m.sender, ...m.recipients])));

    const createStatus = !classification.isRelevant
      ? "IGNORED"
      : latestFromMe
        ? "AWAITING_REPLY"
        : "NEW";
    let nextStatus: string | undefined;
    if (existingThread && newMsgs.length > 0) {
      if (!classification.isRelevant) nextStatus = "IGNORED";
      else if (priorStatus && MANUAL_STATUSES.has(priorStatus)) nextStatus = undefined;
      else if (latestFromMe && priorStatus !== "AWAITING_REPLY") nextStatus = "AWAITING_REPLY";
    }
    const willBeAwaitingReply = nextStatus === "AWAITING_REPLY" && priorStatus !== "AWAITING_REPLY";
    if (willBeAwaitingReply) report.awaitingReplyUpdated++;

    const thread = await threads.upsertByExternalId({
      mailboxId: mailbox.id,
      externalThreadId,
      create: {
        subject: sorted[0].subject,
        participants,
        category: classification.category,
        urgency: classification.urgency,
        isRelevant: classification.isRelevant,
        summary: classification.summary,
        supplier: classification.supplier,
        suggestedNextAction: classification.nextAction,
        classificationConfidence: classification.confidence,
        lastMessageAt: new Date(latest.sentAt),
        lastMessageFromMe: latestFromMe,
        status: createStatus,
      },
      update: {
        participants,
        category: classification.category,
        urgency: classification.urgency,
        isRelevant: classification.isRelevant,
        summary: classification.summary,
        supplier: classification.supplier,
        suggestedNextAction: classification.nextAction,
        classificationConfidence: classification.confidence,
        lastMessageAt: new Date(latest.sentAt),
        lastMessageFromMe: latestFromMe,
        ...(nextStatus ? { status: nextStatus } : {}),
      },
    });

    if (!existingThread) report.threadsCreated++;
    else if (newMsgs.length) report.threadsUpdated++;

    for (const m of newMsgs) {
      await messages.create({
        threadId: thread.id,
        externalMessageId: m.externalMessageId,
        sender: m.sender,
        senderName: m.senderName,
        senderIsMe: m.sender.toLowerCase() === ownerAddress.toLowerCase(),
        recipients: m.recipients,
        subject: m.subject,
        snippet: (m.snippet || m.body).slice(0, 240),
        body: m.body,
        sentAt: new Date(m.sentAt),
        isSupplierReply:
          m.sender.toLowerCase() !== ownerAddress.toLowerCase() && classification.isRelevant,
      });
      report.messagesIngested++;
    }

    if (needsClassification) {
      await classificationsRepo.create({
        threadId: thread.id,
        category: classification.category,
        urgency: classification.urgency,
        isRelevant: classification.isRelevant,
        confidence: classification.confidence,
        summary: classification.summary,
        supplier: classification.supplier,
        nextAction: classification.nextAction,
        provider: classification.provider as "rules" | "local",
      });
    }

    const replyDetected =
      existingThread &&
      newMsgs.length > 0 &&
      priorLatestFromMe === true &&
      !latestFromMe &&
      classification.isRelevant;

    if (replyDetected) {
      report.repliesDetected++;
      await threads.update(thread.id, { status: "REPLIED" });
      await activity.create({
        threadId: thread.id,
        action: "REPLY_DETECTED",
        meta: { from: latest.sender },
      });
      const recipients = thread.ownerId ? [thread.ownerId] : teamUserIds;
      await notifications.createMany(
        recipients.map((userId) => ({
          userId,
          threadId: thread.id,
          type: "REPLY_RECEIVED",
          message: `Reply from ${latest.sender} on "${thread.subject}"`,
        })),
      );
      report.notificationsCreated += recipients.length;
    }

    if (!existingThread && classification.isRelevant) {
      await notifications.createMany(
        teamUserIds.map((userId) => ({
          userId,
          threadId: thread.id,
          type: "NEW_RELEVANT",
          message: `New ${classification.category.toLowerCase().replace(/_/g, " ")}: "${thread.subject}"`,
        })),
      );
      report.notificationsCreated += teamUserIds.length;
    }
  }

  const CONCURRENCY = Math.max(1, Number(process.env.SYNC_CONCURRENCY || 4));

  for (const mailbox of activeMailboxes) {
    report.mailboxesProcessed++;
    // Process threads in parallel pools so the LLM round-trips overlap.
    // Each pool finishes before we start the next to keep back-pressure on the
    // LLM and Supabase (avoids flooding when mailbox has 100+ threads).
    const entries = Array.from(byThread.entries());
    for (let i = 0; i < entries.length; i += CONCURRENCY) {
      const slice = entries.slice(i, i + CONCURRENCY);
      await Promise.all(
        slice.map(([externalThreadId, msgs]) =>
          processThread(mailbox, externalThreadId, msgs).catch((err) => {
            // One bad thread shouldn't kill the whole sync. Log and move on.
            console.error(
              `[sync] thread ${externalThreadId} failed: ${(err as Error).message}`,
            );
          }),
        ),
      );
    }
    await mailboxes.markSynced(mailbox.id);
  }

  return report;
}
