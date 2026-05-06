import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { runSyncForUser } from "../lib/sync";
import { mailboxes } from "../lib/db";
import { runSweep } from "../lib/sweep";
import { getDashboardStats, getAttention, withReminderCounts } from "../lib/stats";
import { getClassifier } from "../lib/ai";
import { activity, notifications, reminders, threads, users } from "../lib/db";
import { supabase } from "../lib/supabase";
import type { RawMessage } from "../lib/types";

function assert(cond: any, msg: string) {
  if (!cond) {
    console.error(`  ✗ ${msg}`);
    process.exit(1);
  }
  console.log(`  ✓ ${msg}`);
}

async function probeEndpoint(): Promise<boolean> {
  try {
    const res = await supabase.from("users").select("id").limit(1);
    if (res.error) throw res.error;
    return true;
  } catch (e) {
    console.error(
      `\n⚠️  Supabase endpoint is not reachable: ${(e as Error).message}\n` +
        `   Ensure SUPABASE_URL is up and supabase/migrations/0001_init.sql has been applied,\n` +
        `   then re-run:  npm run db:reset && npm run smoke\n`,
    );
    return false;
  }
}

async function main() {
  console.log("\n=== Smoke test: Sourcing Command Center (Supabase) ===\n");

  if (!(await probeEndpoint())) process.exit(2);

  console.log("[1] Seeded users and shared mailbox");
  const lina = await users.findByEmail("lina@3lines.com.sa");
  const omar = await users.findByEmail("omar@3lines.com.sa");
  assert(lina && omar, "Lina and Omar exist (run `npm run db:reset` first if this fails)");
  const mailboxCount = await (async () => {
    const res = await supabase.from("mailboxes").select("id", { count: "exact", head: true });
    if (res.error) throw res.error;
    return res.count ?? 0;
  })();
  assert(mailboxCount >= 1, `at least one shared mailbox exists (${mailboxCount})`);

  console.log("\n[2] Initial sync");
  const report = await runSyncForUser(lina!);
  assert(report.messagesIngested > 0, `ingested ${report.messagesIngested} messages`);
  assert(report.threadsCreated > 0, `created ${report.threadsCreated} threads`);

  console.log("\n[3] Classification sanity");
  const rfq = await threads.findByExternalId(
    await (async () => {
      const res = await supabase.from("mailboxes").select("id").limit(1).single();
      return res.data!.id;
    })(),
    "t-001",
  );
  assert(rfq?.isRelevant === true, "RFQ thread is relevant");
  const mailboxId = rfq!.mailboxId;
  const newsletter = await threads.findByExternalId(mailboxId, "t-008");
  assert(newsletter?.isRelevant === false, "Newsletter is NOT relevant");
  const invoice = await threads.findByExternalId(mailboxId, "t-004");
  assert(invoice?.category === "INVOICE", `Invoice thread → INVOICE (got ${invoice?.category})`);
  const delivery = await threads.findByExternalId(mailboxId, "t-002");
  assert(delivery?.category === "DELIVERY", `Customs thread → DELIVERY (got ${delivery?.category})`);
  assert(delivery?.urgency === "HIGH", `Customs urgency HIGH (got ${delivery?.urgency})`);

  console.log("\n[4] Auto AWAITING_REPLY on outgoing-last thread");
  const followUp = await threads.findByExternalId(mailboxId, "t-006");
  assert(followUp?.isRelevant === true, "follow-up thread is relevant");
  assert(
    followUp?.status === "AWAITING_REPLY",
    `follow-up thread auto-marked AWAITING_REPLY (got ${followUp?.status})`,
  );

  console.log("\n[5] Shared mailbox: NEW_RELEVANT broadcast to every user");
  const relevantThreadCount = await threads.count({ isRelevant: true });
  const newRelevantNotifs = await notifications.count({ type: "NEW_RELEVANT" });
  const userCount = await users.count();
  assert(
    newRelevantNotifs === relevantThreadCount * userCount,
    `NEW_RELEVANT broadcast fired ${newRelevantNotifs} times (expected ${relevantThreadCount * userCount} = ${relevantThreadCount} × ${userCount})`,
  );

  console.log("\n[6] Flag + assign + status change");
  await threads.update(rfq!.id, { flagged: true, status: "FLAGGED", ownerId: lina!.id });
  await activity.create({ threadId: rfq!.id, userId: lina!.id, action: "THREAD_FLAGGED" });
  const flaggedThread = await threads.findById(rfq!.id);
  assert(flaggedThread?.flagged === true, "thread flagged");
  assert(flaggedThread?.ownerId === lina!.id, "thread assigned to Lina");

  console.log("\n[7] Personal reminder ownership — Omar creates a reminder on the shared thread");
  await reminders.create({
    threadId: rfq!.id,
    userId: omar!.id,
    remindAt: new Date(Date.now() + 60 * 60 * 1000),
    note: "Omar's personal follow-up",
  });
  const omarOnThread = await reminders.count({ userId: omar!.id, threadId: rfq!.id });
  const linaOnThread = await reminders.count({ userId: lina!.id, threadId: rfq!.id });
  assert(omarOnThread === 1, "Omar's reminder list includes the new reminder");
  assert(linaOnThread === 0, "Lina does NOT see Omar's reminder");

  console.log("\n[8] Sweep promotes due reminders + notifies only the creator");
  const linaPast = await reminders.create({
    threadId: rfq!.id,
    userId: lina!.id,
    remindAt: new Date(Date.now() - 60 * 1000),
    note: "Check valve quote follow-up",
  });
  const sweep = await runSweep();
  assert(sweep.remindersDue >= 1, `sweep found ${sweep.remindersDue} due reminder(s)`);
  const after = await reminders.findById(linaPast.id);
  assert(after?.status === "OVERDUE", "due reminder promoted to OVERDUE");
  const linaN = await notifications.count({
    type: "REMINDER_DUE",
    userId: lina!.id,
    reminderId: linaPast.id,
  });
  const omarN = await notifications.count({
    type: "REMINDER_DUE",
    userId: omar!.id,
    reminderId: linaPast.id,
  });
  assert(linaN === 1, "Lina got her REMINDER_DUE notification");
  assert(omarN === 0, "Omar did NOT get Lina's reminder notification");

  console.log("\n[9] Dashboard stats + attention feed");
  const omarMailboxIds = (await mailboxes.listActiveByUser(omar!.id)).map((m) => m.id);
  const linaMailboxIds = (await mailboxes.listActiveByUser(lina!.id)).map((m) => m.id);
  const omarStats = await getDashboardStats(omar!.id, omarMailboxIds);
  assert(omarStats.totalRelevant > 0, `Omar sees ${omarStats.totalRelevant} relevant emails`);
  assert(omarStats.myPendingReminders === 1, `Omar has ${omarStats.myPendingReminders} pending reminder`);
  const linaStats = await getDashboardStats(lina!.id, linaMailboxIds);
  assert(linaStats.myPendingReminders >= 1, `Lina has ≥1 pending reminder`);
  const attention = await getAttention(omar!.id, omarMailboxIds, 25);
  assert(attention.length > 0, `Attention feed has ${attention.length} items for Omar`);

  console.log("\n[10] Relative reminder (+5 days) tied to the correct thread");
  const before = Date.now();
  const fiveDay = await reminders.create({
    threadId: rfq!.id,
    userId: omar!.id,
    remindAt: new Date(before + 5 * 86_400_000),
    note: "Follow up (+5 days)",
  });
  assert(
    Math.abs(fiveDay.remindAt.getTime() - (before + 5 * 86_400_000)) < 5_000,
    `+5d reminder lands within 5s`,
  );
  assert(fiveDay.threadId === rfq!.id, "+5d reminder tied to the right thread");
  const counts = await withReminderCounts([{ id: rfq!.id }]);
  assert((counts[0] as any)._reminderCount >= 2, "reminder counter shows on the dashboard");

  console.log("\n[11] Follow-up draft generation — thread-aware, no auto-send language");
  const msgs = await (async () => {
    const res = await supabase.from("messages").select("*").eq("thread_id", rfq!.id).order("sent_at");
    if (res.error) throw res.error;
    return res.data ?? [];
  })();
  const raw: RawMessage[] = msgs.map((m: any) => ({
    externalThreadId: rfq!.externalThreadId,
    externalMessageId: m.external_message_id,
    subject: m.subject,
    sender: m.sender,
    senderName: m.sender_name ?? undefined,
    recipients: m.recipients,
    body: m.body,
    snippet: m.snippet,
    sentAt: m.sent_at,
  }));
  const draft = await getClassifier().draftFollowUp(raw, "sourcing@3lines.com.sa", rfq!.supplier);
  assert(draft.subject && draft.subject.length > 0, `draft subject: "${draft.subject}"`);
  assert(draft.body && draft.body.length > 40, `draft body non-trivial (${draft.body.length} chars)`);

  // Semantic intent check — we want to verify the draft communicates follow-up
  // intent without overfitting to any single phrase. A professional draft must
  // hit at least 2 of these 3 categories across subject + body:
  //   1. Continuation — explicit follow-up words OR acknowledgement of the prior
  //      message OR any marker of earlier communication.
  //   2. Ask — requests a response, update, confirmation, or next step.
  //   3. Signoff — professional closing in sourcing/procurement tone.
  const haystack = `${draft.subject}\n${draft.body}`.toLowerCase();
  const hit = (patterns: RegExp[]) => patterns.some((re) => re.test(haystack));

  const continuation = hit([
    /\bfollow[-\s]?up\b/, /\bfollowing[-\s]up\b/,
    /\bcheck\s+in\b/, /\bcircle\s+back\b/, /\btouch\s+base\b/, /\brevisit\b/, /\breach\s+out\b/,
    /\bwanted\s+to\b/, /\bwriting\s+to\b/, /\bin\s+reference\s+to\b/, /\bregarding\b/,
    /\bthank\s+you\s+for\b/, /\bwe\s+note\b/, /\bwe\s+received\b/, /\bnoted\s+your\b/,
    /\bprevious\s+(email|message|communication|note)\b/, /\bearlier\s+(email|message|note)\b/,
    /\bour\s+(thread|conversation|exchange|discussion)\b/,
    /\byour\s+(quotation|quote|message|email|proposal|response|reply)\b/,
  ]);

  const ask = hit([
    /\bplease\s+(confirm|share|advise|provide|respond|reply|let\s+us\s+know)\b/,
    /\bcould\s+you\b/, /\bwould\s+you\b/, /\bkindly\b/,
    /\blet\s+us\s+know\b/, /\bget\s+back\s+to\s+us\b/,
    /\bshare\s+(an?\s+)?update\b/, /\bupdate\s+on\b/,
    /\byour\s+earliest\b/, /\bat\s+your\s+convenience\b/,
    /\bnext\s+steps?\b/, /\bmove\s+forward\b/, /\bproceed\b/,
    /\brespond\s+by\b/, /\breview\s+and\s+respond\b/, /\bfeedback\b/,
    /\blooking\s+forward\b/, /\bawait(ing)?\b/,
  ]);

  const signoff = hit([
    /\b(thanks|thank\s+you|regards|best\s+regards|kind\s+regards|sincerely|best)\s*[,.\n]/,
    /sourcing\s+team/, /3lines/,
  ]);

  const score = Number(continuation) + Number(ask) + Number(signoff);
  assert(
    score >= 2,
    `draft shows follow-up intent (score ${score}/3 — continuation:${continuation} ask:${ask} signoff:${signoff})`,
  );

  // Negative checks — same spirit as before, a bit broader.
  assert(
    !/\bauto[-\s]?(send|sent|reply|replied|generated)\b/i.test(draft.body) &&
      !/\bthis\s+message\s+was\s+sent\s+automatically\b/i.test(draft.body),
    "draft does not claim it was auto-sent",
  );
  assert(
    !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(draft.body),
    "draft has no emoji (design-system rule)",
  );

  // Context check — the draft should reference something concrete from the thread.
  // The RFQ fixture is about industrial valves; accept any of several recognisable markers.
  const contextSignals = [/\bvalv/, /\brfq\b/, /\bindustrial\b/, /\bq2\b/, /\bquotation\b/, /\bmoq\b/];
  assert(
    contextSignals.some((re) => re.test(haystack)),
    "draft references concrete thread context (valves / RFQ / quotation / MOQ / Q2)",
  );

  console.log("\n[12] Reply detection — append external message to AWAITING_REPLY thread");
  const fixturesPath = path.join(process.cwd(), "supabase", "fixtures", "sample_emails.json");
  const original = JSON.parse(await fs.readFile(fixturesPath, "utf8")) as RawMessage[];
  const augmented: RawMessage[] = [
    ...original,
    {
      externalThreadId: "t-006",
      externalMessageId: "m-006-reply",
      subject: "Re: Follow-up: quote for office furniture order",
      sender: "amira@deltafurniture.com",
      senderName: "Amira Delta",
      recipients: ["sourcing@3lines.com.sa"],
      body: "Hi Lina, apologies for the delay. Please find our quotation for the 40 desks attached.",
      sentAt: new Date().toISOString(),
    },
  ];
  const backup = fixturesPath + ".bak";
  await fs.rename(fixturesPath, backup);
  await fs.writeFile(fixturesPath, JSON.stringify(augmented, null, 2));
  const replyBefore = await notifications.count({ type: "REPLY_RECEIVED" });
  try {
    const r2 = await runSyncForUser(lina!);
    assert(r2.repliesDetected >= 1, `reply detected (${r2.repliesDetected})`);
    const afterT = await threads.findByExternalId(mailboxId, "t-006");
    assert(afterT?.status === "REPLIED", `thread status REPLIED (got ${afterT?.status})`);
    const replyAfter = await notifications.count({ type: "REPLY_RECEIVED" });
    assert(
      replyAfter - replyBefore === userCount,
      `unowned REPLY_RECEIVED broadcast to all ${userCount} users`,
    );
  } finally {
    await fs.unlink(fixturesPath).catch(() => {});
    await fs.rename(backup, fixturesPath).catch(() => {});
  }

  console.log("\n✅ All smoke checks passed.\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
