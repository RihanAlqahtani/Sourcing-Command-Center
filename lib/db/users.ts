import { supabase, unwrap, unwrapMaybe } from "@/lib/supabase";

export interface User {
  id: string;
  email: string;
  name: string;
  hashedPassword: string | null;
  role: string;
  azureOid: string | null;
  createdAt: Date;
}

type Row = {
  id: string;
  email: string;
  name: string;
  hashed_password: string | null;
  role: string;
  azure_oid: string | null;
  created_at: string;
};

function toDomain(r: Row): User {
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    hashedPassword: r.hashed_password,
    role: r.role,
    azureOid: r.azure_oid,
    createdAt: new Date(r.created_at),
  };
}

export async function findById(id: string): Promise<User | null> {
  const res = await supabase.from("users").select("*").eq("id", id).maybeSingle();
  const row = unwrapMaybe<Row>(res, "users.findById");
  return row ? toDomain(row) : null;
}

export async function findByEmail(email: string): Promise<User | null> {
  const res = await supabase
    .from("users")
    .select("*")
    .eq("email", email.toLowerCase().trim())
    .maybeSingle();
  const row = unwrapMaybe<Row>(res, "users.findByEmail");
  return row ? toDomain(row) : null;
}

export async function findByAzureOid(azureOid: string): Promise<User | null> {
  const res = await supabase
    .from("users")
    .select("*")
    .eq("azure_oid", azureOid)
    .maybeSingle();
  const row = unwrapMaybe<Row>(res, "users.findByAzureOid");
  return row ? toDomain(row) : null;
}

export async function list(): Promise<User[]> {
  const res = await supabase.from("users").select("*").order("created_at", { ascending: true });
  return unwrap<Row[]>(res, "users.list").map(toDomain);
}

export async function listIds(): Promise<string[]> {
  const res = await supabase.from("users").select("id");
  return unwrap<{ id: string }[]>(res, "users.listIds").map((r) => r.id);
}

export async function count(): Promise<number> {
  const res = await supabase.from("users").select("*", { count: "exact", head: true });
  if (res.error) throw new Error(`[supabase] users.count: ${res.error.message}`);
  return res.count ?? 0;
}

export async function create(input: {
  email: string;
  name: string;
  hashedPassword?: string | null;
  role?: string;
  azureOid?: string | null;
}): Promise<User> {
  const res = await supabase
    .from("users")
    .insert({
      email: input.email,
      name: input.name,
      hashed_password: input.hashedPassword ?? null,
      role: input.role ?? "USER",
      azure_oid: input.azureOid ?? null,
    })
    .select()
    .single();
  return toDomain(unwrap<Row>(res, "users.create"));
}

/**
 * Link an Azure AD object id to an existing user row. Idempotent: calling
 * with the same oid a second time is a no-op.
 */
export async function linkAzureOid(userId: string, azureOid: string): Promise<void> {
  const res = await supabase.from("users").update({ azure_oid: azureOid }).eq("id", userId);
  if (res.error) throw new Error(`[supabase] users.linkAzureOid: ${res.error.message}`);
}

export async function deleteAll(): Promise<void> {
  const res = await supabase.from("users").delete().neq("id", "00000000-0000-0000-0000-000000000000");
  if (res.error) throw new Error(`[supabase] users.deleteAll: ${res.error.message}`);
}
