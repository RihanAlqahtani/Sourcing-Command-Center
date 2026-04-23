import type { NextAuthOptions } from "next-auth";
import AzureADProvider from "next-auth/providers/azure-ad";
import { users } from "@/lib/db";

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
