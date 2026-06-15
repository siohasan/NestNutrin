-- Passkey (WebAuthn) storage — replaces the former @replit/database key-value
-- store so the API runs off-Replit (Vercel, local, any host). Backed by the
-- service-role client in artifacts/api-server/src/lib/passkeyStore.ts.
-- Run once in the Supabase SQL editor (already applied to the live project).

create table if not exists passkey_credentials (
  credential_id text primary key,
  user_id       uuid not null references auth.users(id) on delete cascade,
  email         text not null,
  public_key    text not null,
  counter       bigint not null default 0,
  transports    text[] not null default '{}',
  device_type   text not null default '',
  backed_up     boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists passkey_credentials_user_idx on passkey_credentials(user_id);

create table if not exists passkey_challenges (
  challenge_key text primary key,
  challenge     text not null,
  user_id       uuid,
  created_at    timestamptz not null default now()
);

-- Accessed only by the backend via the service-role key (which bypasses RLS).
-- Enabling RLS with no policies denies all anon/authenticated direct access.
alter table passkey_credentials enable row level security;
alter table passkey_challenges  enable row level security;
