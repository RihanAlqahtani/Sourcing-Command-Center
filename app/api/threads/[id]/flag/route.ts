import { NextResponse } from "next/server";
import { activity, threads } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { resolveThreadMailbox } from "@/lib/active-mailbox";

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const user = await requireUser();
  const thread = await threads.findById(params.id);
  if (!thread) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!(await resolveThreadMailbox(user, thread)))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const flagged = !thread.flagged;
  const updated = await threads.update(thread.id, {
    flagged,
    status: flagged ? "FLAGGED" : thread.status === "FLAGGED" ? "NEW" : thread.status,
  });
  await activity.create({
    threadId: thread.id,
    userId: user.id,
    action: flagged ? "THREAD_FLAGGED" : "THREAD_UNFLAGGED",
    meta: {},
  });
  return NextResponse.json({ ok: true, thread: updated });
}
