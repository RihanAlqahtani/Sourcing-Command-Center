import { notifications, reminders, threads, users } from "@/lib/db";
import { buildReminderDueEmail, sendEmail } from "@/lib/email";

export interface SweepReport {
  remindersDue: number;
  threadsOverdue: number;
  notificationsCreated: number;
  remindersEmailed: number;
}

/**
 * Fires notifications for:
 *   - Reminders whose time has passed and are still PENDING
 *   - Tracked threads where we're awaiting reply and time-since-last-message > OVERDUE_AFTER_HOURS
 *
 * For each due reminder we:
 *   1. Promote status to OVERDUE (prevents double-firing)
 *   2. Create an in-app REMINDER_DUE notification for the creator
 *   3. Send the creator an email at their personal address (skipped cleanly
 *      when SMTP isn't configured)
 *
 * Thread overdue fires once per sweep day — deduped on (userId, threadId, OVERDUE, today).
 */
export async function runSweep(): Promise<SweepReport> {
  const now = new Date();
  const report: SweepReport = {
    remindersDue: 0,
    threadsOverdue: 0,
    notificationsCreated: 0,
    remindersEmailed: 0,
  };

  const due = await reminders.listDueByStatusPending();
  for (const r of due) {
    await reminders.update(r.id, { status: "OVERDUE" });
    await notifications.create({
      userId: r.userId,
      threadId: r.threadId,
      reminderId: r.id,
      type: "REMINDER_DUE",
      message: `Reminder: "${r.thread.subject}"${r.note ? ` — ${r.note}` : ""}`,
    });
    report.remindersDue++;
    report.notificationsCreated++;

    // Email the creator at their personal address. Skipped cleanly if SMTP off.
    const user = await users.findById(r.userId);
    if (user?.email) {
      const emailPayload = buildReminderDueEmail({
        recipientName: user.name,
        threadSubject: r.thread.subject,
        supplier: r.thread.supplier,
        note: r.note,
        threadId: r.threadId,
      });
      const sent = await sendEmail({ to: user.email, ...emailPayload });
      if (sent.ok) report.remindersEmailed++;
    }
  }

  const overdueHours = Number(process.env.OVERDUE_AFTER_HOURS || 48);
  const overdueCutoff = new Date(now.getTime() - overdueHours * 60 * 60 * 1000);

  const stuck = await threads.list(
    {
      isRelevant: true,
      status: ["AWAITING_REPLY", "FOLLOW_UP_NEEDED"],
      lastMessageAtBefore: overdueCutoff,
      lastMessageFromMe: true,
    },
    { orderBy: "lastMessageAt", direction: "asc" },
  );

  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);

  const teamUserIds = await users.listIds();

  for (const thread of stuck) {
    const recipients = thread.ownerId ? [thread.ownerId] : teamUserIds;
    let firedForThisThread = false;
    for (const userId of recipients) {
      const existing = await notifications.findTodayByThreadType({
        type: "OVERDUE",
        threadId: thread.id,
        userId,
        dayStart: startOfDay,
      });
      if (existing) continue;
      await notifications.create({
        userId,
        threadId: thread.id,
        type: "OVERDUE",
        message: `Overdue: no reply from supplier on "${thread.subject}" for ${overdueHours}h+`,
      });
      report.notificationsCreated++;
      firedForThisThread = true;
    }
    if (firedForThisThread) report.threadsOverdue++;
  }

  return report;
}
