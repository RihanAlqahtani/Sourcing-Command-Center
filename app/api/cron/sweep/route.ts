import { NextResponse } from "next/server";
import { runSweep } from "@/lib/sweep";

export async function POST() {
  const report = await runSweep();
  return NextResponse.json({ ok: true, sweep: report });
}

export async function GET() {
  const report = await runSweep();
  return NextResponse.json({ ok: true, sweep: report });
}
