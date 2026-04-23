import { NextResponse } from "next/server";
import { z } from "zod";
import { activity, notifications, threads, users } from "@/lib/db";
import { requireUser } from "@/lib/session";

const schema = z.object({ userId: z.string().nullable() });

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const actor = await requireUser();
  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const { userId } = parsed.data;
  if (userId) {
    const target = await users.findById(userId);
    if (!target) return NextResponse.json({ error: "user_not_found" }, { status: 404 });
  }

  const thread = await threads.update(params.id, { ownerId: userId });
  await activity.create({
    threadId: thread.id,
    userId: actor.id,
    action: userId ? "OWNER_ASSIGNED" : "OWNER_CLEARED",
    meta: { ownerId: userId },
  });
  if (userId && userId !== actor.id) {
    await notifications.create({
      userId,
      threadId: thread.id,
      type: "ASSIGNED",
      message: `${actor.name} assigned you to "${thread.subject}"`,
    });
  }
  return NextResponse.json({ ok: true, thread });
}
