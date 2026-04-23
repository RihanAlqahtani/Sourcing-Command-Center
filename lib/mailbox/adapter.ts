import type { RawMessage } from "@/lib/types";

export interface MailboxAdapter {
  /** Return every message the mailbox currently holds. Called by sync; sync itself dedupes by externalMessageId. */
  fetchAllMessages(): Promise<RawMessage[]>;
  /** The address the mailbox owner uses; any message from this address is "me". */
  ownerAddress(): string;
}
