"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Bell, Calendar, Clock, Loader2 } from "lucide-react";
import { Button, Card, Input, ModuleIcon } from "./ui";

type Mode = "relative" | "exact";

function defaultRemindString(offsetMs: number): string {
  const d = new Date(Date.now() + offsetMs);
  d.setSeconds(0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const PRESETS = [
  { label: "1h", body: { inHours: 1 }, days: 1 / 24 },
  { label: "4h", body: { inHours: 4 }, days: 4 / 24 },
  { label: "1 day", body: { inDays: 1 }, days: 1 },
  { label: "3 days", body: { inDays: 3 }, days: 3 },
  { label: "5 days", body: { inDays: 5 }, days: 5 },
  { label: "1 week", body: { inWeeks: 1 }, days: 7 },
  { label: "2 weeks", body: { inWeeks: 2 }, days: 14 },
];

export function ReminderForm({ threadId, supplier }: { threadId: string; supplier?: string | null }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("relative");
  const [selectedPreset, setSelectedPreset] = useState<(typeof PRESETS)[number]>(PRESETS[4]);
  const [customDays, setCustomDays] = useState<string>("");
  const [exactValue, setExactValue] = useState<string>(defaultRemindString(24 * 3600 * 1000));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewLabel = useMemo(() => {
    const now = new Date();
    let when: Date;
    if (mode === "exact") {
      when = exactValue ? new Date(exactValue) : now;
    } else if (customDays) {
      const days = Number(customDays);
      if (!isFinite(days) || days <= 0) return "Enter days";
      when = new Date(now.getTime() + days * 86_400_000);
    } else {
      when = new Date(now.getTime() + selectedPreset.days * 86_400_000);
    }
    return when.toLocaleString();
  }, [mode, selectedPreset, customDays, exactValue]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    let body: Record<string, any>;
    if (mode === "exact") {
      if (!exactValue) {
        setBusy(false);
        setError("Pick a date and time");
        return;
      }
      body = { remindAt: new Date(exactValue).toISOString() };
    } else if (customDays) {
      const days = Number(customDays);
      if (!isFinite(days) || days <= 0) {
        setBusy(false);
        setError("Enter a positive number of days");
        return;
      }
      body = { inDays: Math.round(days) };
    } else {
      body = { ...selectedPreset.body };
    }
    if (note.trim()) body.note = note.trim();

    try {
      const res = await fetch(`/api/threads/${threadId}/reminders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not schedule reminder");
      } else {
        setNote("");
        setCustomDays("");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-4">
      <div className="flex items-center gap-2">
        <ModuleIcon icon={Bell} color="amber" size="sm" />
        <div className="flex-1">
          <div className="text-sm font-semibold text-[var(--foreground)]">Schedule a reminder</div>
          <div className="text-[11px] text-[var(--muted-foreground)]">
            Personal — saved to your account, linked to{" "}
            <span className="text-[var(--foreground)]">{supplier || "this thread"}</span>.
          </div>
        </div>
      </div>

      <div className="mt-4 inline-flex rounded-md border border-[var(--border)] p-0.5">
        <button
          type="button"
          onClick={() => setMode("relative")}
          className={`flex h-7 items-center gap-1.5 rounded-sm px-3 text-xs font-medium transition-colors ${mode === "relative" ? "bg-[var(--primary)] text-white" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"}`}
        >
          <Clock className="h-3 w-3" /> After…
        </button>
        <button
          type="button"
          onClick={() => setMode("exact")}
          className={`flex h-7 items-center gap-1.5 rounded-sm px-3 text-xs font-medium transition-colors ${mode === "exact" ? "bg-[var(--primary)] text-white" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"}`}
        >
          <Calendar className="h-3 w-3" /> On specific date
        </button>
      </div>

      <form onSubmit={submit} className="mt-3 space-y-3">
        {mode === "relative" ? (
          <>
            <div>
              <div className="mb-1.5 text-xs font-medium text-[var(--muted-foreground)]">Pick a window</div>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setSelectedPreset(p);
                      setCustomDays("");
                    }}
                    className={`h-7 rounded-full px-3 text-xs font-medium transition-colors ${
                      !customDays && selectedPreset.label === p.label
                        ? "bg-[var(--primary)] text-white"
                        : "border border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">
                …or custom (days)
              </span>
              <Input
                type="number"
                min={1}
                inputMode="numeric"
                placeholder="e.g. 5"
                className="mt-1"
                value={customDays}
                onChange={(e) => setCustomDays(e.target.value)}
              />
            </label>
          </>
        ) : (
          <label className="block">
            <span className="text-xs font-medium text-[var(--muted-foreground)]">Date &amp; time</span>
            <Input
              type="datetime-local"
              className="mt-1"
              value={exactValue}
              onChange={(e) => setExactValue(e.target.value)}
              required
            />
          </label>
        )}

        <label className="block">
          <span className="text-xs font-medium text-[var(--muted-foreground)]">Note (optional)</span>
          <Input
            type="text"
            className="mt-1"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Follow up if supplier hasn't replied"
          />
        </label>

        <div className="flex items-center justify-between text-xs">
          <span className="text-[var(--muted-foreground)]">Will fire on</span>
          <span className="font-mono text-[var(--foreground)] tabular-nums">{previewLabel}</span>
        </div>

        {error && <p className="text-xs text-[oklch(0.55_0.237_25.331)]">{error}</p>}

        <Button type="submit" disabled={busy} className="w-full">
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {busy ? "Saving…" : "Add reminder"}
        </Button>
      </form>
    </Card>
  );
}
