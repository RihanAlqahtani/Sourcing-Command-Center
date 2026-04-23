import "dotenv/config";
import { createMicrosoftAdapter } from "../lib/mailbox/microsoft";

/**
 * One-shot Microsoft Graph probe.
 *
 * Usage:
 *   npm run mailbox:test
 *
 * What it does:
 *   1. Reads AZURE_* + MICROSOFT_* env vars
 *   2. Acquires an app-only access token
 *   3. Fetches up to 3 messages from MICROSOFT_MAILBOX_ADDRESS
 *   4. Prints a structured summary + any error in human-readable form
 *
 * Use this to validate Azure credentials and Graph access before running
 * a full `npm run smoke` or clicking Sync in the UI.
 */
async function main() {
  console.log("\n=== Microsoft Graph mailbox probe ===\n");

  // Show which env vars are present (without leaking values)
  const envReport = [
    ["AZURE_TENANT_ID", process.env.AZURE_TENANT_ID],
    ["AZURE_CLIENT_ID", process.env.AZURE_CLIENT_ID],
    ["AZURE_CLIENT_SECRET", process.env.AZURE_CLIENT_SECRET],
    ["MICROSOFT_MAILBOX_ADDRESS", process.env.MICROSOFT_MAILBOX_ADDRESS],
    ["MAILBOX_OWNER_ADDRESS", process.env.MAILBOX_OWNER_ADDRESS],
    ["MICROSOFT_GRAPH_SCOPES", process.env.MICROSOFT_GRAPH_SCOPES],
    ["MICROSOFT_MAILBOX_FETCH_LIMIT", process.env.MICROSOFT_MAILBOX_FETCH_LIMIT],
    ["MAILBOX_PROVIDER", process.env.MAILBOX_PROVIDER],
  ] as const;
  console.log("Environment:");
  for (const [k, v] of envReport) {
    if (!v) {
      console.log(`  ${k.padEnd(32)}  (unset)`);
    } else if (k === "AZURE_CLIENT_SECRET") {
      console.log(`  ${k.padEnd(32)}  •••${v.slice(-4)}  (len=${v.length})`);
    } else {
      console.log(`  ${k.padEnd(32)}  ${v}`);
    }
  }
  console.log("");

  try {
    console.log("→ Building adapter…");
    const adapter = createMicrosoftAdapter();
    console.log(`  owner address: ${adapter.ownerAddress()}`);

    console.log("→ Fetching messages (Graph /users/{mailbox}/messages)…");
    const t0 = Date.now();
    const msgs = await adapter.fetchAllMessages();
    const ms = Date.now() - t0;
    console.log(`  ✓ got ${msgs.length} messages in ${ms}ms`);

    if (msgs.length > 0) {
      const sample = msgs.slice(0, 3);
      console.log("\nSample (first 3):");
      for (const m of sample) {
        console.log(`  ---`);
        console.log(`  from:      ${m.sender}${m.senderName ? ` (${m.senderName})` : ""}`);
        console.log(`  to:        ${m.recipients.slice(0, 3).join(", ")}`);
        console.log(`  subject:   ${m.subject}`);
        console.log(`  sent:      ${m.sentAt}`);
        console.log(`  threadId:  ${m.externalThreadId}`);
        console.log(`  snippet:   ${(m.snippet ?? "").slice(0, 120)}`);
      }
    }
    console.log("\n✅ Microsoft mailbox probe succeeded.\n");
  } catch (err) {
    console.error("\n✗ Microsoft mailbox probe failed:\n");
    console.error((err as Error).message);
    console.error("");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
