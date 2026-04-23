import { supabase, unwrap } from "@/lib/supabase";

export interface ActivityLog {
  id: string;
  threadId: string | null;
  userId: string | null;
  action: string;
  meta: Record<string, unknown>;
  createdAt: Date;
}

export interface ActivityWithUser extends ActivityLog {
  user: { name: string } | null;
}

type Row = {
  id: string;
  thread_id: string | null;
  user_id: string | null;
  action: string;
  meta: Record<string, unknown> | null;
  created_at: string;
};

type RowWithUser = Row & { user: { name: string } | null };

function toDomain(r: Row): ActivityLog {
  return {
    id: r.id,
    threadId: r.thread_id,
    userId: r.user_id,
    action: r.action,
    meta: r.meta ?? {},
    createdAt: new Date(r.created_at),
  };
}

function toDomainWithUser(r: RowWithUser): ActivityWithUser {
  return { ...toDomain(r), user: r.user };
}

export async function create(input: {
  threadId?: string | null;
  userId?: string | null;
  action: string;
  meta?: Record<string, unknown>;
}): Promise<void> {
  const res = await supabase.from("activity_logs").insert({
    thread_id: input.threadId ?? null,
    user_id: input.userId ?? null,
    action: input.action,
    meta: input.meta ?? {},
  });
  if (res.error) throw new Error(`[supabase] activity.create: ${res.error.message}`);
}

export async function listForThread(threadId: string, limit = 15): Promise<ActivityWithUser[]> {
  const res = await supabase
    .from("activity_logs")
    .select("*, user:users!user_id(name)")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return unwrap<RowWithUser[]>(res, "activity.listForThread").map(toDomainWithUser);
}

export async function findByAction(action: string, limit = 3): Promise<ActivityLog[]> {
  const res = await supabase
    .from("activity_logs")
    .select("*")
    .eq("action", action)
    .order("created_at", { ascending: false })
    .limit(limit);
  return unwrap<Row[]>(res, "activity.findByAction").map(toDomain);
}
