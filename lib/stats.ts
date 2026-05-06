import { reminders, threads } from "@/lib/db";

const OVERDUE_HOURS = () => Number(process.env.OVERDUE_AFTER_HOURS || 48);

export interface DashboardStats {
  totalRelevant: number;
  newLast24h: number;
  awaitingReply: number;
  replied: number;
  overdueThreads: number;
  flaggedOpen: number;
  remindersDueSoon: number;
  remindersOverdueMine: number;
  myAssignedOpen: number;
  myPendingReminders: number;
  recentlyUpdated24h: number;
}

export async function getDashboardStats(
  userId: string,
  mailboxIds: string[],
): Promise<DashboardStats> {
  const now = new Date();
  const since24h = new Date(now.getTime() - 24 * 3600 * 1000);
  const overdueCutoff = new Date(now.getTime() - OVERDUE_HOURS() * 3600 * 1000);
  const soon = new Date(now.getTime() + 3 * 24 * 3600 * 1000);

  const [
    totalRelevant,
    newLast24h,
    awaitingReply,
    replied,
    overdueThreads,
    flaggedOpen,
    remindersDueSoon,
    remindersOverdueMine,
    myAssignedOpen,
    myPendingReminders,
    recentlyUpdated24h,
  ] = await Promise.all([
    threads.count({ mailboxIds, isRelevant: true }),
    threads.count({ mailboxIds, isRelevant: true, createdAfter: since24h }),
    threads.count({ mailboxIds, isRelevant: true, status: "AWAITING_REPLY" }),
    threads.count({ mailboxIds, status: "REPLIED" }),
    threads.count({
      mailboxIds,
      isRelevant: true,
      status: ["AWAITING_REPLY", "FOLLOW_UP_NEEDED"],
      lastMessageAtBefore: overdueCutoff,
      lastMessageFromMe: true,
    }),
    threads.count({ mailboxIds, flagged: true, statusNotIn: ["RESOLVED", "IGNORED"] }),
    reminders.count({ userId, status: ["PENDING", "OVERDUE"], remindAtBefore: soon }),
    reminders.countOverdueOrDue(userId, now),
    threads.count({ mailboxIds, ownerId: userId, statusNotIn: ["RESOLVED", "IGNORED"] }),
    reminders.count({ userId, status: ["PENDING", "OVERDUE"] }),
    threads.count({ mailboxIds, isRelevant: true, updatedAfter: since24h }),
  ]);

  return {
    totalRelevant,
    newLast24h,
    awaitingReply,
    replied,
    overdueThreads,
    flaggedOpen,
    remindersDueSoon,
    remindersOverdueMine,
    myAssignedOpen,
    myPendingReminders,
    recentlyUpdated24h,
  };
}

/**
 * Annotate each thread row with `_reminderCount` (active PENDING + OVERDUE).
 */
export async function withReminderCounts<T extends { id: string }>(
  list: T[],
): Promise<(T & { _reminderCount: number })[]> {
  if (!list.length) return [] as (T & { _reminderCount: number })[];
  const map = await reminders.countByThread(list.map((t) => t.id));
  return list.map((t) => ({ ...t, _reminderCount: map.get(t.id) ?? 0 }));
}

export interface AttentionItem {
  kind: "thread" | "reminder";
  id: string;
  threadId: string;
  title: string;
  subtitle?: string | null;
  reason: string;
  severity: "red" | "amber" | "blue";
  when: Date;
  supplier?: string | null;
  status?: string;
  category?: string;
  mine: boolean;
}

export async function getAttention(
  userId: string,
  mailboxIds: string[],
  max = 20,
): Promise<AttentionItem[]> {
  const now = new Date();
  const overdueCutoff = new Date(now.getTime() - OVERDUE_HOURS() * 3600 * 1000);
  const dueWithin24h = new Date(now.getTime() + 24 * 3600 * 1000);

  const [overdueThreads, myReminders, awaitingAssigned, unassignedAwaiting] = await Promise.all([
    threads.list(
      {
        mailboxIds,
        isRelevant: true,
        status: ["AWAITING_REPLY", "FOLLOW_UP_NEEDED"],
        lastMessageAtBefore: overdueCutoff,
        lastMessageFromMe: true,
      },
      { orderBy: "lastMessageAt", direction: "asc", limit: 12 },
    ),
    reminders.list(
      {
        userId,
        // We need either OVERDUE or (PENDING and remind_at <= now+24h).
        // Simplest: fetch all PENDING/OVERDUE reminders up to the 24h cutoff and filter.
        status: ["PENDING", "OVERDUE"],
        remindAtBefore: dueWithin24h,
      },
      { limit: 12 },
    ),
    threads.list(
      { mailboxIds, ownerId: userId, status: "AWAITING_REPLY", isRelevant: true },
      { orderBy: "lastMessageAt", direction: "asc", limit: 8 },
    ),
    threads.list(
      { mailboxIds, ownerId: null, status: "AWAITING_REPLY", isRelevant: true },
      { orderBy: "lastMessageAt", direction: "asc", limit: 6 },
    ),
  ]);

  const items: AttentionItem[] = [];

  for (const t of overdueThreads) {
    items.push({
      kind: "thread",
      id: t.id,
      threadId: t.id,
      title: t.subject,
      subtitle: t.summary,
      reason:
        t.ownerId === userId
          ? "Overdue (assigned to you)"
          : t.ownerId
            ? `Overdue (owner: ${t.owner?.name ?? "?"})`
            : "Overdue (unassigned)",
      severity: "red",
      when: t.lastMessageAt,
      supplier: t.supplier,
      status: t.status,
      category: t.category,
      mine: t.ownerId === userId,
    });
  }

  for (const r of myReminders) {
    items.push({
      kind: "reminder",
      id: r.id,
      threadId: r.threadId,
      title: r.thread.subject,
      subtitle: r.note,
      reason:
        r.status === "OVERDUE" || r.remindAt <= now ? "Your reminder is due" : "Your reminder — due soon",
      severity: r.status === "OVERDUE" || r.remindAt <= now ? "red" : "amber",
      when: r.remindAt,
      supplier: r.thread.supplier,
      status: r.thread.status,
      category: r.thread.category,
      mine: true,
    });
  }

  for (const t of awaitingAssigned) {
    if (items.some((i) => i.threadId === t.id)) continue;
    items.push({
      kind: "thread",
      id: t.id,
      threadId: t.id,
      title: t.subject,
      subtitle: t.summary,
      reason: "Awaiting supplier reply (assigned to you)",
      severity: "amber",
      when: t.lastMessageAt,
      supplier: t.supplier,
      status: t.status,
      category: t.category,
      mine: true,
    });
  }

  for (const t of unassignedAwaiting) {
    if (items.some((i) => i.threadId === t.id)) continue;
    items.push({
      kind: "thread",
      id: t.id,
      threadId: t.id,
      title: t.subject,
      subtitle: t.summary,
      reason: "Awaiting supplier reply (unassigned)",
      severity: "blue",
      when: t.lastMessageAt,
      supplier: t.supplier,
      status: t.status,
      category: t.category,
      mine: false,
    });
  }

  const rank = { red: 0, amber: 1, blue: 2 } as const;
  items.sort((a, b) => rank[a.severity] - rank[b.severity] || +a.when - +b.when);
  return items.slice(0, max);
}
