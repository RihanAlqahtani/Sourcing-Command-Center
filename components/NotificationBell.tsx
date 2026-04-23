"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  Bell,
  Check,
  Loader2,
  MailCheck,
  MailPlus,
  UserCircle2,
  type LucideIcon,
} from "lucide-react";
import { Badge, ModuleIcon } from "./ui";
import { relativeTime } from "@/lib/format";

interface NotificationDto {
  id: string;
  type: string;
  message: string;
  threadId: string | null;
  read: boolean;
  createdAt: string;
}

const ICON: Record<string, { icon: LucideIcon; color: "blue" | "emerald" | "amber" | "red" | "purple" }> = {
  NEW_RELEVANT: { icon: MailPlus, color: "blue" },
  REPLY_RECEIVED: { icon: MailCheck, color: "emerald" },
  REMINDER_DUE: { icon: Bell, color: "amber" },
  OVERDUE: { icon: AlertTriangle, color: "red" },
  ASSIGNED: { icon: UserCircle2, color: "purple" },
};

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [marking, setMarking] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  const unread = items.filter((n) => !n.read).length;

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/notifications?limit=20", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { items: NotificationDto[] };
      setItems(data.items ?? []);
    } finally {
      setLoading(false);
    }
  }

  // Initial load + re-load when the dropdown opens
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (open) load();
  }, [open]);

  // Close on outside click
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  // Refresh when someone fires our custom sync-finished event
  useEffect(() => {
    const fn = () => load();
    window.addEventListener("scc:synced", fn);
    return () => window.removeEventListener("scc:synced", fn);
  }, []);

  async function markAll() {
    setMarking(true);
    try {
      await fetch("/api/notifications/read-all", { method: "POST" });
      setItems((xs) => xs.map((x) => ({ ...x, read: true })));
      router.refresh();
    } finally {
      setMarking(false);
    }
  }

  async function clickItem(n: NotificationDto) {
    if (!n.read) {
      // Fire-and-forget mark as read
      fetch(`/api/notifications/${n.id}/read`, { method: "POST" }).catch(() => {});
      setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
    }
    setOpen(false);
    if (n.threadId) router.push(`/threads/${n.threadId}`);
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        className="relative flex h-9 w-9 items-center justify-center rounded-md text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[10px] font-semibold text-white"
            aria-label={`${unread} unread`}
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-[380px] overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2.5">
            <div className="text-sm font-semibold text-[var(--foreground)]">Notifications</div>
            {items.length > 0 && (
              <button
                type="button"
                onClick={markAll}
                disabled={marking || unread === 0}
                className="flex items-center gap-1 text-xs text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)] disabled:opacity-50"
              >
                {marking ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            {loading && items.length === 0 ? (
              <div className="flex items-center justify-center p-6 text-xs text-[var(--muted-foreground)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              </div>
            ) : items.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--muted-foreground)]">
                No notifications yet. Sync the mailbox to see what comes in.
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {items.map((n) => {
                  const meta = ICON[n.type] ?? { icon: Bell, color: "blue" as const };
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => clickItem(n)}
                        className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--accent)] ${n.read ? "opacity-60" : ""}`}
                      >
                        <ModuleIcon icon={meta.icon} color={meta.color} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm text-[var(--foreground)] line-clamp-2">{n.message}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                            <span className="font-mono">{n.type}</span> · {relativeTime(n.createdAt)}
                          </div>
                        </div>
                        {!n.read && <Badge variant="info">new</Badge>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {items.length > 0 && (
            <div className="border-t border-[var(--border)] px-4 py-2 text-[11px] text-[var(--muted-foreground)]">
              Showing the {items.length} most recent.{" "}
              <Link
                href="/mailbox"
                onClick={() => setOpen(false)}
                className="text-[var(--primary)] hover:underline"
              >
                View mailbox →
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
