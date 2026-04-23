"use client";
import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Button, Card, CardContent, CardHeader } from "@/components/ui";
import { Loader2 } from "lucide-react";

function MicrosoftGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 21 21" className={className} aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}

function LoginForm() {
  const params = useSearchParams();
  const callbackUrl = params.get("callbackUrl") || "/mailbox";
  const errorParam = params.get("error");
  const [error, setError] = useState<string | null>(errorParam ? decodeAzureError(errorParam) : null);
  const [msLoading, setMsLoading] = useState(false);
  const [msEnabled, setMsEnabled] = useState(false);
  const [providersChecked, setProvidersChecked] = useState(false);

  useEffect(() => {
    fetch("/api/auth/providers")
      .then((r) => r.json())
      .then((p) => {
        setMsEnabled(!!p?.["azure-ad"]);
        setProvidersChecked(true);
      })
      .catch(() => setProvidersChecked(true));
  }, []);

  async function onMicrosoft() {
    setMsLoading(true);
    setError(null);
    await signIn("azure-ad", { callbackUrl });
    // On success control never returns here; on failure the page reloads with ?error
    setMsLoading(false);
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--primary)] text-sm font-bold text-white">
            3
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold text-[var(--foreground)]">3Lines</div>
            <div className="text-[11px] text-[var(--muted-foreground)]">Sourcing Command Center</div>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <h1 className="text-xl font-semibold text-[var(--foreground)]">Sign in</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Access the shared procurement mailbox with your 3Lines Microsoft account.
        </p>

        <div className="mt-6">
          {providersChecked && !msEnabled ? (
            <div className="rounded-md border border-[oklch(0.637_0.237_25.331/0.25)] bg-[oklch(0.637_0.237_25.331/0.08)] p-3 text-sm text-[oklch(0.55_0.237_25.331)]">
              Microsoft sign-in is not configured on this instance. Ask your admin to set
              <span className="mx-1 font-mono">AZURE_AD_CLIENT_ID</span>,
              <span className="mx-1 font-mono">AZURE_AD_CLIENT_SECRET</span>, and
              <span className="mx-1 font-mono">AZURE_AD_TENANT_ID</span>.
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="w-full justify-center"
              onClick={onMicrosoft}
              disabled={msLoading || !providersChecked}
            >
              {msLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <MicrosoftGlyph className="h-4 w-4" />
              )}
              {msLoading ? "Redirecting…" : "Sign in with Microsoft"}
            </Button>
          )}
          {error && <p className="mt-3 text-sm text-[oklch(0.55_0.237_25.331)]">{error}</p>}
        </div>

        <p className="mt-6 border-t border-[var(--border)] pt-4 text-[11px] text-[var(--muted-foreground)]">
          Only 3Lines Microsoft accounts can sign in. On your first visit a user profile is
          created automatically and linked to your Microsoft identity.
        </p>
      </CardContent>
    </Card>
  );
}

function decodeAzureError(err: string): string {
  const map: Record<string, string> = {
    OAuthSignin: "Could not initiate Microsoft sign-in.",
    OAuthCallback: "Microsoft returned an error during sign-in.",
    OAuthCreateAccount: "Could not create your account after Microsoft sign-in.",
    Callback: "Sign-in callback failed.",
    AccessDenied: "Access denied — your Microsoft account isn't allowed in this tenant.",
    Configuration: "Sign-in is mis-configured. Contact the admin.",
  };
  return map[err] || `Sign-in error: ${err}`;
}

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--muted)] p-6">
      <Suspense fallback={<Card className="p-8 text-sm text-[var(--muted-foreground)]">Loading…</Card>}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
