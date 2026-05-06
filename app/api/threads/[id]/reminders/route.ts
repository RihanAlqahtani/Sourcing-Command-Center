import { NextResponse } from "next/server";
import { z } from "zod";
import { activity, reminders, threads } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { buildReminderConfirmationEmail, sendEmail } from "@/lib/email";
import { resolveThreadMailbox } from "@/lib/active-mailbox";

const exactSchema = z.object({
  remindAt: z.string().datetime(),
  note: z.string().max(500).optional(),
});
const relativeSchema = z
  .object({
    inMinutes: z.number().int().positive().max(60 * 24 * 365).optional(),
    inHours: z.number().int().positive().max(24 * 365).optional(),
    inDays: z.number().int().positive().max(365).optional(),
    inWeeks: z.number().int().positive().max(52).optional(),
    note: z.string().max(500).optional(),
  })
  .refine(
    (v) =>
      [v.inMinutes, v.inHours, v.inDays, v.inWeeks].filter((x) => x !== undefined).length === 1,
    { message: "Provide exactly one of inMinutes/inHours/inDays/inWeeks" },
  );

function resolveRelative(input: z.infer<typeof relativeSchema>): Date {
  const now = Date.now();
  if (input.inMinutes) return new Date(now + input.inMinutes * 60_000);
  if (input.inHours) return new Date(now + input.inHours * 3_600_000);
  if (input.inDays) return new Date(now + input.inDays * 86_400_000);
  if (input.inWeeks) return new Date(now + input.inWeeks * 7 * 86_400_000);
  throw new Error("unreachable");
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const user = await requireUser();
  const body = await req.json().catch(() => ({}));

  let remindAt: Date;
  let note: string | undefined;
  let mode: "exact" | "relative";

  const exact = exactSchema.safeParse(body);
  if (exact.success) {
    remindAt = new Date(exact.data.remindAt);
    note = exact.data.note;
    mode = "exact";
  } else {
    const relative = relativeSchema.safeParse(body);
    if (!relative.success) {
      return NextResponse.json(
        { error: "bad_request", issues: [...exact.error.issues, ...relative.error.issues] },
        { status: 400 },
      );
    }
    remindAt = resolveRelative(relative.data);
    note = relative.data.note;
    mode = "relative";
  }

  if (remindAt.getTime() <= Date.now()) {
    return NextResponse.json({ error: "remind_time_in_past" }, { status: 400 });
  }

  const thread = await threads.findById(params.id);
  if (!thread) return NextResponse.json({ error: "thread_not_found" }, { status: 404 });
  if (!(await resolveThreadMailbox(user, thread)))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const reminder = await reminders.create({
    threadId: thread.id,
    userId: user.id,
    remindAt,
    note,
  });
  await activity.create({
    threadId: thread.id,
    userId: user.id,
    action: "REMINDER_CREATED",
    meta: { remindAt: reminder.remindAt, note: reminder.note, mode },
  });

  // Fire-and-forget confirmation email to the creator's personal address.
  // Gracefully skips if SMTP isn't configured.
  const confirmation = buildReminderConfirmationEmail({
    recipientName: user.name,
    threadSubject: thread.subject,
    supplier: thread.supplier,
    remindAt,
    note: note ?? null,
    threadId: thread.id,
  });
  const emailResult = await sendEmail({ to: user.email, ...confirmation });

  return NextResponse.json({ ok: true, reminder, mode, emailed: emailResult.ok });
}
