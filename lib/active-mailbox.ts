import { mailboxes } from "@/lib/db";
import type { Mailbox, Thread, User } from "@/lib/db";

/**
 * Active-mailbox helpers — single source of truth for "what mailboxes does
 * the signed-in user currently see?".
 *
 * The mailbox(es) the system operates on follow the signed-in user's email.
 * Each user has 1+ rows in `mailboxes` linked by `user_id`. These helpers
 * prevent thread routes from leaking another user's mailbox content.
 */

export async function listActiveMailboxesFor(user: User): Promise<Mailbox[]> {
  return mailboxes.listActiveByUser(user.id);
}

export async function activeMailboxIdsFor(user: User): Promise<string[]> {
  const list = await listActiveMailboxesFor(user);
  return list.map((m) => m.id);
}

/**
 * Resolve the mailbox a thread belongs to, ensuring it is one of the user's
 * active mailboxes. Returns null if the user has no claim on this thread.
 */
export async function resolveThreadMailbox(
  user: User,
  thread: Thread,
): Promise<Mailbox | null> {
  const list = await listActiveMailboxesFor(user);
  return list.find((m) => m.id === thread.mailboxId) ?? null;
}
