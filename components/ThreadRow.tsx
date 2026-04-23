import Link from "next/link";
import { Bell, Flag, Inbox, Mail, UserCircle2 } from "lucide-react";
import {
  categoryTileColor,
  categoryVariant,
  prettyCategory,
  relativeTime,
  statusVariant,
  urgencyVariant,
} from "@/lib/format";
import { Badge, ModuleIcon } from "./ui";

export type ThreadRowData = {
  id: string;
  subject: string;
  supplier: string | null;
  category: string;
  urgency: string;
  status: string;
  flagged: boolean;
  summary: string | null;
  suggestedNextAction: string | null;
  lastMessageAt: Date;
  owner?: { id: string; name: string } | null;
  _reminderCount?: number;
};

export function ThreadRow({ thread }: { thread: ThreadRowData }) {
  const hasReminder = (thread._reminderCount ?? 0) > 0;
  return (
    <Link
      href={`/threads/${thread.id}`}
      className="block rounded-xl border border-[var(--border)] bg-white p-4 shadow-sm transition-shadow hover:shadow-md"
    >
      <div className="flex items-start gap-3">
        <ModuleIcon
          icon={hasReminder ? Bell : thread.category === "SUPPLIER_RESPONSE" ? Mail : Inbox}
          color={categoryTileColor(thread.category)}
          size="sm"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {thread.flagged && <Flag className="h-3.5 w-3.5 shrink-0 text-[oklch(0.55_0.188_70.08)]" />}
            <span className="truncate text-sm font-semibold text-[var(--foreground)]">
              {thread.subject}
            </span>
            {thread.supplier && (
              <span className="text-xs text-[var(--muted-foreground)]">· {thread.supplier}</span>
            )}
          </div>
          {thread.summary && (
            <p className="mt-1 line-clamp-2 text-sm text-[var(--muted-foreground)]">
              {thread.summary}
            </p>
          )}
          {thread.suggestedNextAction && (
            <p className="mt-1.5 text-xs text-[oklch(0.45_0.113_243.962)]">
              → {thread.suggestedNextAction}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge variant={categoryVariant(thread.category)}>{prettyCategory(thread.category)}</Badge>
            <Badge variant={urgencyVariant(thread.urgency)}>{thread.urgency}</Badge>
            <Badge variant={statusVariant(thread.status)}>{thread.status.replace(/_/g, " ")}</Badge>
            {thread.owner && (
              <Badge variant="secondary">
                <UserCircle2 className="h-3 w-3" /> {thread.owner.name.split(" ")[0]}
              </Badge>
            )}
            {hasReminder && (
              <Badge variant="info">
                <Bell className="h-3 w-3" /> {thread._reminderCount} reminder
                {(thread._reminderCount ?? 0) > 1 ? "s" : ""}
              </Badge>
            )}
          </div>
        </div>
        <span className="shrink-0 whitespace-nowrap text-xs text-[var(--muted-foreground)]">
          {relativeTime(thread.lastMessageAt)}
        </span>
      </div>
    </Link>
  );
}
