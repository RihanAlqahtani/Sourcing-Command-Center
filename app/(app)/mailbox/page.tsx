import Link from "next/link";
import { mailboxes, reminders, threads } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { getAttention, withReminderCounts } from "@/lib/stats";
import { getFocusCounts } from "@/lib/focus";
import { ThreadRow, type ThreadRowData } from "@/components/ThreadRow";
import { AttentionList } from "@/components/AttentionList";
import { ReminderActions } from "@/components/ReminderActions";
import { Badge, Card, ModuleIcon } from "@/components/ui";
import { CATEGORIES } from "@/lib/types";
import { prettyCategory, relativeTime } from "@/lib/format";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Building2,
  Clock,
  Flag,
  Inbox,
  MailCheck,
  Sparkles,
  UserCircle2,
  type LucideIcon,
} from "lucide-react";

/**
 * The ONE primary page. Every filter / view that used to live on its own
 * route is now a filter chip on this page. The list area shape shifts
 * based on the active filter:
 *   • default / status-based filters → ThreadRow list
 *   • "needs-attention"              → AttentionList (mixed priority feed)
 *   • "my-reminders"                 → reminder rows with Complete / Dismiss
 */
// force-dynamic ensures Sync mailbox → router.refresh() re-renders against
// fresh Supabase data rather than a cached segment.
export const dynamic = "force-dynamic";

type FilterKey =
  | "all"
  | "needs-attention"
  | "awaiting-reply"
  | "overdue"
  | "replied"
  | "flagged"
  | "assigned-to-me"
  | "my-reminders"
  | "new";

const FILTER_KEYS: FilterKey[] = [
  "all",
  "needs-attention",
  "awaiting-reply",
  "overdue",
  "replied",
  "flagged",
  "assigned-to-me",
  "my-reminders",
  "new",
];

const FILTER_META: Record<FilterKey, { label: string; icon: LucideIcon; tint: "primary" | "blue" | "amber" | "red" | "emerald" | "purple" }> = {
  all: { label: "All", icon: Inbox, tint: "blue" },
  "needs-attention": { label: "Needs attention", icon: AlertTriangle, tint: "amber" },
  "awaiting-reply": { label: "Awaiting reply", icon: Clock, tint: "amber" },
  overdue: { label: "Overdue", icon: AlertTriangle, tint: "red" },
  replied: { label: "Replied", icon: MailCheck, tint: "emerald" },
  flagged: { label: "Flagged", icon: Flag, tint: "amber" },
  "assigned-to-me": { label: "Assigned to me", icon: UserCircle2, tint: "primary" },
  "my-reminders": { label: "My reminders", icon: Bell, tint: "amber" },
  new: { label: "New (24h)", icon: Sparkles, tint: "purple" },
};

export default async function MailboxPage({
  searchParams,
}: {
  searchParams: { filter?: string; category?: string; relevance?: string };
}) {
  const user = await requireUser();
  const rawFilter = (searchParams.filter || "all") as FilterKey;
  const filter: FilterKey = FILTER_KEYS.includes(rawFilter) ? rawFilter : "all";
  const categoryFilter =
    searchParams.category && (CATEGORIES as readonly string[]).includes(searchParams.category)
      ? searchParams.category
      : undefined;
  const relevance = searchParams.relevance;

  // Active-mailbox scoping: every thread query is restricted to the
  // signed-in user's mailbox(es). One user's mailbox is never visible to
  // another user.
  const userMailboxes = await mailboxes.listActiveByUser(user.id);
  const mailboxIds = userMailboxes.map((m) => m.id);
  const primaryMailbox = userMailboxes[0] ?? null;

  const [chipCounts, totalCount] = await Promise.all([
    getFocusCounts(user.id, mailboxIds),
    threads.count({ mailboxIds }),
  ]);

  const countFor = (k: FilterKey): number => {
    if (k === "all") return totalCount;
    if (k === "needs-attention") return chipCounts.find((c) => c.key === "needs-attention")?.value ?? 0;
    if (k === "awaiting-reply") return chipCounts.find((c) => c.key === "awaiting-reply")?.value ?? 0;
    if (k === "overdue") return chipCounts.find((c) => c.key === "overdue")?.value ?? 0;
    if (k === "replied") return chipCounts.find((c) => c.key === "replied")?.value ?? 0;
    if (k === "flagged") return chipCounts.find((c) => c.key === "flagged")?.value ?? 0;
    if (k === "assigned-to-me") return chipCounts.find((c) => c.key === "assigned-to-me")?.value ?? 0;
    if (k === "my-reminders") return chipCounts.find((c) => c.key === "reminders")?.value ?? 0;
    if (k === "new") return chipCounts.find((c) => c.key === "new")?.value ?? 0;
    return 0;
  };

  const qs = (overrides: Partial<Record<string, string | undefined>>) => {
    const params = new URLSearchParams();
    if (overrides.filter && overrides.filter !== "all") params.set("filter", overrides.filter);
    else if (overrides.filter !== "all" && filter !== "all") params.set("filter", filter);
    if (overrides.category !== undefined) {
      if (overrides.category) params.set("category", overrides.category);
    } else if (categoryFilter) params.set("category", categoryFilter);
    if (overrides.relevance !== undefined) {
      if (overrides.relevance) params.set("relevance", overrides.relevance);
    } else if (relevance) params.set("relevance", relevance);
    const s = params.toString();
    return s ? `/mailbox?${s}` : "/mailbox";
  };

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-[var(--foreground)]">
          Mailbox
        </h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          {primaryMailbox
            ? `${primaryMailbox.address} · ${primaryMailbox.lastSyncedAt ? `last synced ${relativeTime(primaryMailbox.lastSyncedAt)}` : "not synced yet"}`
            : "No mailbox linked to your account yet — try syncing once."}
        </p>
      </div>

      {/* Primary filter chips — replaces KPI tiles + focus views + reminders page */}
      <div className="mb-4 flex flex-wrap gap-2">
        {FILTER_KEYS.map((k) => {
          const active = filter === k;
          const meta = FILTER_META[k];
          const c = countFor(k);
          return (
            <Link key={k} href={qs({ filter: k })}>
              <Badge variant={active ? "default" : "outline"} className="h-7 px-3">
                <meta.icon className="h-3 w-3" />
                {meta.label}
                {c > 0 && <span className={active ? "opacity-80" : "opacity-60"}>· {c}</span>}
              </Badge>
            </Link>
          );
        })}
      </div>

      {/* Secondary filters — category + relevance (only relevant for thread-based filters) */}
      {filter !== "my-reminders" && filter !== "needs-attention" && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          <Link href={qs({ relevance: "relevant" })}>
            <Badge variant={relevance === "relevant" ? "default" : "outline"}>Relevant</Badge>
          </Link>
          <Link href={qs({ relevance: "irrelevant" })}>
            <Badge variant={relevance === "irrelevant" ? "default" : "outline"}>Not relevant</Badge>
          </Link>
          {relevance && (
            <Link href={qs({ relevance: "" })}>
              <Badge variant="outline">× clear relevance</Badge>
            </Link>
          )}
          <span className="mx-1 h-5 w-px bg-[var(--border)]" />
          {CATEGORIES.filter((c) => c !== "UNCLASSIFIED").map((c) => (
            <Link key={c} href={qs({ category: c })}>
              <Badge variant={categoryFilter === c ? "default" : "outline"}>
                {prettyCategory(c)}
              </Badge>
            </Link>
          ))}
          {categoryFilter && (
            <Link href={qs({ category: "" })}>
              <Badge variant="outline">× clear category</Badge>
            </Link>
          )}
        </div>
      )}

      {/* Active-filter indicator — visible whenever any filter (primary or
          secondary) is active. Always offers an explicit "back to all emails"
          path so the user is never stuck inside a filtered view. */}
      <ActiveFilterBar
        filter={filter}
        categoryFilter={categoryFilter}
        relevance={relevance}
      />

      {/* Content area switches based on filter */}
      {filter === "needs-attention" ? (
        <NeedsAttentionSection userId={user.id} mailboxIds={mailboxIds} />
      ) : filter === "my-reminders" ? (
        <MyRemindersSection userId={user.id} />
      ) : (
        <ThreadListSection
          filter={filter}
          userId={user.id}
          mailboxIds={mailboxIds}
          categoryFilter={categoryFilter}
          relevance={relevance}
        />
      )}
    </div>
  );
}

function ActiveFilterBar({
  filter,
  categoryFilter,
  relevance,
}: {
  filter: FilterKey;
  categoryFilter?: string;
  relevance?: string;
}) {
  if (filter === "all" && !categoryFilter && !relevance) return null;
  const ActiveIcon = FILTER_META[filter].icon;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-xs">
      <span className="text-[var(--muted-foreground)]">Showing:</span>
      {filter !== "all" && (
        <Badge variant="info">
          <ActiveIcon className="h-3 w-3" />
          {FILTER_META[filter].label}
        </Badge>
      )}
      {categoryFilter && <Badge variant="info">{prettyCategory(categoryFilter)}</Badge>}
      {relevance && (
        <Badge variant="info">
          {relevance === "relevant" ? "Relevant only" : "Not relevant only"}
        </Badge>
      )}
      <span className="flex-1" />
      <Link
        href="/mailbox"
        className="inline-flex items-center gap-1 text-[var(--primary)] hover:underline"
      >
        <ArrowLeft className="h-3 w-3" /> Back to all emails
      </Link>
    </div>
  );
}

async function NeedsAttentionSection({
  userId,
  mailboxIds,
}: {
  userId: string;
  mailboxIds: string[];
}) {
  const items = await getAttention(userId, mailboxIds, 50);
  return <AttentionList items={items} />;
}

async function MyRemindersSection({ userId }: { userId: string }) {
  const now = new Date();
  const [pending, overdue, done] = await Promise.all([
    reminders.list({ userId, status: "PENDING", remindAtAfter: now }, { direction: "asc" }),
    reminders.list(
      { userId, status: ["PENDING", "OVERDUE"], remindAtBefore: now },
      { direction: "asc" },
    ),
    reminders.list24hCompletedAndDismissed(userId, 10),
  ]);

  const row = (r: (typeof pending)[number]) => (
    <Card key={r.id} className="flex items-start justify-between gap-3 p-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/threads/${r.threadId}`}
            className="text-sm font-semibold text-[var(--foreground)] hover:text-[var(--primary)]"
          >
            {r.thread.subject}
          </Link>
          <Badge variant="info">yours</Badge>
        </div>
        {r.thread.supplier && (
          <div className="mt-0.5 flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
            <Building2 className="h-3 w-3" /> {r.thread.supplier}
          </div>
        )}
        {r.note && <div className="mt-0.5 text-xs text-[var(--muted-foreground)]">{r.note}</div>}
        <div className="mt-1 text-xs text-[var(--muted-foreground)] tabular-nums">
          {r.remindAt.toLocaleString()}
        </div>
      </div>
      {(r.status === "PENDING" || r.status === "OVERDUE") && <ReminderActions reminderId={r.id} />}
    </Card>
  );

  const block = (title: string, color: "red" | "amber" | "blue", count: number, body: React.ReactNode, empty: string) => (
    <section className="mb-5">
      <div className="mb-2 flex items-center gap-2">
        <ModuleIcon icon={Bell} color={color} size="sm" />
        <h2 className="text-sm font-semibold text-[var(--foreground)]">{title}</h2>
        <Badge variant="outline">{count}</Badge>
      </div>
      {count === 0 ? (
        <Card className="p-4">
          <p className="text-sm text-[var(--muted-foreground)]">{empty}</p>
        </Card>
      ) : (
        <div className="space-y-2">{body}</div>
      )}
    </section>
  );

  return (
    <>
      {block("Overdue", "red", overdue.length, overdue.map(row), "No overdue reminders.")}
      {block("Upcoming", "amber", pending.length, pending.map(row), "Nothing scheduled yet.")}
      {block(
        "Completed / dismissed",
        "blue",
        done.length,
        done.map(row),
        "No completed reminders yet.",
      )}
    </>
  );
}

async function ThreadListSection({
  filter,
  userId,
  mailboxIds,
  categoryFilter,
  relevance,
}: {
  filter: Exclude<FilterKey, "needs-attention" | "my-reminders">;
  userId: string;
  mailboxIds: string[];
  categoryFilter?: string;
  relevance?: string;
}) {
  const now = new Date();
  const since24h = new Date(now.getTime() - 24 * 3600 * 1000);
  const overdueCutoff = new Date(
    now.getTime() - Number(process.env.OVERDUE_AFTER_HOURS || 48) * 3600 * 1000,
  );

  const base: Parameters<typeof threads.list>[0] = { mailboxIds };
  if (categoryFilter) base.category = categoryFilter;
  if (relevance === "relevant") base.isRelevant = true;
  else if (relevance === "irrelevant") base.isRelevant = false;

  let rows: Awaited<ReturnType<typeof threads.list>>;
  switch (filter) {
    case "awaiting-reply":
      rows = await threads.list(
        { ...base, status: "AWAITING_REPLY", isRelevant: base.isRelevant ?? true },
        { orderBy: "lastMessageAt", direction: "asc", limit: 100 },
      );
      break;
    case "overdue":
      rows = await threads.list(
        {
          ...base,
          isRelevant: true,
          status: ["AWAITING_REPLY", "FOLLOW_UP_NEEDED"],
          lastMessageAtBefore: overdueCutoff,
          lastMessageFromMe: true,
        },
        { orderBy: "lastMessageAt", direction: "asc", limit: 100 },
      );
      break;
    case "replied":
      rows = await threads.list(
        { ...base, status: "REPLIED" },
        { orderBy: "lastMessageAt", direction: "desc", limit: 100 },
      );
      break;
    case "flagged":
      rows = await threads.list(
        { ...base, flagged: true, statusNotIn: ["RESOLVED", "IGNORED"] },
        { orderBy: "lastMessageAt", direction: "desc", limit: 100 },
      );
      break;
    case "assigned-to-me":
      rows = await threads.list(
        { ...base, ownerId: userId, statusNotIn: ["RESOLVED", "IGNORED"] },
        { orderBy: "lastMessageAt", direction: "desc", limit: 100 },
      );
      break;
    case "new":
      rows = await threads.list(
        { ...base, isRelevant: true, createdAfter: since24h },
        { orderBy: "lastMessageAt", direction: "desc", limit: 100 },
      );
      break;
    case "all":
    default:
      rows = await threads.list(base, { orderBy: "lastMessageAt", direction: "desc", limit: 100 });
  }

  const withCounts = await withReminderCounts(rows);

  if (withCounts.length === 0) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-[var(--muted-foreground)]">
          Nothing here. Try the Sync mailbox button at the top-right, or switch filters.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-2">
      {withCounts.map((t: ThreadRowData) => (
        <ThreadRow key={t.id} thread={t} />
      ))}
    </div>
  );
}
