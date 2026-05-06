import { supabase, unwrap, unwrapMaybe } from "@/lib/supabase";

export interface Thread {
  id: string;
  mailboxId: string;
  externalThreadId: string;
  subject: string;
  supplier: string | null;
  participants: string[];
  status: string;
  category: string;
  urgency: string;
  flagged: boolean;
  ownerId: string | null;
  summary: string | null;
  suggestedNextAction: string | null;
  classificationConfidence: number | null;
  isRelevant: boolean;
  lastMessageAt: Date;
  lastMessageFromMe: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ThreadWithOwner extends Thread {
  owner: { id: string; name: string } | null;
}

type Row = {
  id: string;
  mailbox_id: string;
  external_thread_id: string;
  subject: string;
  supplier: string | null;
  participants: string[] | null;
  status: string;
  category: string;
  urgency: string;
  flagged: boolean;
  owner_id: string | null;
  summary: string | null;
  suggested_next_action: string | null;
  classification_confidence: number | null;
  is_relevant: boolean;
  last_message_at: string;
  last_message_from_me: boolean;
  created_at: string;
  updated_at: string;
};

type RowWithOwner = Row & { owner: { id: string; name: string } | null };

function toDomain(r: Row): Thread {
  return {
    id: r.id,
    mailboxId: r.mailbox_id,
    externalThreadId: r.external_thread_id,
    subject: r.subject,
    supplier: r.supplier,
    participants: r.participants ?? [],
    status: r.status,
    category: r.category,
    urgency: r.urgency,
    flagged: r.flagged,
    ownerId: r.owner_id,
    summary: r.summary,
    suggestedNextAction: r.suggested_next_action,
    classificationConfidence: r.classification_confidence,
    isRelevant: r.is_relevant,
    lastMessageAt: new Date(r.last_message_at),
    lastMessageFromMe: r.last_message_from_me,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

function toDomainWithOwner(r: RowWithOwner): ThreadWithOwner {
  return { ...toDomain(r), owner: r.owner };
}

const OWNER_EXPAND = "*, owner:users!owner_id(id, name)";

export async function findById(id: string): Promise<Thread | null> {
  const res = await supabase.from("threads").select("*").eq("id", id).maybeSingle();
  const r = unwrapMaybe<Row>(res, "threads.findById");
  return r ? toDomain(r) : null;
}

export async function findByExternalId(
  mailboxId: string,
  externalThreadId: string,
): Promise<Thread | null> {
  const res = await supabase
    .from("threads")
    .select("*")
    .eq("mailbox_id", mailboxId)
    .eq("external_thread_id", externalThreadId)
    .maybeSingle();
  const r = unwrapMaybe<Row>(res, "threads.findByExternalId");
  return r ? toDomain(r) : null;
}

/** Bulk fetch for sync — returns every thread for the mailbox in one round-trip. */
export async function listAllForMailbox(mailboxId: string): Promise<Thread[]> {
  const res = await supabase.from("threads").select("*").eq("mailbox_id", mailboxId);
  return unwrap<Row[]>(res, "threads.listAllForMailbox").map(toDomain);
}

/**
 * Upsert by (mailbox_id, external_thread_id). Create fills every required
 * column; update only touches fields passed in `update`.
 */
export async function upsertByExternalId(input: {
  mailboxId: string;
  externalThreadId: string;
  create: {
    subject: string;
    participants: string[];
    category: string;
    urgency: string;
    isRelevant: boolean;
    summary?: string;
    supplier?: string;
    suggestedNextAction?: string;
    classificationConfidence?: number;
    lastMessageAt: Date;
    lastMessageFromMe: boolean;
    status: string;
  };
  update: {
    participants?: string[];
    category?: string;
    urgency?: string;
    isRelevant?: boolean;
    summary?: string;
    supplier?: string;
    suggestedNextAction?: string;
    classificationConfidence?: number;
    lastMessageAt?: Date;
    lastMessageFromMe?: boolean;
    status?: string;
  };
}): Promise<Thread> {
  const existing = await findByExternalId(input.mailboxId, input.externalThreadId);
  if (existing) {
    const patch: Record<string, unknown> = {};
    const u = input.update;
    if (u.participants !== undefined) patch.participants = u.participants;
    if (u.category !== undefined) patch.category = u.category;
    if (u.urgency !== undefined) patch.urgency = u.urgency;
    if (u.isRelevant !== undefined) patch.is_relevant = u.isRelevant;
    if (u.summary !== undefined) patch.summary = u.summary;
    if (u.supplier !== undefined) patch.supplier = u.supplier;
    if (u.suggestedNextAction !== undefined) patch.suggested_next_action = u.suggestedNextAction;
    if (u.classificationConfidence !== undefined)
      patch.classification_confidence = u.classificationConfidence;
    if (u.lastMessageAt !== undefined) patch.last_message_at = u.lastMessageAt.toISOString();
    if (u.lastMessageFromMe !== undefined) patch.last_message_from_me = u.lastMessageFromMe;
    if (u.status !== undefined) patch.status = u.status;
    if (Object.keys(patch).length === 0) return existing;
    const res = await supabase
      .from("threads")
      .update(patch)
      .eq("id", existing.id)
      .select()
      .single();
    return toDomain(unwrap<Row>(res, "threads.upsert.update"));
  }
  const c = input.create;
  const res = await supabase
    .from("threads")
    .insert({
      mailbox_id: input.mailboxId,
      external_thread_id: input.externalThreadId,
      subject: c.subject,
      participants: c.participants,
      category: c.category,
      urgency: c.urgency,
      is_relevant: c.isRelevant,
      summary: c.summary ?? null,
      supplier: c.supplier ?? null,
      suggested_next_action: c.suggestedNextAction ?? null,
      classification_confidence: c.classificationConfidence ?? null,
      last_message_at: c.lastMessageAt.toISOString(),
      last_message_from_me: c.lastMessageFromMe,
      status: c.status,
    })
    .select()
    .single();
  return toDomain(unwrap<Row>(res, "threads.upsert.insert"));
}

export async function update(
  id: string,
  patch: Partial<{
    subject: string;
    supplier: string | null;
    status: string;
    category: string;
    urgency: string;
    isRelevant: boolean;
    summary: string | null;
    suggestedNextAction: string | null;
    classificationConfidence: number | null;
    flagged: boolean;
    ownerId: string | null;
  }>,
): Promise<Thread> {
  const dbPatch: Record<string, unknown> = {};
  if (patch.subject !== undefined) dbPatch.subject = patch.subject;
  if (patch.supplier !== undefined) dbPatch.supplier = patch.supplier;
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.category !== undefined) dbPatch.category = patch.category;
  if (patch.urgency !== undefined) dbPatch.urgency = patch.urgency;
  if (patch.isRelevant !== undefined) dbPatch.is_relevant = patch.isRelevant;
  if (patch.summary !== undefined) dbPatch.summary = patch.summary;
  if (patch.suggestedNextAction !== undefined) dbPatch.suggested_next_action = patch.suggestedNextAction;
  if (patch.classificationConfidence !== undefined)
    dbPatch.classification_confidence = patch.classificationConfidence;
  if (patch.flagged !== undefined) dbPatch.flagged = patch.flagged;
  if (patch.ownerId !== undefined) dbPatch.owner_id = patch.ownerId;

  const res = await supabase.from("threads").update(dbPatch).eq("id", id).select().single();
  return toDomain(unwrap<Row>(res, "threads.update"));
}

// ------- Query filters ----------------------------------------------------

export interface ThreadFilter {
  isRelevant?: boolean;
  flagged?: boolean;
  status?: string | string[];
  statusNotIn?: string[];
  category?: string;
  ownerId?: string | null;
  createdAfter?: Date;
  updatedAfter?: Date;
  lastMessageAtBefore?: Date;
  lastMessageFromMe?: boolean;
  /** Restrict results to threads in these mailboxes (active-mailbox scoping). */
  mailboxIds?: string[];
}

function applyFilter(query: any, f: ThreadFilter): any {
  let q = query;
  if (f.isRelevant !== undefined) q = q.eq("is_relevant", f.isRelevant);
  if (f.flagged !== undefined) q = q.eq("flagged", f.flagged);
  if (Array.isArray(f.status)) q = q.in("status", f.status);
  else if (f.status) q = q.eq("status", f.status);
  if (f.statusNotIn && f.statusNotIn.length > 0) {
    q = q.not("status", "in", `(${f.statusNotIn.join(",")})`);
  }
  if (f.category) q = q.eq("category", f.category);
  if (f.ownerId === null) q = q.is("owner_id", null);
  else if (f.ownerId !== undefined) q = q.eq("owner_id", f.ownerId);
  if (f.createdAfter) q = q.gte("created_at", f.createdAfter.toISOString());
  if (f.updatedAfter) q = q.gte("updated_at", f.updatedAfter.toISOString());
  if (f.lastMessageAtBefore) q = q.lte("last_message_at", f.lastMessageAtBefore.toISOString());
  if (f.lastMessageFromMe !== undefined) q = q.eq("last_message_from_me", f.lastMessageFromMe);
  if (f.mailboxIds) {
    if (f.mailboxIds.length === 0) {
      // Empty allow-list ⇒ guarantee zero results, never an unfiltered scan.
      q = q.eq("mailbox_id", "00000000-0000-0000-0000-000000000000");
    } else {
      q = q.in("mailbox_id", f.mailboxIds);
    }
  }
  return q;
}

export async function count(filter: ThreadFilter = {}): Promise<number> {
  let q = supabase.from("threads").select("*", { count: "exact", head: true });
  q = applyFilter(q, filter);
  const res = await q;
  if (res.error) throw new Error(`[supabase] threads.count: ${res.error.message}`);
  return res.count ?? 0;
}

export interface ListOptions {
  orderBy?: "lastMessageAt" | "createdAt";
  direction?: "asc" | "desc";
  limit?: number;
}

export async function list(
  filter: ThreadFilter = {},
  opts: ListOptions = {},
): Promise<ThreadWithOwner[]> {
  let q = supabase.from("threads").select(OWNER_EXPAND);
  q = applyFilter(q, filter);
  const col = opts.orderBy === "createdAt" ? "created_at" : "last_message_at";
  q = q.order(col, { ascending: opts.direction === "asc" });
  if (opts.limit) q = q.limit(opts.limit);
  const res = await q;
  return unwrap<RowWithOwner[]>(res, "threads.list").map(toDomainWithOwner);
}
