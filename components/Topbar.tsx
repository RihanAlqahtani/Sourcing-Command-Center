"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Loader2, LogOut, RefreshCw } from "lucide-react";
import { Button } from "./ui";
import { NotificationBell } from "./NotificationBell";

/**
 * Primary topbar — replaces the former sidebar. Holds:
 *   • 3Lines wordmark + product name (clickable → /mailbox)
 *   • Sync mailbox action
 *   • Notification bell with dropdown
 *   • User menu with sign-out
 *
 * Sync calls /api/sync, displays a small inline report, fires a custom
 * `scc:synced` event so interested client components (e.g. the bell) can
 * re-query their data, and calls router.refresh() so server-rendered pages
 * re-render with the latest Supabase state.
 */

export function Topbar({ user }: { user: { name: string; email: string } }) {
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);
  const [report, setReport] = useState<string | null>(null);
  const [syncStartedAt, setSyncStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);

  // While a sync is running, re-fetch server data every 12 seconds so threads
  // appear in the list as soon as they're classified and committed to Supabase.
  // Without this the HTTP request blocks for the whole sync and the user sees
  // zero feedback until it finishes.
  useEffect(() => {
    if (!syncing) return;
    const refresh = setInterval(() => {
      window.dispatchEvent(new Event("scc:synced"));
      router.refresh();
    }, 12_000);
    return () => clearInterval(refresh);
  }, [syncing, router]);

  // Also tick a visible elapsed-time counter so users know it's still running.
  useEffect(() => {
    if (!syncing || !syncStartedAt) {
      setElapsed(0);
      return;
    }
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - syncStartedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [syncing, syncStartedAt]);

  async function sync() {
    setSyncing(true);
    setReport(null);
    setSyncStartedAt(Date.now());
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (data?.ok) {
        const s = data.sync ?? {};
        const parts: string[] = [];
        if (s.messagesIngested) parts.push(`+${s.messagesIngested} messages`);
        if (s.threadsCreated) parts.push(`+${s.threadsCreated} new threads`);
        if (s.repliesDetected) parts.push(`${s.repliesDetected} replies`);
        setReport(parts.length ? parts.join(" · ") : "Nothing new");
        window.dispatchEvent(new Event("scc:synced"));
        router.refresh();
      } else {
        setReport(data?.error ?? "Sync failed");
      }
    } catch (e) {
      setReport((e as Error).message);
    } finally {
      setSyncing(false);
      setSyncStartedAt(null);
      setTimeout(() => setReport(null), 5000);
    }
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[var(--border)] bg-white px-6">
      {/* Brand */}
      <Link href="/mailbox" className="flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--primary)] text-sm font-bold text-white">
          3
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold text-[var(--foreground)]">3Lines</div>
          <div className="text-[11px] text-[var(--muted-foreground)]">Sourcing Command Center</div>
        </div>
      </Link>

      {/* Right cluster */}
      <div className="flex items-center gap-2">
        {syncing && (
          <span className="hidden text-xs text-[var(--muted-foreground)] md:inline">
            refreshing live · {formatElapsed(elapsed)}
          </span>
        )}
        {!syncing && report && (
          <span className="hidden text-xs text-[var(--muted-foreground)] md:inline">{report}</span>
        )}
        <Button onClick={sync} disabled={syncing} variant="primary" size="sm">
          {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          {syncing ? `Syncing… ${formatElapsed(elapsed)}` : "Sync mailbox"}
        </Button>
        <NotificationBell />
        <UserMenu user={user} />
      </div>
    </header>
  );
}

function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function UserMenu({ user }: { user: { name: string; email: string } }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const initials =
    (user.name.split(/\s+/)[0]?.[0] ?? "?") + (user.name.split(/\s+/)[1]?.[0] ?? "");

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-md pl-1 pr-2 py-1 text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
      >
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--primary)] text-[11px] font-semibold text-white">
          {initials.toUpperCase()}
        </div>
        <ChevronDown className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-lg">
          <div className="border-b border-[var(--border)] px-4 py-3">
            <div className="truncate text-sm font-medium text-[var(--foreground)]">{user.name}</div>
            <div className="truncate text-xs text-[var(--muted-foreground)]">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
