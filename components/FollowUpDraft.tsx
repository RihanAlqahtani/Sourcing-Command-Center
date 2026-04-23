"use client";
import { useState } from "react";
import { Button, Card, Input, ModuleIcon, Textarea } from "./ui";
import { Check, Copy, Loader2, RotateCcw, Sparkles, Wand2 } from "lucide-react";

type CopyKind = "subject" | "body" | "all";

export function FollowUpDraft({ threadId, supplier }: { threadId: string; supplier: string | null }) {
  const [busy, setBusy] = useState<"generate" | "refine" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [subject, setSubject] = useState<string>("");
  const [body, setBody] = useState<string>("");
  const [provider, setProvider] = useState<string>("");
  const [instructions, setInstructions] = useState<string>("");
  const [copied, setCopied] = useState<CopyKind | null>(null);

  async function post(payload: object | undefined, mode: "generate" | "refine") {
    setBusy(mode);
    setError(null);
    try {
      const res = await fetch(`/api/threads/${threadId}/follow-up-draft`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload ? JSON.stringify(payload) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Could not ${mode} draft`);
      } else {
        setSubject(data.draft.subject);
        setBody(data.draft.body);
        setProvider(data.draft.provider);
        if (mode === "refine") setInstructions("");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function generateFresh() {
    // Fresh draft ignores any prior edits or instructions.
    await post(undefined, "generate");
  }

  async function refine() {
    if (!instructions.trim()) return;
    await post(
      {
        revision: {
          currentSubject: subject,
          currentBody: body,
          instructions: instructions.trim(),
        },
      },
      "refine",
    );
  }

  function startOver() {
    setSubject("");
    setBody("");
    setProvider("");
    setInstructions("");
    setError(null);
  }

  async function copy(kind: CopyKind, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* ignore */
    }
  }

  const canRefine = !busy && instructions.trim().length > 0 && subject.length > 0;
  const suggestions = [
    "Make it shorter",
    "More formal",
    "Mention delivery timeline",
    "Ask for quotation confirmation",
    "Request lead time",
  ];

  return (
    <Card className="p-4">
      <div className="flex items-center gap-2">
        <ModuleIcon icon={Sparkles} color="primary" size="sm" />
        <div className="flex-1">
          <div className="text-sm font-semibold text-[var(--foreground)]">Draft a follow-up</div>
          <div className="text-[11px] text-[var(--muted-foreground)]">
            Iterative writing assistant — edit freely, then refine with instructions.{" "}
            <strong className="text-[var(--foreground)]">Nothing is sent.</strong>
          </div>
        </div>
      </div>

      {!subject && !body ? (
        <div className="mt-4">
          <Button onClick={generateFresh} disabled={!!busy} variant="primary" className="w-full">
            {busy === "generate" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {busy === "generate"
              ? "Drafting…"
              : supplier
                ? `Generate follow-up for ${supplier}`
                : "Generate follow-up draft"}
          </Button>
          {error && <p className="mt-2 text-xs text-[oklch(0.55_0.237_25.331)]">{error}</p>}
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <label className="block">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Subject</span>
              <button
                type="button"
                onClick={() => copy("subject", subject)}
                className="flex items-center gap-1 text-[11px] text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
              >
                {copied === "subject" ? (
                  <>
                    <Check className="h-3 w-3" /> copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> copy
                  </>
                )}
              </button>
            </div>
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
          </label>

          <label className="block">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Body</span>
              <button
                type="button"
                onClick={() => copy("body", body)}
                className="flex items-center gap-1 text-[11px] text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
              >
                {copied === "body" ? (
                  <>
                    <Check className="h-3 w-3" /> copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> copy
                  </>
                )}
              </button>
            </div>
            <Textarea rows={10} value={body} onChange={(e) => setBody(e.target.value)} />
          </label>

          {/* Revision notes — iterative refinement */}
          <div className="rounded-lg border border-dashed border-[var(--border)] bg-[oklch(0.623_0.188_259.81/0.04)] p-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]">
              <Wand2 className="h-3 w-3 text-[var(--primary)]" />
              Revision notes
            </div>
            <Textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="What should change? e.g. Make it shorter · Ask for quotation confirmation · Mention delivery timeline · More formal"
              className="bg-white"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() =>
                    setInstructions((cur) => (cur.trim() ? `${cur.trim()}; ${s.toLowerCase()}` : s))
                  }
                  className="rounded-full border border-[var(--border)] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[var(--muted-foreground)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--muted-foreground)]">
                Your edits to subject &amp; body are preserved. Instructions are applied on top.
              </span>
              <Button variant="primary" size="sm" onClick={refine} disabled={!canRefine}>
                {busy === "refine" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                {busy === "refine" ? "Refining…" : "Refine draft"}
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[11px] text-[var(--muted-foreground)]">
              Generated by <span className="font-mono">{provider}</span>. Always verify before sending.
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => copy("all", `${subject}\n\n${body}`)}
              >
                {copied === "all" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied === "all" ? "Copied" : "Copy all"}
              </Button>
              <Button variant="outline" size="sm" onClick={startOver} disabled={!!busy}>
                <RotateCcw className="h-3.5 w-3.5" />
                Start over
              </Button>
            </div>
          </div>
          {error && <p className="text-xs text-[oklch(0.55_0.237_25.331)]">{error}</p>}
        </div>
      )}
    </Card>
  );
}
