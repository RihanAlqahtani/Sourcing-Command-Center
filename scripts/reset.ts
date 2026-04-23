import "dotenv/config";
import { supabase } from "../lib/supabase";

/**
 * Truncate every app table (in FK-dependency order), then run the seed.
 * Uses the Supabase service role key, which bypasses RLS. Safe for dev; do not
 * point at production.
 *
 * We rely on `delete().neq('id', '<sentinel-uuid>')` because PostgREST requires
 * a WHERE clause on DELETE. The sentinel nil-UUID will never match a real row.
 */
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

async function wipe(table: string) {
  const res = await supabase.from(table).delete().neq("id", NIL_UUID);
  if (res.error) throw new Error(`[reset] ${table}: ${res.error.message}`);
  console.log(`  ✓ cleared ${table}`);
}

async function main() {
  console.log("[reset] Wiping all tables (FK-dependency order)…");
  await wipe("notifications");
  await wipe("activity_logs");
  await wipe("classifications");
  await wipe("reminders");
  await wipe("messages");
  await wipe("threads");
  await wipe("mailboxes");
  await wipe("users");

  console.log("[reset] Re-seeding…");
  // Run the seed inline instead of spawning to share the same connection.
  const seed = await import("./seed");
  void seed;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
