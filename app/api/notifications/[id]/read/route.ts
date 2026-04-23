import { NextResponse } from "next/server";
import { notifications } from "@/lib/db";
import { requireUser } from "@/lib/session";

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const user = await requireUser();
  const existing = await notifications.findById(params.id);
  if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (existing.userId !== user.id) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const n = await notifications.markRead(existing.id);
  return NextResponse.json({ ok: true, notification: n });
}
