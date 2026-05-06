import type { NextAuthOptions } from "next-auth";
import AzureADProvider from "next-auth/providers/azure-ad";
import { mailboxes, users } from "@/lib/db";

/**
 * Authentication for Sourcing Command Center.
 *
 * Microsoft Entra ID (Azure AD) is the only sign-in path. Seeded / demo
 * credentials accounts have been removed — every user signs in with their
 * 3Lines Microsoft account and a Supabase users row is provisioned on first
 * sign-in (linked by azure_oid; email-match bridges the first visit for any
 * pre-existing row).
 *
 * Env:
 *   AZURE_AD_CLIENT_ID / AZURE_AD_CLIENT_SECRET / AZURE_AD_TENANT_ID
 *   (fall back to AZURE_CLIENT_ID / AZURE_CLIENT_SECRET / AZURE_TENANT_ID
 *    if the sign-in app is shared with the Graph read app).
 */

const azureAdClientId = process.env.AZURE_AD_CLIENT_ID || process.env.AZURE_CLIENT_ID || "";
const azureAdClientSecret =
  process.env.AZURE_AD_CLIENT_SECRET || process.env.AZURE_CLIENT_SECRET || "";
const azureAdTenantId =
  process.env.AZURE_AD_TENANT_ID || process.env.AZURE_TENANT_ID || "";

const azureAdConfigured = !!azureAdClientId && !!azureAdClientSecret && !!azureAdTenantId;

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },

  providers: azureAdConfigured
    ? [
        AzureADProvider({
          clientId: azureAdClientId,
          clientSecret: azureAdClientSecret,
          tenantId: azureAdTenantId,
          authorization: { params: { scope: "openid profile email User.Read" } },
        }),
      ]
    : [],

  callbacks: {
    /**
     * On every Microsoft sign-in: look up or create the matching Supabase
     * users row, and make sure its azure_oid is linked for stable fast
     * future lookups.
     */
    async signIn({ user, account, profile }) {
      if (account?.provider !== "azure-ad") return false;

      const oid = (profile as any)?.oid || (profile as any)?.sub || undefined;
      const email = user.email?.toLowerCase().trim();
      const name = user.name || (profile as any)?.name || email || "";
      if (!email) return false;

      let dbUser = oid ? await users.findByAzureOid(oid) : null;
      if (!dbUser) dbUser = await users.findByEmail(email);

      if (!dbUser) {
        dbUser = await users.create({
          email,
          name,
          role: "USER",
          azureOid: oid ?? null,
        });
      } else if (oid && dbUser.azureOid !== oid) {
        await users.linkAzureOid(dbUser.id, oid);
        dbUser = { ...dbUser, azureOid: oid };
      }

      // Ensure a mailbox row exists for this user's sign-in address.
      // The mailbox the system reads from FOLLOWS the signed-in account, so
      // every Microsoft sign-in must have a row to scope threads / sync to.
      // If a legacy ownerless mailbox row already exists at the same address
      // (the pre-multi-mailbox shared procurement row), link it instead of
      // duplicating — that preserves all of its existing threads / messages.
      try {
        const existing = await mailboxes.findByAddress(email);
        if (!existing) {
          await mailboxes.create({
            userId: dbUser.id,
            address: email,
            provider: process.env.MAILBOX_PROVIDER || "microsoft",
            active: true,
          });
        } else if (existing.userId == null) {
          await mailboxes.linkUser(existing.id, dbUser.id);
        }
      } catch (e) {
        // Don't block sign-in on mailbox provisioning — the next manual
        // sync will surface the error in a user-visible way.
        console.warn(`[auth] mailbox provisioning for ${email} failed: ${(e as Error).message}`);
      }

      (user as any).id = dbUser.id;
      (user as any).role = dbUser.role;
      return true;
    },

    async jwt({ token, user }) {
      if (user) {
        token.uid = (user as any).id ?? token.uid;
        token.role = (user as any).role ?? token.role;
      }
      if (!token.uid && typeof token.email === "string") {
        const u = await users.findByEmail(token.email);
        if (u) {
          token.uid = u.id;
          token.role = u.role;
        }
      }
      return token;
    },

    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.uid;
        (session.user as any).role = token.role;
      }
      return session;
    },
  },

  secret: process.env.NEXTAUTH_SECRET,
};

export const azureAdEnabled = azureAdConfigured;
