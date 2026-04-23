import fs from "node:fs/promises";
import path from "node:path";
import type { MailboxAdapter } from "./adapter";
import type { RawMessage } from "@/lib/types";

export class MockMailboxAdapter implements MailboxAdapter {
  constructor(private owner: string, private fixturePath?: string) {}

  ownerAddress(): string {
    return this.owner;
  }

  async fetchAllMessages(): Promise<RawMessage[]> {
    const file =
      this.fixturePath ?? path.join(process.cwd(), "supabase", "fixtures", "sample_emails.json");
    const raw = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(raw) as RawMessage[];
    return parsed.map((m) => ({ ...m, snippet: m.snippet ?? m.body.slice(0, 180) }));
  }
}
