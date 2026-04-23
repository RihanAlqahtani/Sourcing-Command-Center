/**
 * Repository layer for Supabase.
 * All database access flows through these modules. Each module:
 *   - owns the snake_case ↔ camelCase mapping for one table
 *   - exposes typed domain objects to the rest of the app
 *   - keeps complex PostgREST query strings in one place
 *
 * Import via:
 *   import { users, threads, reminders, ... } from "@/lib/db"
 */
export * as users from "./users";
export * as mailboxes from "./mailboxes";
export * as threads from "./threads";
export * as messages from "./messages";
export * as reminders from "./reminders";
export * as notifications from "./notifications";
export * as activity from "./activity-logs";
export * as classifications from "./classifications";

export type { User } from "./users";
export type { Mailbox } from "./mailboxes";
export type { Thread, ThreadWithOwner } from "./threads";
export type { Message } from "./messages";
export type { Reminder, ReminderWithThread } from "./reminders";
export type { Notification } from "./notifications";
export type { ActivityLog } from "./activity-logs";
export type { ClassificationRow } from "./classifications";
