-- Sourcing Command Center — Mailbox becomes owner-optional
--
-- Reason: seeded demo users are being removed. The shared procurement mailbox
-- is not tied to any one user; whoever signs in with Microsoft first (or after
-- wiping data) should not be considered its "owner". Making user_id nullable
-- lets us keep the mailbox row intact while we wipe users.
--
-- Also switches the FK to ON DELETE SET NULL so deleting a user (e.g. seed
-- wipe) does not cascade-delete the mailbox and all its threads/messages.

alter table public.mailboxes alter column user_id drop not null;

alter table public.mailboxes drop constraint mailboxes_user_id_fkey;

alter table public.mailboxes
  add constraint mailboxes_user_id_fkey
  foreign key (user_id) references public.users(id) on delete set null;

-- Same unique (user_id, address) constraint doesn't make sense when user_id
-- can be null. Drop it so we can have one shared mailbox record with no user.
alter table public.mailboxes drop constraint if exists mailboxes_user_id_address_key;
