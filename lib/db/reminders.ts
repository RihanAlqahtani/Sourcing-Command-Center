import { supabase, unwrap, unwrapMaybe } from "@/lib/supabase";

export interface Reminder {
  id: string;
  threadId: string;
  userId: string;
  remindAt: Date;
  note: string | null;
  status: string;
  createdAt: Date;
  completedAt: Date | null;
}

export interface ReminderWithThread extends Reminder {
  thread: { id: string; subject: string; supplier: string | null; status?: string; category?: string };
  user: { id: string; name: string };
}

type Row = {
  id: string;
  thread_id: string;
  user_id: string;
  remind_at: string;
  note: string | null;
  status: string;
  created_at: string;
  completed_at: string | null;
};

type RowWithThread = Row & {
  thread: { id: string; subject: string; supplier: string | null; status?: string; category?: string } | null;
  user: { id: string; name: string } | null;
};

function toDomain(r: Row): Reminder {
  return {
    id: r.id,
    threadId: r.thread_id,
    userId: r.user_id,
    remindAt: new Date(r.remind_at),
    note: r.note,
    status: r.status,
    createdAt: new Date(r.created_at),
    completedAt: r.completed_at ? new Date(r.completed_at) : null,
  };
}

function toDomainWithThread(r: RowWithThread): ReminderWithThread {
  return {
    ...toDomain(r),
    thread: r.thread ?? { id: r.thread_id, subject: "(deleted thread)", supplier: null },
    user: r.user ?? { id: r.user_id, name: "Unknown" },
  };
}

const EXPAND_THREAD_USER =
  "*, thread:threads!thread_id(id, subject, supplier, status, category), user:users!user_id(id, name)";

export async function findById(id: string): Promise<Reminder | null> {
  const res = await supabase.from("reminders").select("*").eq("id", id).maybeSingle();
  const r = unwrapMaybe<Row>(res, "reminders.findById");
  return r ? toDomain(r) : null;
}

export async function create(input: {
  threadId: string;
  userId: string;
  remindAt: Date;
  note?: string;
}): Promise<Reminder> {
  const res = await supabase
    .from("reminders")
    .insert({
      thread_id: input.threadId,
      user_id: input.userId,
      remind_at: input.remindAt.toISOString(),
      note: input.note ?? null,
    })
    .select()
    .single();
  return toDomain(unwrap<Row>(res, "reminders.create"));
}

export async function update(
  id: string,
  patch: { status?: string; completedAt?: Date | null },
): Promise<Reminder> {
  const dbPatch: Record<string, unknown> = {};
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.completedAt !== undefined) {
    dbPatch.completed_at = patch.completedAt ? patch.completedAt.toISOString() : null;
  }
  const res = await supabase.from("reminders").update(dbPatch).eq("id", id).select().single();
  return toDomain(unwrap<Row>(res, "reminders.update"));
}

// --- Queries --------------------------------------------------------------

export interface ReminderFilter {
  userId?: string;
  threadId?: string;
  status?: string | string[];
  remindAtBefore?: Date;
  remindAtAfter?: Date;
  orStatusOverdueOrPendingDueBy?: Date;
}

function applyFilter(q: any, f: ReminderFilter): any {
  let x = q;
  if (f.userId) x = x.eq("user_id", f.userId);
  if (f.threadId) x = x.eq("thread_id", f.threadId);
  if (Array.isArray(f.status)) x = x.in("status", f.status);
  else if (f.status) x = x.eq("status", f.status);
  if (f.remindAtBefore) x = x.lte("remind_at", f.remindAtBefore.toISOString());
  if (f.remindAtAfter) x = x.gt("remind_at", f.remindAtAfter.toISOString());
  return x;
}

export async function count(filter: ReminderFilter = {}): Promise<number> {
  let q = supabase.from("reminders").select("*", { count: "exact", head: true });
  q = applyFilter(q, filter);
  const res = await q;
  if (res.error) throw new Error(`[supabase] reminders.count: ${res.error.message}`);
  return res.count ?? 0;
}

/**
 * Special-case for "my pending reminders that are either OVERDUE or
 * PENDING-but-already-past-due". PostgREST's .or() handles it.
 */
export async function countOverdueOrDue(userId: string, now: Date): Promise<number> {
  const res = await supabase
    .from("reminders")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId)
    .or(`status.eq.OVERDUE,and(status.eq.PENDING,remind_at.lte.${now.toISOString()})`);
  if (res.error) throw new Error(`[supabase] reminders.countOverdueOrDue: ${res.error.message}`);
  return res.count ?? 0;
}

export interface ListOptions {
  limit?: number;
  direction?: "asc" | "desc";
}

export async function list(
  filter: ReminderFilter = {},
  opts: ListOptions = {},
): Promise<ReminderWithThread[]> {
  let q = supabase
    .from("reminders")
    .select(EXPAND_THREAD_USER);
  q = applyFilter(q, filter);
  q = q.order("remind_at", { ascending: opts.direction !== "desc" });
  if (opts.limit) q = q.limit(opts.limit);
  const res = await q;
  return unwrap<RowWithThread[]>(res as any, "reminders.list").map(toDomainWithThread);
}

export async function listDueByStatusPending(): Promise<ReminderWithThread[]> {
  const now = new Date().toISOString();
  const res = await supabase
    .from("reminders")
    .select(EXPAND_THREAD_USER)
    .eq("status", "PENDING")
    .lte("remind_at", now);
  return unwrap<RowWithThread[]>(res, "reminders.listDueByStatusPending").map(toDomainWithThread);
}

/**
 * Group reminder counts by thread for a given thread id set.
 * Used by `withReminderCounts` on the dashboard. We fetch thread_id + status
 * rows for the candidate threads and count in JS — O(N) and tiny in practice.
 */
export async function countByThread(
  threadIds: string[],
  statuses: string[] = ["PENDING", "OVERDUE"],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (threadIds.length === 0) return out;
  const res = await supabase
    .from("reminders")
    .select("thread_id")
    .in("thread_id", threadIds)
    .in("status", statuses);
  const rows = unwrap<{ thread_id: string }[]>(res, "reminders.countByThread");
  for (const r of rows) out.set(r.thread_id, (out.get(r.thread_id) ?? 0) + 1);
  return out;
}

export async function list24hCompletedAndDismissed(
  userId: string | null = null,
  limit = 20,
): Promise<ReminderWithThread[]> {
  let q = supabase
    .from("reminders")
    .select(EXPAND_THREAD_USER)
    .in("status", ["DONE", "DISMISSED"])
    .order("completed_at", { ascending: false })
    .limit(limit);
  if (userId) q = q.eq("user_id", userId);
  const res = await q;
  return unwrap<RowWithThread[]>(res, "reminders.listCompleted").map(toDomainWithThread);
}
