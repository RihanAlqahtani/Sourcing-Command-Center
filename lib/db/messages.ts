import { supabase, unwrap } from "@/lib/supabase";

export interface Message {
  id: string;
  threadId: string;
  externalMessageId: string;
  sender: string;
  senderName: string | null;
  senderIsMe: boolean;
  recipients: string[];
  subject: string;
  snippet: string;
  body: string;
  sentAt: Date;
  isSupplierReply: boolean;
  createdAt: Date;
}

type Row = {
  id: string;
  thread_id: string;
  external_message_id: string;
  sender: string;
  sender_name: string | null;
  sender_is_me: boolean;
  recipients: string[] | null;
  subject: string;
  snippet: string;
  body: string;
  sent_at: string;
  is_supplier_reply: boolean;
  created_at: string;
};

function toDomain(r: Row): Message {
  return {
    id: r.id,
    threadId: r.thread_id,
    externalMessageId: r.external_message_id,
    sender: r.sender,
    senderName: r.sender_name,
    senderIsMe: r.sender_is_me,
    recipients: r.recipients ?? [],
    subject: r.subject,
    snippet: r.snippet,
    body: r.body,
    sentAt: new Date(r.sent_at),
    isSupplierReply: r.is_supplier_reply,
    createdAt: new Date(r.created_at),
  };
}

export async function listByThread(threadId: string): Promise<Message[]> {
  const res = await supabase
    .from("messages")
    .select("*")
    .eq("thread_id", threadId)
    .order("sent_at", { ascending: true });
  return unwrap<Row[]>(res, "messages.listByThread").map(toDomain);
}

/**
 * Bulk-fetch only the identity columns for every message in a set of threads.
 * Used by sync's dedup step so we can compute newMsgs without pulling full bodies.
 * Returns a map: threadId -> Set of externalMessageIds.
 */
export async function externalIdsByThread(
  threadIds: string[],
): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (threadIds.length === 0) return out;
  const res = await supabase
    .from("messages")
    .select("thread_id, external_message_id")
    .in("thread_id", threadIds);
  const rows = unwrap<{ thread_id: string; external_message_id: string }[]>(
    res,
    "messages.externalIdsByThread",
  );
  for (const r of rows) {
    const set = out.get(r.thread_id) ?? new Set<string>();
    set.add(r.external_message_id);
    out.set(r.thread_id, set);
  }
  return out;
}

export async function create(input: {
  threadId: string;
  externalMessageId: string;
  sender: string;
  senderName?: string;
  senderIsMe: boolean;
  recipients: string[];
  subject: string;
  snippet: string;
  body: string;
  sentAt: Date;
  isSupplierReply: boolean;
}): Promise<Message> {
  const res = await supabase
    .from("messages")
    .insert({
      thread_id: input.threadId,
      external_message_id: input.externalMessageId,
      sender: input.sender,
      sender_name: input.senderName ?? null,
      sender_is_me: input.senderIsMe,
      recipients: input.recipients,
      subject: input.subject,
      snippet: input.snippet,
      body: input.body,
      sent_at: input.sentAt.toISOString(),
      is_supplier_reply: input.isSupplierReply,
    })
    .select()
    .single();
  return toDomain(unwrap<Row>(res, "messages.create"));
}
