import { NextResponse } from "next/server";
import { notifications } from "@/lib/db";
import { requireUser } from "@/lib/session";

/**
 * List the most recent notifications for the logged-in user.
 * Used by the topbar bell dropdown and wherever else we need a compact feed.
 */
export async function GET(req: Request) {
  const user = await requireUser();
  const { searchParams } = new URL(req.url);
  const limit = Math.min(Math.max(Number(searchParams.get("limit")) || 20, 1), 100);
  const items = await notifications.listForUser(user.id, limit);
  return NextResponse.json(
    {
      items: items.map((n) => ({
        id: n.id,
        type: n.type,
        message: n.message,
        threadId: n.threadId,
        read: n.read,
        createdAt: n.createdAt.toISOString(),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
