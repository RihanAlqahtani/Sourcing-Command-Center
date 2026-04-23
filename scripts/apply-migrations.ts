import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Apply every *.sql file under supabase/migrations/ (in alphabetical order)
 * against the configured Supabase instance using the service-role key.
 *
 * PostgREST itself doesn't expose raw SQL, but Supabase includes a `pg-meta`
 * service mounted at `/pg/` on most deployments that accepts `{ "query": ... }`.
 * If your instance doesn't expose that route, apply the SQL via the Supabase
 * SQL editor instead — this script just saves a click.
 */

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");

  const dir = path.join(process.cwd(), "supabase", "migrations");
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  if (files.length === 0) {
    console.log("[migrate] No migrations found.");
    return;
  }

  for (const f of files) {
    const sql = await fs.readFile(path.join(dir, f), "utf8");
    console.log(`[migrate] Applying ${f} (${sql.length} bytes)…`);
    const res = await fetch(`${url}/pg/query`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: sql }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(
        `[migrate] ${f} failed: HTTP ${res.status}\n${body.slice(0, 600)}\n\n` +
          `If your Supabase instance doesn't expose /pg/query, open the Supabase ` +
          `SQL editor and paste the contents of supabase/migrations/${f} instead.`,
      );
    }
    console.log(`[migrate] ✓ ${f}`);
  }
  console.log("[migrate] Done.");
}

main().catch((e) => {
  console.error(String(e));
  process.exit(1);
});
