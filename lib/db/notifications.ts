import { supabase, unwrap, unwrapMaybe } from "@/lib/supabase";

export interface Notification {
  id: string;
  userId: string;
  threadId: string | null;
  reminderId: string | null;
  type: string;
  message: string;
  read: boolean;
  createdAt: Date;
}

type Row = {
  id: string;
  user_id: string;
  thread_id: string | null;
  reminder_id: string | null;
  type: string;
  message: string;
  read: boolean;
  created_at: string;
};

function toDomain(r: Row): Notification {
  return {
    id: r.id,
    userId: r.user_id,
    threadId: r.thread_id,
    reminderId: r.reminder_id,
    type: r.type,
    message: r.message,
    read: r.read,
    createdAt: new Date(r.created_at),
  };
}

export async function findById(id: string): Promise<Notification | null> {
  const res = await supabase.from("notifications").select("*").eq("id", id).maybeSingle();
  const r = unwrapMaybe<Row>(res, "notifications.findById");
  return r ? toDomain(r) : null;
}

export async function create(input: {
  userId: string;
  threadId?: string | null;
  reminderId?: string | null;
  type: string;
  message: string;
}): Promise<Notification> {
  const res = await supabase
    .from("notifications")
    .insert({
      user_id: input.userId,
      thread_id: input.threadId ?? null,
      reminder_id: input.reminderId ?? null,
      type: input.type,
      message: input.message,
    })
    .select()
    .single();
  return toDomain(unwrap<Row>(res, "notifications.create"));
}

export async function createMany(
  rows: Array<{
    userId: string;
    threadId?: string | null;
    reminderId?: string | null;
    type: string;
    message: string;
  }>,
): Promise<number> {
  if (rows.length === 0) return 0;
  const res = await supabase.from("notifications").insert(
    rows.map((r) => ({
      user_id: r.userId,
      thread_id: r.threadId ?? null,
      reminder_id: r.reminderId ?? null,
      type: r.type,
      message: r.message,
    })),
  );
  if (res.error) throw new Error(`[supabase] notifications.createMany: ${res.error.message}`);
  return rows.length;
}

export async function listForUser(userId: string, limit = 100): Promise<Notification[]> {
  const res = await supabase
    .from("notifications")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return unwrap<Row[]>(res, "notifications.listForUser").map(toDomain);
}

export async function countUnreadForUser(userId: string): Promise<number> {
  const res = await supabase
    .from("notifications")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("read", false);
  if (res.error) throw new Error(`[supabase] notifications.countUnread: ${res.error.message}`);
  return res.count ?? 0;
}

export async function count(filter: { type?: string; userId?: string; reminderId?: string } = {}): Promise<number> {
  let q = supabase.from("notifications").select("*", { count: "exact", head: true });
  if (filter.type) q = q.eq("type", filter.type);
  if (filter.userId) q = q.eq("user_id", filter.userId);
  if (filter.reminderId) q = q.eq("reminder_id", filter.reminderId);
  const res = await q;
  if (res.error) throw new Error(`[supabase] notifications.count: ${res.error.message}`);
  return res.count ?? 0;
}

export async function markRead(id: string): Promise<Notification> {
  const res = await supabase
    .from("notifications")
    .update({ read: true })
    .eq("id", id)
    .select()
    .single();
  return toDomain(unwrap<Row>(res, "notifications.markRead"));
}

export async function markAllReadForUser(userId: string): Promise<number> {
  const res = await supabase
    .from("notifications")
    .update({ read: true })
    .eq("user_id", userId)
    .eq("read", false)
    .select("id");
  if (res.error) throw new Error(`[supabase] notifications.markAllRead: ${res.error.message}`);
  return (res.data as unknown as { id: string }[] | null)?.length ?? 0;
}

/**
 * Has a notification of this type been fired today for the given thread+user?
 * Used by the overdue sweep to avoid re-notifying the same pair multiple times
 * per day.
 */
export async function findTodayByThreadType(params: {
  type: string;
  threadId: string;
  userId: string;
  dayStart: Date;
}): Promise<Notification | null> {
  const res = await supabase
    .from("notifications")
    .select("*")
    .eq("type", params.type)
    .eq("thread_id", params.threadId)
    .eq("user_id", params.userId)
    .gte("created_at", params.dayStart.toISOString())
    .limit(1)
    .maybeSingle();
  const r = unwrapMaybe<Row>(res, "notifications.findTodayByThreadType");
  return r ? toDomain(r) : null;
}
