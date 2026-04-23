import { NextResponse } from "next/server";
import { runSync } from "@/lib/sync";
import { runSweep } from "@/lib/sweep";
import { requireUser } from "@/lib/session";

export async function POST() {
  await requireUser();
  const sync = await runSync();
  const sweep = await runSweep();
  return NextResponse.json({ ok: true, sync, sweep });
}
