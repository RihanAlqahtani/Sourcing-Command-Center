import "dotenv/config";
import { describeActiveSender, sendEmail } from "../lib/email";

/**
 * One-shot Mail.Send probe.
 *
 * Usage (send a test to yourself):
 *   TEST_EMAIL_TO=rihan.alqahtani@3lines.com.sa npm run mailbox:test-send
 *
 * What it does:
 *   1. Reports which transport is active (microsoft / smtp / none)
 *   2. Sends a tiny "Sourcing Command Center — test" email to TEST_EMAIL_TO
 *   3. Prints the result; on failure shows the humanized Graph or SMTP error
 *
 * Use this to validate the Mail.Send application permission + admin consent
 * before relying on reminder emails in production.
 */
async function main() {
  console.log("\n=== Mail-send probe ===\n");
  console.log("Active transport:", describeActiveSender());

  const to = process.env.TEST_EMAIL_TO || "";
  if (!to) {
    console.error(
      "\nTEST_EMAIL_TO is required. Example:\n" +
        "  TEST_EMAIL_TO=you@3lines.com.sa npm run mailbox:test-send\n",
    );
    process.exit(1);
  }

  const now = new Date().toLocaleString();
  const result = await sendEmail({
    to,
    subject: `Sourcing Command Center — mail transport test`,
    text:
      `This is a one-off delivery test from the Sourcing Command Center.\n` +
      `Sent at ${now}.\n\n` +
      `If you got this, transactional email (reminder confirmations + due alerts) is wired up correctly.`,
    html:
      `<p>This is a one-off delivery test from the <strong>Sourcing Command Center</strong>.</p>` +
      `<p>Sent at ${now}.</p>` +
      `<p style="color:#8e8e8e;font-size:12px">If you got this, transactional email (reminder confirmations + due alerts) is wired up correctly.</p>`,
  });

  console.log("\nResult:", result);
  if (!result.ok) {
    console.error("\n✗ Send failed or was skipped.");
    process.exit(1);
  }
  console.log("\n✅ Sent.\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
