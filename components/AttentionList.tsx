import Link from "next/link";
import type { AttentionItem } from "@/lib/stats";
import {
  categoryVariant,
  prettyCategory,
  relativeTime,
  statusVariant,
} from "@/lib/format";
import { AlertTriangle, Bell, Clock, MailQuestion } from "lucide-react";
import { Badge, ModuleIcon } from "./ui";

const sev = {
  red: { color: "red" as const, icon: AlertTriangle, border: "border-l-[oklch(0.637_0.237_25.331)]" },
  amber: { color: "amber" as const, icon: Clock, border: "border-l-[oklch(0.769_0.188_70.08)]" },
  blue: { color: "blue" as const, icon: MailQuestion, border: "border-l-[oklch(0.623_0.188_259.81)]" },
};

export function AttentionList({ items }: { items: AttentionItem[] }) {
  if (!items.length) {
    return (
      <div className="rounded-xl border border-[var(--border)] bg-white p-8 text-center shadow-sm">
        <div className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[oklch(0.696_0.17_162.48/0.15)]">
          <Bell className="h-4 w-4 text-[oklch(0.5_0.17_162.48)]" />
        </div>
        <div className="mt-3 text-sm font-medium text-[var(--foreground)]">You're all caught up</div>
        <div className="mt-1 text-xs text-[var(--muted-foreground)]">
          Nothing urgent in the shared mailbox or your personal reminders.
        </div>
      </div>
    );
  }
  return (
    <ul className="space-y-2">
      {items.map((item) => {
        const meta = sev[item.severity];
        const Icon = item.kind === "reminder" ? Bell : meta.icon;
        return (
          <li key={`${item.kind}-${item.id}`}>
            <Link
              href={`/threads/${item.threadId}`}
              className={`block rounded-xl border border-l-4 border-[var(--border)] bg-white p-3 shadow-sm transition-shadow hover:shadow-md ${meta.border}`}
            >
              <div className="flex items-start gap-3">
                <ModuleIcon icon={Icon} color={meta.color} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-[var(--foreground)]">
                      {item.title}
                    </span>
                    {item.supplier && (
                      <span className="text-xs text-[var(--muted-foreground)]">
                        · {item.supplier}
                      </span>
                    )}
                    {item.mine && <Badge variant="info">yours</Badge>}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--muted-foreground)]">{item.reason}</div>
                  {item.subtitle && (
                    <div className="mt-1 line-clamp-1 text-xs text-[var(--muted-foreground)]">
                      {item.subtitle}
                    </div>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {item.category && (
                      <Badge variant={categoryVariant(item.category)}>
                        {prettyCategory(item.category)}
                      </Badge>
                    )}
                    {item.status && (
                      <Badge variant={statusVariant(item.status)}>
                        {item.status.replace(/_/g, " ")}
                      </Badge>
                    )}
                  </div>
                </div>
                <span className="shrink-0 whitespace-nowrap text-xs text-[var(--muted-foreground)]">
                  {relativeTime(item.when)}
                </span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
