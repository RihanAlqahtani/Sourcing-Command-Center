import { formatDistanceToNow, format } from "date-fns";

export function relativeTime(d: Date | string) {
  const date = typeof d === "string" ? new Date(d) : d;
  return formatDistanceToNow(date, { addSuffix: true });
}

export function absoluteTime(d: Date | string) {
  const date = typeof d === "string" ? new Date(d) : d;
  return format(date, "MMM d, yyyy HH:mm");
}

export function initials(name: string | null | undefined) {
  if (!name) return "?";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? "")
    .join("");
}

// --- Badge variant mappers (align with components/ui.tsx Badge variants) ---
type BadgeVariant = "default" | "secondary" | "outline" | "success" | "warning" | "danger" | "info" | "destructive";

const CATEGORY_VARIANT: Record<string, BadgeVariant> = {
  SOURCING: "info",
  PROCUREMENT: "info",
  SUPPLIER_RESPONSE: "success",
  FOLLOW_UP_NEEDED: "warning",
  WAITING_INTERNAL: "secondary",
  DELIVERY: "info",
  INVOICE: "warning",
  NOT_RELEVANT: "outline",
  UNCLASSIFIED: "outline",
};
export function categoryVariant(c: string): BadgeVariant {
  return CATEGORY_VARIANT[c] ?? "outline";
}

const URGENCY_VARIANT: Record<string, BadgeVariant> = {
  HIGH: "danger",
  MED: "warning",
  LOW: "outline",
};
export function urgencyVariant(u: string): BadgeVariant {
  return URGENCY_VARIANT[u] ?? "outline";
}

const STATUS_VARIANT: Record<string, BadgeVariant> = {
  NEW: "info",
  FLAGGED: "warning",
  AWAITING_REPLY: "warning",
  REPLIED: "success",
  FOLLOW_UP_NEEDED: "warning",
  WAITING_INTERNAL: "info",
  RESOLVED: "secondary",
  IGNORED: "outline",
};
export function statusVariant(s: string): BadgeVariant {
  return STATUS_VARIANT[s] ?? "outline";
}

export function prettyCategory(c: string) {
  return c.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (ch) => ch.toUpperCase());
}

// Module-icon color hints per category (for the 10%-opacity tile pattern)
const CATEGORY_TILE: Record<string, "blue" | "emerald" | "purple" | "orange" | "red" | "teal" | "amber" | "primary"> = {
  SOURCING: "primary",
  PROCUREMENT: "purple",
  SUPPLIER_RESPONSE: "emerald",
  FOLLOW_UP_NEEDED: "amber",
  WAITING_INTERNAL: "blue",
  DELIVERY: "teal",
  INVOICE: "orange",
  NOT_RELEVANT: "blue",
  UNCLASSIFIED: "blue",
};
export function categoryTileColor(c: string) {
  return CATEGORY_TILE[c] ?? "blue";
}
