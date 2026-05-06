import { notFound } from "next/navigation";
import { activity, mailboxes, messages, reminders, threads, users } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { ThreadActions } from "@/components/ThreadActions";
import { ReminderForm } from "@/components/ReminderForm";
import { FollowUpDraft } from "@/components/FollowUpDraft";
import {
  absoluteTime,
  categoryVariant,
  prettyCategory,
  relativeTime,
  statusVariant,
  urgencyVariant,
} from "@/lib/format";
import { Badge, Card, ModuleIcon } from "@/components/ui";
import { ArrowLeft, Bell, Building2, Flag, Mail, Sparkles } from "lucide-react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type ThreadReminderRow = {
  id: string;
  remindAt: Date;
  note: string | null;
  status: string;
  user: { id: string; name: string };
};

async function listThreadReminders(threadId: string): Promise<ThreadReminderRow[]> {
  const res = await supabase
    .from("reminders")
    .select("id, remind_at, note, status, user:users!user_id(id, name)")
    .eq("thread_id", threadId)
    .order("remind_at", { ascending: true });
  if (res.error) throw new Error(`[thread page] reminders: ${res.error.message}`);
  return ((res.data as any[]) ?? []).map((r) => ({
    id: r.id,
    remindAt: new Date(r.remind_at),
    note: r.note,
    status: r.status,
    user: r.user ?? { id: "", name: "Unknown" },
  }));
}

export default async function ThreadPage({ params }: { params: { id: string } }) {
  const user = await requireUser();
  const thread = await threads.findById(params.id);
  if (!thread) notFound();

  // Cross-mailbox guard: only render threads that belong to one of the
  // signed-in user's active mailboxes.
  const userMailboxes = await mailboxes.listActiveByUser(user.id);
  if (!userMailboxes.some((m) => m.id === thread.mailboxId)) notFound();

  const [threadMessages, threadReminders, threadActivity, allUsers] = await Promise.all([
    messages.listByThread(thread.id),
    listThreadReminders(thread.id),
    activity.listForThread(thread.id, 15),
    users.list(),
  ]);

  return (
    <div>
      <Link
        href="/mailbox"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to mailbox
      </Link>
      <div className="mb-5 flex items-start gap-3">
        {thread.flagged && (
          <Flag className="mt-1 h-5 w-5 shrink-0 text-[oklch(0.55_0.188_70.08)]" />
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl md:text-3xl font-bold tracking-tight text-[var(--foreground)]">
            {thread.subject}
          </h1>
          {thread.supplier && (
            <p className="mt-1 flex items-center gap-1.5 text-sm text-[var(--muted-foreground)]">
              <Building2 className="h-3.5 w-3.5" /> {thread.supplier}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Badge variant={categoryVariant(thread.category)}>{prettyCategory(thread.category)}</Badge>
            <Badge variant={urgencyVariant(thread.urgency)}>{thread.urgency}</Badge>
            <Badge variant={statusVariant(thread.status)}>
              {thread.status.replace(/_/g, " ")}
            </Badge>
            {thread.classificationConfidence !== null && (
              <Badge variant="outline">
                AI confidence: {(thread.classificationConfidence! * 100).toFixed(0)}%
              </Badge>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {(thread.summary || thread.suggestedNextAction) && (
            <Card className="p-4">
              {thread.summary && (
                <>
                  <div className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                    <Sparkles className="h-3 w-3" /> AI Summary
                  </div>
                  <p className="text-sm text-[var(--foreground)]">{thread.summary}</p>
                </>
              )}
              {thread.suggestedNextAction && (
                <div className="mt-3 rounded-md border border-[oklch(0.623_0.188_259.81/0.25)] bg-[oklch(0.623_0.188_259.81/0.08)] p-3 text-sm text-[oklch(0.45_0.188_259.81)]">
                  <span className="font-medium">Suggested next step:</span>{" "}
                  {thread.suggestedNextAction}
                </div>
              )}
            </Card>
          )}

          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <ModuleIcon icon={Mail} color="blue" size="sm" />
              <h2 className="text-sm font-semibold text-[var(--foreground)]">Messages</h2>
              <Badge variant="outline">{threadMessages.length}</Badge>
            </div>
            {threadMessages.map((m) => (
              <Card
                key={m.id}
                className={`p-4 ${m.senderIsMe ? "border-l-4 border-l-[var(--primary)]" : ""}`}
              >
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <div className="text-sm font-medium text-[var(--foreground)]">
                    {m.senderName || m.sender}
                    {m.senderIsMe && (
                      <span className="ml-1 text-xs text-[var(--primary)]">(you)</span>
                    )}
                  </div>
                  <div
                    className="text-xs text-[var(--muted-foreground)]"
                    title={absoluteTime(m.sentAt)}
                  >
                    {relativeTime(m.sentAt)}
                  </div>
                </div>
                <div className="mb-2 text-xs text-[var(--muted-foreground)]">
                  To: {m.recipients.join(", ")}
                </div>
                <div className="whitespace-pre-wrap text-sm text-[var(--foreground)]">{m.body}</div>
              </Card>
            ))}
          </div>

          {threadActivity.length > 0 && (
            <Card className="p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                Activity
              </div>
              <ul className="space-y-1.5 text-sm">
                {threadActivity.map((a) => (
                  <li key={a.id} className="flex justify-between gap-2 text-[var(--muted-foreground)]">
                    <span>
                      <span className="font-mono text-xs">{a.action}</span>
                      {a.user && <span> · {a.user.name}</span>}
                    </span>
                    <span className="whitespace-nowrap text-xs text-[var(--muted-foreground)] tabular-nums">
                      {relativeTime(a.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <ThreadActions
            threadId={thread.id}
            flagged={thread.flagged}
            status={thread.status}
            ownerId={thread.ownerId}
            users={allUsers}
          />
          <FollowUpDraft threadId={thread.id} supplier={thread.supplier} />
          <ReminderForm threadId={thread.id} supplier={thread.supplier} />

          {threadReminders.length > 0 && (
            <Card className="p-4">
              <div className="mb-2 flex items-center gap-2">
                <ModuleIcon icon={Bell} color="amber" size="sm" />
                <div className="text-sm font-semibold text-[var(--foreground)]">Reminders</div>
              </div>
              <ul className="space-y-2">
                {threadReminders.map((r) => {
                  const variant =
                    r.status === "PENDING"
                      ? "warning"
                      : r.status === "OVERDUE"
                        ? "danger"
                        : r.status === "DONE"
                          ? "success"
                          : "secondary";
                  return (
                    <li key={r.id} className="text-sm">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-medium text-[var(--foreground)] tabular-nums">
                          {r.remindAt.toLocaleString()}
                        </span>
                        <Badge variant={variant as any}>{r.status}</Badge>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                        by {r.user.name}
                        {r.note ? ` · ${r.note}` : ""}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
