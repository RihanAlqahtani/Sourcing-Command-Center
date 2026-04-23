import type { MailboxAdapter } from "./adapter";
import type { RawMessage } from "@/lib/types";

/**
 * Gmail adapter stub. To wire up:
 *   1. Add `googleapis` (or the Gmail REST fetch) to dependencies.
 *   2. Exchange GMAIL_REFRESH_TOKEN -> access token, then call
 *      GET /gmail/v1/users/me/threads?q=newer_than:30d  (or whichever window).
 *   3. Flatten threads -> messages and map to RawMessage.
 *
 * Kept separate from MockMailboxAdapter so the sync engine stays provider-agnostic.
 */
export class GmailMailboxAdapter implements MailboxAdapter {
  constructor(
    private owner: string,
    private creds: { clientId: string; clientSecret: string; refreshToken: string },
  ) {}

  ownerAddress(): string {
    return this.owner;
  }

  async fetchAllMessages(): Promise<RawMessage[]> {
    throw new Error(
      "GmailMailboxAdapter is not implemented. Set MAILBOX_PROVIDER=mock or implement this adapter.",
    );
  }
}
