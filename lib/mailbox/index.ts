import type { MailboxAdapter } from "./adapter";
import { MockMailboxAdapter } from "./mock";
import { GmailMailboxAdapter } from "./gmail";
import { createMicrosoftAdapter } from "./microsoft";

/**
 * Build a mailbox adapter targeting a *specific* mailbox address.
 *
 * The Azure app credentials are shared across all mailboxes in the tenant
 * (Mail.Read Application), but the mailbox address is now per-call so the
 * same code path serves every signed-in user's inbox — personal or shared.
 */
export function getMailboxAdapterFor(address: string): MailboxAdapter {
  const provider = (process.env.MAILBOX_PROVIDER || "mock").toLowerCase();
  const target = address.trim();

  if (provider === "microsoft" || provider === "microsoft-graph" || provider === "ms") {
    return createMicrosoftAdapter(target);
  }
  if (provider === "gmail") {
    return new GmailMailboxAdapter(target, {
      clientId: process.env.GMAIL_CLIENT_ID || "",
      clientSecret: process.env.GMAIL_CLIENT_SECRET || "",
      refreshToken: process.env.GMAIL_REFRESH_TOKEN || "",
    });
  }
  return new MockMailboxAdapter(target);
}

export type { MailboxAdapter };
