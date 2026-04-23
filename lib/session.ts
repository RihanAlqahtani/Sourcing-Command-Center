import { getServerSession } from "next-auth";
import { authOptions } from "./auth";
import { users } from "@/lib/db";
import { redirect } from "next/navigation";

export async function requireUser() {
  const session = await getServerSession(authOptions);
  const uid = (session?.user as any)?.id;
  if (!uid) redirect("/login");
  const user = await users.findById(uid);
  if (!user) redirect("/login");
  return user;
}

export async function getUser() {
  const session = await getServerSession(authOptions);
  const uid = (session?.user as any)?.id;
  if (!uid) return null;
  return users.findById(uid);
}
