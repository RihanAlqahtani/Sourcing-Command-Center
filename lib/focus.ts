import { reminders, threads } from "./db";

export type FocusKey =
  | "needs-attention"
  | "assigned-to-me"
  | "flagged"
  | "reminders"
  | "awaiting-reply"
  | "overdue"
  | "replied"
  | "new";

export interface ChipCount {
  key: FocusKey;
  value: number;
}

const OVERDUE_HOURS = () => Number(process.env.OVERDUE_AFTER_HOURS || 48);

/**
 * Per-user counts used to decorate the focused-view chip bar. One cheap count
 * query per chip, all fired in parallel. Kept here so every page that renders
 * the chip bar gets consistent numbers without duplicating SQL.
 *
 * Thread-based counts are scoped to `mailboxIds` — the active mailboxes for
 * the signed-in user — so users only see counts from their own mailbox(es).
 */
export async function getFocusCounts(userId: string, mailboxIds: string[]): Promise<ChipCount[]> {
  const now = new Date();
  const since24h = new Date(now.getTime() - 24 * 3600 * 1000);
  const overdueCutoff = new Date(now.getTime() - OVERDUE_HOURS() * 3600 * 1000);

  const [assignedToMe, flagged, awaiting, overdue, replied, fresh, myReminders] = await Promise.all([
    threads.count({ mailboxIds, ownerId: userId, statusNotIn: ["RESOLVED", "IGNORED"] }),
    threads.count({ mailboxIds, flagged: true, statusNotIn: ["RESOLVED", "IGNORED"] }),
    threads.count({ mailboxIds, status: "AWAITING_REPLY", isRelevant: true }),
    threads.count({
      mailboxIds,
      isRelevant: true,
      status: ["AWAITING_REPLY", "FOLLOW_UP_NEEDED"],
      lastMessageAtBefore: overdueCutoff,
      lastMessageFromMe: true,
    }),
    threads.count({ mailboxIds, status: "REPLIED" }),
    threads.count({ mailboxIds, isRelevant: true, createdAfter: since24h }),
    reminders.count({ userId, status: ["PENDING", "OVERDUE"] }),
  ]);

  // "Needs attention" is a union — we approximate with the sum of overdue threads and
  // my pending reminders, so the chip shows a meaningful size.
  const needsAttention = overdue + myReminders;

  return [
    { key: "needs-attention", value: needsAttention },
    { key: "assigned-to-me", value: assignedToMe },
    { key: "flagged", value: flagged },
    { key: "reminders", value: myReminders },
    { key: "awaiting-reply", value: awaiting },
    { key: "overdue", value: overdue },
    { key: "replied", value: replied },
    { key: "new", value: fresh },
  ];
}
