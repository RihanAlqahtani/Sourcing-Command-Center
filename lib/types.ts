export const ROLES = ["USER", "LEAD", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export const THREAD_STATUSES = [
  "NEW",
  "FLAGGED",
  "AWAITING_REPLY",
  "REPLIED",
  "FOLLOW_UP_NEEDED",
  "WAITING_INTERNAL",
  "RESOLVED",
  "IGNORED",
] as const;
export type ThreadStatus = (typeof THREAD_STATUSES)[number];

export const CATEGORIES = [
  "SOURCING",
  "PROCUREMENT",
  "SUPPLIER_RESPONSE",
  "FOLLOW_UP_NEEDED",
  "WAITING_INTERNAL",
  "DELIVERY",
  "INVOICE",
  "NOT_RELEVANT",
  "UNCLASSIFIED",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const URGENCIES = ["LOW", "MED", "HIGH"] as const;
export type Urgency = (typeof URGENCIES)[number];

export const NOTIFICATION_TYPES = [
  "NEW_RELEVANT",
  "REPLY_RECEIVED",
  "REMINDER_DUE",
  "OVERDUE",
  "ASSIGNED",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const REMINDER_STATUSES = ["PENDING", "DONE", "DISMISSED", "OVERDUE"] as const;
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

export interface RawMessage {
  externalThreadId: string;
  externalMessageId: string;
  subject: string;
  sender: string;
  senderName?: string;
  recipients: string[];
  body: string;
  snippet?: string;
  sentAt: string; // ISO
}

export interface ClassificationResult {
  category: Category;
  urgency: Urgency;
  isRelevant: boolean;
  confidence: number; // 0..1
  summary?: string;
  supplier?: string;
  nextAction?: string;
  provider: "rules" | "local";
}
