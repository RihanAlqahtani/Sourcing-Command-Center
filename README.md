# Sourcing Command Center

Internal tool that turns sourcing / procurement email into a trackable workspace — classification, flagging, ownership, reminders, reply detection, in-app notifications, reminder emails, and AI-drafted follow-ups. The system is **mailbox-context-aware**: it operates on whichever Microsoft 365 mailbox the signed-in user owns. A personal mailbox (`alice@3lines.com.sa`) and a shared role mailbox (`procurement@3lines.com.sa`) use the same code path — whoever signs in gets their own mailbox auto-provisioned, and threads are scoped per mailbox so users never see each other's content.

**Not a procurement lifecycle system.** No RFQ-to-PO flow, no approval chains, no delivery sign-off, no invoice closure. Just focused email operations.

---

## What it does

- Reads the signed-in user's Microsoft 365 mailbox via Microsoft Graph (app-only `Mail.Read`, read-only) — works for personal and shared / role mailboxes alike
- Classifies each thread using a local OpenAI-compatible LLM: category, urgency, relevance, summary, supplier, next-step
- Filter chips on one mailbox-centred page: **All / Needs attention / Awaiting reply / Overdue / Replied / Flagged / Assigned to me / My reminders / New (24h)** plus category + relevance filters
- Thread detail: full message history, AI summary, actions (flag, assign, status change, re-classify), reminder scheduler (exact date OR "after N days"), iterative follow-up-draft generator, activity log
- Reminder emails: when a reminder becomes due, the creator gets an in-app notification **and** an email via Microsoft Graph sendMail — never auto-sent replies, only scheduled personal alerts
- Supplier-reply detection and overdue-follow-up sweep run after every sync
- Notifications: bell icon in the topbar with a dropdown of the recent events (new relevant, reply received, reminder due, overdue, assigned) — no separate page

---

## Stack

- **Next.js 14 (App Router) + TypeScript + Tailwind CSS**
- **Supabase** (Postgres + PostgREST) as the native database layer — no ORM, a thin typed repository in `lib/db/` wraps every query
- **NextAuth** with **Azure AD** provider — Microsoft sign-in only; user rows auto-provisioned on first sign-in and linked by `azure_oid`
- **Microsoft Graph** for mail read (`Mail.Read` application permission) and for reminder email delivery (`Mail.Send` application permission) — one shared app-only token client
- **Local OpenAI-compatible LLM** for classification + follow-up draft generation, with a rules-based classifier as an automatic safe fallback when the endpoint is unreachable

---

## Project structure

```
app/
  (app)/                         protected routes (NextAuth middleware)
    layout.tsx                   topbar + content area (no sidebar)
    mailbox/page.tsx             THE primary page — filter chips + tri-mode list
    threads/[id]/page.tsx        thread detail
  api/
    auth/[...nextauth]/          Azure AD sign-in
    sync/                        POST → runSync + runSweep
    cron/sweep/                  GET/POST → runSweep (for a scheduled cron)
    notifications/               GET list, POST [id]/read, POST read-all
    reminders/[id]/{complete,dismiss}/
    threads/[id]/{flag,assign,status,reclassify,reminders,follow-up-draft}/
  login/page.tsx                 "Sign in with Microsoft" only
  page.tsx                       → redirect to /mailbox

components/                      UI primitives + feature components
  ui.tsx                         Button / Card / Badge / Input / Textarea / ModuleIcon
  Topbar.tsx                     brand + Sync + NotificationBell + user menu
  NotificationBell.tsx           dropdown list with live refresh
  ThreadRow.tsx                  one thread in the mailbox list
  ThreadActions.tsx              flag, assign, status, reclassify
  ReminderForm.tsx               exact + relative modes
  FollowUpDraft.tsx              iterative generate → edit → refine with instructions
  AttentionList.tsx              prioritised "needs attention" feed

lib/
  supabase.ts                    server admin client (service role)
  microsoft-graph.ts             shared Graph token helper + error humanizer
  db/                            typed repositories (users, mailboxes, threads, messages,
                                 reminders, notifications, activity-logs, classifications)
  mailbox/
    adapter.ts                   MailboxAdapter interface
    microsoft.ts                 Graph /users/{addr}/messages → RawMessage[]
    mock.ts                      fixture adapter (for dev/tests)
    index.ts                     factory
  ai/
    classifier.ts                AiClassifier interface + FollowUpDraft type
    local.ts                     local LLM (OpenAI-compatible)
    rules.ts                     offline fallback
    index.ts                     factory
  auth.ts                        NextAuth Azure AD + signIn/jwt/session callbacks
  session.ts                     requireUser + getUser helpers
  email.ts                       Graph sendMail + SMTP fallback; reminder templates
  sync.ts                        runSync — Graph fetch, batched preload, parallel classify
  sweep.ts                       runSweep — due reminders + overdue thread alerts
  stats.ts                       dashboard stats + attention feed
  types.ts / format.ts           shared unions + UI helpers

supabase/
  migrations/
    0001_init.sql                core tables
    0002_azure_sign_in.sql       users.azure_oid + nullable hashed_password
    0003_mailbox_ownerless.sql   mailbox FK nullable (no seeded demo users)
  fixtures/sample_emails.json    used by MockMailboxAdapter only

scripts/
  apply-migrations.ts            POST each migration to Supabase /pg/query
  seed.ts                        create ownerless mailbox row (no demo users)
  reset.ts                       truncate + re-seed (dev)
  smoke.ts                       end-to-end test (uses mock mailbox)
  test-microsoft.ts              one-shot Graph read probe
  test-microsoft-sendmail.ts     one-shot Graph sendMail probe

middleware.ts                    protects /mailbox + /threads routes
```

---

## Running it locally

### Prerequisites
- Node 20+
- A Supabase instance (Postgres + PostgREST)
- An Azure tenant with two app registrations:
  1. **App-only app** for Graph mail read + send — grant `Mail.Read` and `Mail.Send` **Application** permissions + admin consent
  2. **Sign-in app** for Azure AD OIDC — grant `openid`, `profile`, `email`, `User.Read` **Delegated** + admin consent + a **Web** platform with redirect URI `http://localhost:3000/api/auth/callback/azure-ad`
- A local OpenAI-compatible LLM endpoint (optional — falls back to rules if unreachable)

### Setup
```bash
# 1. Install deps
npm install

# 2. Configure environment
cp .env.example .env
# Fill in: Supabase URL + keys; Azure app credentials; LLM endpoint + key;
#          NextAuth secret + URL; mailbox provider + owner address.
# See .env.example for every variable with inline setup instructions.

# 3. Apply the schema to Supabase (pasting each migration into the SQL editor also works)
npm run db:migrate

# 4. Seed the mailbox row (no demo users; sign in with your Microsoft account to provision yours)
npm run db:seed

# 5. Probe the mailbox credentials
npm run mailbox:test

# 6. Probe the send-mail credentials
TEST_EMAIL_TO=you@3lines.com.sa npm run mailbox:test-send

# 7. Start the dev server
npm run dev                          # http://localhost:3000

# 8. Click "Sign in with Microsoft" — first click provisions your user row, second click lands on /mailbox
```

### Scripts
| Script | What it does |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run build` | production build |
| `npm run start` | production server |
| `npm run lint` | ESLint |
| `npm run db:migrate` | apply every SQL migration in `supabase/migrations/` via `/pg/query` |
| `npm run db:seed` | idempotent mailbox-row seed |
| `npm run db:reset` | truncate + re-seed (dev only) |
| `npm run mailbox:test` | verify Graph `Mail.Read` credentials + fetch 3 messages |
| `npm run mailbox:test-send` | verify Graph `Mail.Send` credentials by sending one test email |
| `npm run smoke` | end-to-end test against the mock mailbox |

---

## How it works

### Sign-in (Microsoft-only)
1. User clicks **Sign in with Microsoft** → redirect to `login.microsoftonline.com`
2. Microsoft returns to `/api/auth/callback/azure-ad` with an ID token
3. NextAuth's `signIn` callback extracts `profile.oid` and `user.email`, then:
   - finds or creates a `public.users` row (by `azure_oid`, falling back to email)
   - links the Azure `oid` for fast future lookups
4. Subsequent sign-ins hit the `findByAzureOid` fast path — one SQL query

### Sync
1. `POST /api/sync` calls `runSync()` then `runSweep()`
2. `runSync()`:
   - Fetches up to `MICROSOFT_MAILBOX_FETCH_LIMIT` messages from Graph, paginating via `@odata.nextLink`
   - Bulk-loads all existing threads + existing message IDs for the mailbox **in two round-trips**
   - Processes threads with bounded concurrency (`SYNC_CONCURRENCY`, default 4), each thread:
     - Skips entirely if already exists with no new messages
     - Re-classifies via the LLM only if new messages landed
     - Writes new messages + any classification/notification/activity rows
3. `runSweep()` promotes due `PENDING` reminders to `OVERDUE` + fires in-app notification + Graph `sendMail` to the creator's personal address; also fires overdue-thread notifications for threads with no supplier reply for `OVERDUE_AFTER_HOURS`

### Live refresh
- The `/mailbox` page is `force-dynamic` so `router.refresh()` always re-fetches from Supabase
- While a sync is running, the Topbar auto-`router.refresh()` every 12 seconds; newly classified threads appear in-place without manual reload

### Reminders
Exact date or relative offset (`inMinutes` / `inHours` / `inDays` / `inWeeks`). Ownership is always the logged-in user — the mailbox is shared but the reminder is personal. On creation: optional confirmation email. On due: in-app notification + email to the creator.

### Follow-up drafts
Iterative: initial **Generate** → editable subject/body inputs → **Revision notes** textarea with chip suggestions ("Make it shorter", "More formal", "Mention delivery timeline", ...) → **Refine draft** sends the edited draft + your instructions to the LLM. Never auto-sent; no send button anywhere in the UI.

---

## Environment variables

See `.env.example` for the full list with setup notes. Categories:

- **Supabase**: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- **NextAuth**: `NEXTAUTH_SECRET`, `NEXTAUTH_URL`
- **Mailbox source**: `MAILBOX_PROVIDER` (microsoft / mock / gmail), `MAILBOX_OWNER_ADDRESS`, `MICROSOFT_MAILBOX_ADDRESS`, `MICROSOFT_MAILBOX_FETCH_LIMIT`
- **Azure app-only (Graph mail read/send)**: `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `MICROSOFT_GRAPH_SCOPES`
- **Azure AD sign-in**: `AZURE_AD_TENANT_ID`, `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET` (fall back to the Graph app's credentials if unset — same registration can serve both if it has both permission types + a Web redirect URI)
- **AI**: `AI_PROVIDER` (local/rules), `LLM_ENDPOINT`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_MAX_TOKENS`, `LLM_TEMPERATURE`, `LLM_TIMEOUT_MS`
- **Outbound email**: `MAIL_SEND_PROVIDER` (microsoft/smtp), `MAIL_SEND_FROM_ADDRESS`, plus SMTP fallback (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`)
- **Sweep**: `OVERDUE_AFTER_HOURS` (default 48)
- **Sync**: `SYNC_CONCURRENCY` (default 4)

---

## Design principles

- **Mailbox-first UI.** Three URL surfaces total: `/login`, `/mailbox`, `/threads/[id]`. Every filter / view that used to be its own route is now a chip on `/mailbox`.
- **No autonomous email sending.** Follow-up drafts are drafts only; the user reviews + sends from their own mail client. Reminder emails are scheduled personal alerts, not outbound replies.
- **Safe fallbacks.** If the LLM is unreachable, the rule-based classifier takes over and sync continues. If SMTP/Graph-send isn't configured, reminder emails are silently skipped but the in-app notification still fires.
- **Provider-agnostic core.** The sync engine, reminder/sweep logic, stats, and UI know nothing about Microsoft specifically — `MailboxAdapter` + `AiClassifier` are the seams.

---

## Status

Pre-production baseline. Azure / Graph / sign-in / email delivery / Supabase schema have all been wired and verified end-to-end against real 3Lines credentials. The local LLM endpoint is intermittently available; classification gracefully falls back to rules whenever it's down.
