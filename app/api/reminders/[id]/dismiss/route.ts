import { NextResponse } from "next/server";
import { activity, reminders } from "@/lib/db";
import { requireUser } from "@/lib/session";

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const user = await requireUser();
  const r = await reminders.update(params.id, { status: "DISMISSED" });
  await activity.create({ threadId: r.threadId, userId: user.id, action: "REMINDER_DISMISSED", meta: {} });
  return NextResponse.json({ ok: true, reminder: r });
}
