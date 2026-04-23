import "dotenv/config";
import { mailboxes, users } from "../lib/db";

/**
 * Seed the shared procurement mailbox row.
 *
 * After migration 0003 the mailbox no longer has an owner — user accounts are
 * provisioned on first Microsoft sign-in (NextAuth's Azure AD provider calls
 * our signIn callback, which creates the public.users row). There are no
 * demo / seeded users: access is Microsoft-only.
 */
async function main() {
  console.log("[seed] Clearing any existing users + mailboxes…");
  await mailboxes.deleteAll();
  await users.deleteAll();

  console.log("[seed] Creating the shared procurement mailbox (no owner)…");
  const mailboxAddress = process.env.MAILBOX_OWNER_ADDRESS || "procurement@3lines.com.sa";
  await mailboxes.create({
    userId: null,
    address: mailboxAddress,
    provider: process.env.MAILBOX_PROVIDER || "microsoft",
    active: true,
  });

  console.log("[seed] Done.");
  console.log(`  Mailbox: ${mailboxAddress} (provider=${process.env.MAILBOX_PROVIDER || "microsoft"})`);
  console.log(`  Users:   none — sign in with Microsoft to auto-provision your account.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
