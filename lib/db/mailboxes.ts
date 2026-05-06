import { supabase, unwrap, unwrapMaybe } from "@/lib/supabase";

export interface Mailbox {
  id: string;
  userId: string | null;
  address: string;
  provider: string;
  active: boolean;
  lastSyncedAt: Date | null;
  createdAt: Date;
}

export interface MailboxWithUser extends Mailbox {
  user: { id: string | null; name: string; email: string };
}

type Row = {
  id: string;
  user_id: string | null;
  address: string;
  provider: string;
  active: boolean;
  last_synced_at: string | null;
  created_at: string;
};

type RowWithUser = Row & { user: { id: string; name: string; email: string } | null };

function toDomain(r: Row): Mailbox {
  return {
    id: r.id,
    userId: r.user_id,
    address: r.address,
    provider: r.provider,
    active: r.active,
    lastSyncedAt: r.last_synced_at ? new Date(r.last_synced_at) : null,
    createdAt: new Date(r.created_at),
  };
}

export async function findFirst(): Promise<Mailbox | null> {
  const res = await supabase
    .from("mailboxes")
    .select("*")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  const row = unwrapMaybe<Row>(res, "mailboxes.findFirst");
  return row ? toDomain(row) : null;
}

export async function listActiveByAddress(address: string): Promise<Mailbox[]> {
  const res = await supabase
    .from("mailboxes")
    .select("*")
    .eq("address", address)
    .eq("active", true);
  return unwrap<Row[]>(res, "mailboxes.listActiveByAddress").map(toDomain);
}

export async function findByAddress(address: string): Promise<Mailbox | null> {
  const res = await supabase
    .from("mailboxes")
    .select("*")
    .eq("address", address.toLowerCase().trim())
    .maybeSingle();
  const row = unwrapMaybe<Row>(res, "mailboxes.findByAddress");
  return row ? toDomain(row) : null;
}

export async function listActiveByUser(userId: string): Promise<Mailbox[]> {
  const res = await supabase
    .from("mailboxes")
    .select("*")
    .eq("user_id", userId)
    .eq("active", true)
    .order("created_at", { ascending: true });
  return unwrap<Row[]>(res, "mailboxes.listActiveByUser").map(toDomain);
}

export async function linkUser(id: string, userId: string): Promise<void> {
  const res = await supabase.from("mailboxes").update({ user_id: userId }).eq("id", id);
  if (res.error) throw new Error(`[supabase] mailboxes.linkUser: ${res.error.message}`);
}

export async function listAllWithUsers(): Promise<MailboxWithUser[]> {
  const res = await supabase
    .from("mailboxes")
    .select("*, user:users!user_id(id, name, email)")
    .order("created_at", { ascending: true });
  const rows = unwrap<RowWithUser[]>(res, "mailboxes.listAllWithUsers");
  return rows.map((r) => ({
    ...toDomain(r),
    user: r.user ?? { id: r.user_id, name: "Unknown", email: "" },
  }));
}

export async function create(input: {
  userId: string | null;
  address: string;
  provider?: string;
  active?: boolean;
}): Promise<Mailbox> {
  const res = await supabase
    .from("mailboxes")
    .insert({
      user_id: input.userId,
      address: input.address,
      provider: input.provider ?? "mock",
      active: input.active ?? true,
    })
    .select()
    .single();
  return toDomain(unwrap<Row>(res, "mailboxes.create"));
}

export async function markSynced(id: string): Promise<void> {
  const res = await supabase
    .from("mailboxes")
    .update({ last_synced_at: new Date().toISOString() })
    .eq("id", id);
  if (res.error) throw new Error(`[supabase] mailboxes.markSynced: ${res.error.message}`);
}

export async function deleteAll(): Promise<void> {
  const res = await supabase.from("mailboxes").delete().neq("id", "00000000-0000-0000-0000-000000000000");
  if (res.error) throw new Error(`[supabase] mailboxes.deleteAll: ${res.error.message}`);
}
