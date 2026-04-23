import type { MailboxAdapter } from "./adapter";
import { MockMailboxAdapter } from "./mock";
import { GmailMailboxAdapter } from "./gmail";
import { createMicrosoftAdapter } from "./microsoft";

export function getMailboxAdapter(): MailboxAdapter {
  const provider = (process.env.MAILBOX_PROVIDER || "mock").toLowerCase();
  const owner = process.env.MAILBOX_OWNER_ADDRESS || "sourcing@example.com";

  if (provider === "microsoft" || provider === "microsoft-graph" || provider === "ms") {
    return createMicrosoftAdapter();
  }
  if (provider === "gmail") {
    return new GmailMailboxAdapter(owner, {
      clientId: process.env.GMAIL_CLIENT_ID || "",
      clientSecret: process.env.GMAIL_CLIENT_SECRET || "",
      refreshToken: process.env.GMAIL_REFRESH_TOKEN || "",
    });
  }
  return new MockMailboxAdapter(owner);
}

export type { MailboxAdapter };
