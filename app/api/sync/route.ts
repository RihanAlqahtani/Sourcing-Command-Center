import { NextResponse } from "next/server";
import { runSyncForUser } from "@/lib/sync";
import { runSweep } from "@/lib/sweep";
import { requireUser } from "@/lib/session";

export async function POST() {
  const user = await requireUser();
  const sync = await runSyncForUser(user);
  const sweep = await runSweep();
  return NextResponse.json({ ok: true, sync, sweep });
}
