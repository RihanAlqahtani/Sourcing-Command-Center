"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "./ui";
import { Check, Loader2, X } from "lucide-react";

export function ReminderActions({ reminderId }: { reminderId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function act(path: string) {
    setBusy(true);
    try {
      const res = await fetch(path, { method: "POST" });
      if (res.ok) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex shrink-0 gap-1">
      <Button
        variant="outline"
        size="icon"
        title="Complete"
        onClick={() => act(`/api/reminders/${reminderId}/complete`)}
        disabled={busy}
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
      </Button>
      <Button
        variant="outline"
        size="icon"
        title="Dismiss"
        onClick={() => act(`/api/reminders/${reminderId}/dismiss`)}
        disabled={busy}
      >
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
