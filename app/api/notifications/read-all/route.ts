import { NextResponse } from "next/server";
import { notifications } from "@/lib/db";
import { requireUser } from "@/lib/session";

export async function POST() {
  const user = await requireUser();
  const count = await notifications.markAllReadForUser(user.id);
  return NextResponse.json({ ok: true, count });
}
