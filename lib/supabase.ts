import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-side Supabase admin client.
 *
 * Uses the SERVICE_ROLE key, which bypasses Row Level Security. Every query
 * this project makes runs on the server (inside NextAuth callbacks, API
 * routes, sync/sweep engines, seed scripts) — there is no client-side
 * Supabase usage, and the browser never sees this key.
 *
 * Singleton: reused across Next.js hot reloads via globalThis so we don't
 * leak TCP connections in dev.
 */
declare global {
  // eslint-disable-next-line no-var
  var __sccSupabase: SupabaseClient | undefined;
}

function assertEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

export const supabase: SupabaseClient =
  globalThis.__sccSupabase ??
  createClient(assertEnv("SUPABASE_URL"), assertEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: "public" },
    global: { headers: { "x-application-name": "sourcing-command-center" } },
  });

if (process.env.NODE_ENV !== "production") {
  globalThis.__sccSupabase = supabase;
}

/** Unwrap `{ data, error }` into `data` or throw with a useful message. */
export function unwrap<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`[supabase] ${what}: ${res.error.message}`);
  if (res.data === null) throw new Error(`[supabase] ${what}: no data returned`);
  return res.data;
}

/** Same as unwrap but allows null (for findUnique-style queries). */
export function unwrapMaybe<T>(
  res: { data: T | null; error: { message: string } | null },
  what: string,
): T | null {
  if (res.error) {
    // PGRST116 = "No rows returned" from PostgREST when using .single()
    if ((res.error as any).code === "PGRST116") return null;
    throw new Error(`[supabase] ${what}: ${res.error.message}`);
  }
  return res.data;
}
