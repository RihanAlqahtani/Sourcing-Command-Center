/**
 * Shared Microsoft Graph helpers.
 *
 * Used by:
 *   - lib/mailbox/microsoft.ts  → Mail.Read (inbound sync)
 *   - lib/email.ts              → Mail.Send (reminder emails)
 *
 * Single shared in-memory token cache keyed by tenant+client+scope, so
 * calls across the app reuse the same access token until it expires.
 */

interface TokenParams {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  scopes?: string;
}

interface CachedToken {
  token: string;
  expiresAt: number; // epoch ms
}

const tokenCache = new Map<string, CachedToken>();

export async function getGraphAppToken(params: TokenParams): Promise<string> {
  const scopes = params.scopes || "https://graph.microsoft.com/.default";
  const key = `${params.tenantId}|${params.clientId}|${scopes}`;

  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now() + 30_000) return cached.token;

  const body = new URLSearchParams({
    client_id: params.clientId,
    client_secret: params.clientSecret,
    scope: scopes,
    grant_type: "client_credentials",
  });

  let res: Response;
  try {
    res = await fetch(
      `https://login.microsoftonline.com/${encodeURIComponent(params.tenantId)}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      },
    );
  } catch (err) {
    throw new Error(
      `Microsoft auth request failed before response: ${(err as Error).message}. ` +
        `Check network connectivity to https://login.microsoftonline.com.`,
    );
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Microsoft auth failed (HTTP ${res.status}): ${text.slice(0, 400)}. ` +
        `Check AZURE_TENANT_ID / AZURE_CLIENT_ID / AZURE_CLIENT_SECRET.`,
    );
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error("Microsoft auth returned no access_token.");
  }
  tokenCache.set(key, {
    token: data.access_token,
    expiresAt: Date.now() + Math.max(30_000, (data.expires_in ?? 3600) * 1000),
  });
  return data.access_token;
}

export function graphAppConfig():
  | { tenantId: string; clientId: string; clientSecret: string }
  | null {
  const tenantId = process.env.AZURE_TENANT_ID?.trim();
  const clientId = process.env.AZURE_CLIENT_ID?.trim();
  const clientSecret = process.env.AZURE_CLIENT_SECRET?.trim();
  if (!tenantId || !clientId || !clientSecret) return null;
  return { tenantId, clientId, clientSecret };
}

export function humanizeGraphError(
  status: number,
  body: string,
  context: { action: string; target?: string },
): Error {
  const snippet = body ? body.slice(0, 400) : "(empty body)";
  if (status === 401) {
    return new Error(
      `Microsoft Graph returned 401 Unauthorized while trying to ${context.action}. ` +
        `The access token was rejected. Verify AZURE_TENANT_ID/CLIENT_ID/CLIENT_SECRET. Response: ${snippet}`,
    );
  }
  if (status === 403) {
    return new Error(
      `Microsoft Graph returned 403 Forbidden while trying to ${context.action}.\n` +
        `  - Missing application permission? Add the required permission in Azure Portal → App registrations → API permissions and click "Grant admin consent".\n` +
        `  - If an Application Access Policy is in place, ensure ${context.target ?? "the mailbox"} is on the allow-list.\n` +
        `Response: ${snippet}`,
    );
  }
  if (status === 404) {
    return new Error(
      `Microsoft Graph returned 404 Not Found while trying to ${context.action} on ${context.target ?? "(target)"}. ` +
        `Verify the mailbox / user address exists in the tenant. Response: ${snippet}`,
    );
  }
  if (status === 429) {
    return new Error(
      `Microsoft Graph returned 429 Too Many Requests while trying to ${context.action} (throttled). ` +
        `Retry after a short wait. Response: ${snippet}`,
    );
  }
  return new Error(
    `Microsoft Graph ${context.action} failed (HTTP ${status}). Response: ${snippet}`,
  );
}
