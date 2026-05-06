import { NextResponse } from "next/server";
import { z } from "zod";
import { activity, threads } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { THREAD_STATUSES } from "@/lib/types";
import { resolveThreadMailbox } from "@/lib/active-mailbox";

const schema = z.object({ status: z.enum(THREAD_STATUSES) });

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const actor = await requireUser();
  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const existing = await threads.findById(params.id);
  if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!(await resolveThreadMailbox(actor, existing)))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const thread = await threads.update(params.id, {
    status: parsed.data.status,
    ...(parsed.data.status === "FLAGGED" ? { flagged: true } : {}),
  });
  await activity.create({
    threadId: thread.id,
    userId: actor.id,
    action: "STATUS_CHANGED",
    meta: { status: parsed.data.status },
  });
  return NextResponse.json({ ok: true, thread });
}
