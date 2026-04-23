-- Sourcing Command Center — Sign in with Microsoft support
--
-- Apply via Supabase SQL editor or `npm run db:migrate`. Safe to run against
-- a seeded DB: the two ALTERs are additive and non-destructive.
--
-- What this migration does:
--   1. Adds users.azure_oid (unique, nullable) — the Azure AD object id we
--      use to link Microsoft-authenticated sessions back to Supabase user
--      rows. Stable across email / name changes; single source of truth.
--   2. Relaxes users.hashed_password NOT NULL. Microsoft-only users have
--      no password; Credentials users still get a bcrypt hash as before.

alter table public.users add column if not exists azure_oid text;

do $$
begin
  if not exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and tablename = 'users'
      and indexname = 'users_azure_oid_unique'
  ) then
    execute 'create unique index users_azure_oid_unique on public.users (azure_oid) where azure_oid is not null';
  end if;
end $$;

alter table public.users alter column hashed_password drop not null;
