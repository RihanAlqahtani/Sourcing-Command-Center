-- Sourcing Command Center — schema bootstrap
-- Apply via Supabase Dashboard → SQL Editor, or `npm run db:migrate` which uses
-- the Postgres REST API exposed through the service role key.
--
-- Design notes:
--   * snake_case columns (Supabase convention); repos map to camelCase in TS.
--   * Primary keys are uuid generated with gen_random_uuid().
--   * Enum-like columns (status, category, urgency, …) are plain text —
--     validation lives in the TypeScript layer so we can evolve the set
--     without migrations. Check constraints could be added later.
--   * JSON fields use jsonb.
--   * Every table has RLS enabled with a default deny-all-anon policy.
--     The service_role key bypasses RLS, so server-side queries (the only
--     queries this project makes today) are unaffected.
--   * `updated_at` on threads is kept fresh by a trigger.

create extension if not exists pgcrypto;

----------------------------------------------------------------
-- users
----------------------------------------------------------------
create table if not exists public.users (
  id              uuid primary key default gen_random_uuid(),
  email           text not null unique,
  name            text not null,
  hashed_password text not null,
  role            text not null default 'USER',
  created_at      timestamptz not null default now()
);
alter table public.users enable row level security;
create policy "users: deny all to anon"
  on public.users for all to anon using (false) with check (false);

----------------------------------------------------------------
-- mailboxes
----------------------------------------------------------------
create table if not exists public.mailboxes (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users(id) on delete cascade,
  address         text not null,
  provider        text not null default 'mock',
  active          boolean not null default true,
  last_synced_at  timestamptz,
  created_at      timestamptz not null default now(),
  unique (user_id, address)
);
alter table public.mailboxes enable row level security;
create policy "mailboxes: deny all to anon"
  on public.mailboxes for all to anon using (false) with check (false);

----------------------------------------------------------------
-- threads
----------------------------------------------------------------
create table if not exists public.threads (
  id                          uuid primary key default gen_random_uuid(),
  mailbox_id                  uuid not null references public.mailboxes(id) on delete cascade,
  external_thread_id          text not null,
  subject                     text not null,
  supplier                    text,
  participants                jsonb not null default '[]'::jsonb,
  status                      text not null default 'NEW',
  category                    text not null default 'UNCLASSIFIED',
  urgency                     text not null default 'LOW',
  flagged                     boolean not null default false,
  owner_id                    uuid references public.users(id) on delete set null,
  summary                     text,
  suggested_next_action       text,
  classification_confidence   double precision,
  is_relevant                 boolean not null default false,
  last_message_at             timestamptz not null,
  last_message_from_me        boolean not null default false,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  unique (mailbox_id, external_thread_id)
);
create index if not exists threads_status_idx on public.threads (status);
create index if not exists threads_category_idx on public.threads (category);
create index if not exists threads_owner_id_idx on public.threads (owner_id);

alter table public.threads enable row level security;
create policy "threads: deny all to anon"
  on public.threads for all to anon using (false) with check (false);

-- Auto-update `updated_at` on any row change
create or replace function public.touch_updated_at() returns trigger
  language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists threads_touch_updated_at on public.threads;
create trigger threads_touch_updated_at
  before update on public.threads
  for each row execute procedure public.touch_updated_at();

----------------------------------------------------------------
-- messages
----------------------------------------------------------------
create table if not exists public.messages (
  id                    uuid primary key default gen_random_uuid(),
  thread_id             uuid not null references public.threads(id) on delete cascade,
  external_message_id   text not null,
  sender                text not null,
  sender_name           text,
  sender_is_me          boolean not null default false,
  recipients            jsonb not null default '[]'::jsonb,
  subject               text not null,
  snippet               text not null,
  body                  text not null,
  sent_at               timestamptz not null,
  is_supplier_reply     boolean not null default false,
  created_at            timestamptz not null default now(),
  unique (thread_id, external_message_id)
);
create index if not exists messages_sent_at_idx on public.messages (sent_at);
alter table public.messages enable row level security;
create policy "messages: deny all to anon"
  on public.messages for all to anon using (false) with check (false);

----------------------------------------------------------------
-- reminders
----------------------------------------------------------------
create table if not exists public.reminders (
  id            uuid primary key default gen_random_uuid(),
  thread_id     uuid not null references public.threads(id) on delete cascade,
  user_id       uuid not null references public.users(id) on delete cascade,
  remind_at     timestamptz not null,
  note          text,
  status        text not null default 'PENDING',
  created_at    timestamptz not null default now(),
  completed_at  timestamptz
);
create index if not exists reminders_remind_at_idx on public.reminders (remind_at);
create index if not exists reminders_status_idx on public.reminders (status);
create index if not exists reminders_user_id_idx on public.reminders (user_id);
alter table public.reminders enable row level security;
create policy "reminders: deny all to anon"
  on public.reminders for all to anon using (false) with check (false);

----------------------------------------------------------------
-- notifications
----------------------------------------------------------------
create table if not exists public.notifications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.users(id) on delete cascade,
  thread_id     uuid references public.threads(id) on delete set null,
  reminder_id   uuid references public.reminders(id) on delete set null,
  type          text not null,
  message       text not null,
  read          boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists notifications_user_read_idx on public.notifications (user_id, read);
create index if not exists notifications_created_at_idx on public.notifications (created_at);
alter table public.notifications enable row level security;
create policy "notifications: deny all to anon"
  on public.notifications for all to anon using (false) with check (false);

----------------------------------------------------------------
-- activity_logs
----------------------------------------------------------------
create table if not exists public.activity_logs (
  id          uuid primary key default gen_random_uuid(),
  thread_id   uuid references public.threads(id) on delete set null,
  user_id     uuid references public.users(id) on delete set null,
  action      text not null,
  meta        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists activity_logs_thread_id_idx on public.activity_logs (thread_id);
create index if not exists activity_logs_created_at_idx on public.activity_logs (created_at);
alter table public.activity_logs enable row level security;
create policy "activity_logs: deny all to anon"
  on public.activity_logs for all to anon using (false) with check (false);

----------------------------------------------------------------
-- classifications
----------------------------------------------------------------
create table if not exists public.classifications (
  id            uuid primary key default gen_random_uuid(),
  thread_id     uuid not null references public.threads(id) on delete cascade,
  category      text not null,
  urgency       text not null,
  is_relevant   boolean not null,
  confidence    double precision not null,
  summary       text,
  supplier      text,
  next_action   text,
  provider      text not null,
  created_at    timestamptz not null default now()
);
create index if not exists classifications_thread_id_idx on public.classifications (thread_id);
alter table public.classifications enable row level security;
create policy "classifications: deny all to anon"
  on public.classifications for all to anon using (false) with check (false);
