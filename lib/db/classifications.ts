import { supabase, unwrap } from "@/lib/supabase";

export interface ClassificationRow {
  id: string;
  threadId: string;
  category: string;
  urgency: string;
  isRelevant: boolean;
  confidence: number;
  summary: string | null;
  supplier: string | null;
  nextAction: string | null;
  provider: string;
  createdAt: Date;
}

type Row = {
  id: string;
  thread_id: string;
  category: string;
  urgency: string;
  is_relevant: boolean;
  confidence: number;
  summary: string | null;
  supplier: string | null;
  next_action: string | null;
  provider: string;
  created_at: string;
};

function toDomain(r: Row): ClassificationRow {
  return {
    id: r.id,
    threadId: r.thread_id,
    category: r.category,
    urgency: r.urgency,
    isRelevant: r.is_relevant,
    confidence: r.confidence,
    summary: r.summary,
    supplier: r.supplier,
    nextAction: r.next_action,
    provider: r.provider,
    createdAt: new Date(r.created_at),
  };
}

export async function create(input: {
  threadId: string;
  category: string;
  urgency: string;
  isRelevant: boolean;
  confidence: number;
  summary?: string;
  supplier?: string;
  nextAction?: string;
  provider: string;
}): Promise<void> {
  const res = await supabase.from("classifications").insert({
    thread_id: input.threadId,
    category: input.category,
    urgency: input.urgency,
    is_relevant: input.isRelevant,
    confidence: input.confidence,
    summary: input.summary ?? null,
    supplier: input.supplier ?? null,
    next_action: input.nextAction ?? null,
    provider: input.provider,
  });
  if (res.error) throw new Error(`[supabase] classifications.create: ${res.error.message}`);
}

export async function countByProvider(): Promise<Array<{ provider: string; count: number }>> {
  const res = await supabase.from("classifications").select("provider");
  const rows = unwrap<{ provider: string }[]>(res, "classifications.countByProvider");
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.provider, (m.get(r.provider) ?? 0) + 1);
  return Array.from(m.entries()).map(([provider, count]) => ({ provider, count }));
}
