"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, ModuleIcon } from "./ui";
import { Flag, Loader2, Settings, Sparkles, UserCircle2 } from "lucide-react";
import { THREAD_STATUSES } from "@/lib/types";

export function ThreadActions({
  threadId,
  flagged,
  status,
  ownerId,
  users,
}: {
  threadId: string;
  flagged: boolean;
  status: string;
  ownerId: string | null;
  users: { id: string; name: string; email: string }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function call(path: string, body?: any) {
    setBusy(true);
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) alert((await res.json().catch(() => ({}))).error || "failed");
      else router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <ModuleIcon icon={Settings} color="primary" size="sm" />
        <div className="text-sm font-semibold text-[var(--foreground)]">Thread actions</div>
      </div>

      <div className="space-y-2">
        <Button
          variant="outline"
          className="w-full justify-start"
          disabled={busy}
          onClick={() => call(`/api/threads/${threadId}/flag`)}
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Flag
              className={`h-3.5 w-3.5 ${flagged ? "text-[oklch(0.55_0.188_70.08)]" : ""}`}
              fill={flagged ? "currentColor" : "none"}
            />
          )}
          {flagged ? "Unflag thread" : "Flag thread"}
        </Button>

        <Button
          variant="outline"
          className="w-full justify-start"
          disabled={busy}
          onClick={() => call(`/api/threads/${threadId}/reclassify`)}
        >
          <Sparkles className="h-3.5 w-3.5" /> Re-run AI classification
        </Button>
      </div>

      <label className="mt-4 block">
        <span className="text-xs font-medium text-[var(--muted-foreground)]">Status</span>
        <select
          value={status}
          onChange={(e) => call(`/api/threads/${threadId}/status`, { status: e.target.value })}
          disabled={busy}
          className="mt-1 h-9 w-full rounded-md border border-[var(--input)] bg-white px-2 text-sm shadow-xs"
        >
          {THREAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </label>

      <label className="mt-3 block">
        <span className="flex items-center gap-1 text-xs font-medium text-[var(--muted-foreground)]">
          <UserCircle2 className="h-3 w-3" /> Owner
        </span>
        <select
          value={ownerId ?? ""}
          onChange={(e) =>
            call(`/api/threads/${threadId}/assign`, { userId: e.target.value || null })
          }
          disabled={busy}
          className="mt-1 h-9 w-full rounded-md border border-[var(--input)] bg-white px-2 text-sm shadow-xs"
        >
          <option value="">Unassigned</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
    </Card>
  );
}
