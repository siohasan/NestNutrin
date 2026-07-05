-- Product analytics event store for NestNutrin.
-- Run once in the Supabase SQL editor. Until this exists, POST /api/events
-- no-ops gracefully, so the app keeps working.

create table if not exists public.app_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  session_id  text,
  event       text not null,
  props       jsonb not null default '{}'::jsonb,
  client_ts   timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists app_events_user_time_idx on public.app_events (user_id, created_at desc);
create index if not exists app_events_event_time_idx on public.app_events (event, created_at desc);

-- Writes go through the service role (server), so RLS can stay locked down:
-- enable RLS and add NO policies -> only the service role can read/write.
alter table public.app_events enable row level security;

-- Handy views for retention analysis (query with the service role / SQL editor):
--   Daily Active Users:
--     select created_at::date d, count(distinct user_id)
--     from app_events group by 1 order by 1 desc;
--   Activation funnel (onboarding steps taken):
--     select props->>'step' step, count(distinct user_id)
--     from app_events where event='onboarding_step' group by 1;
--   Feature usage:
--     select event, count(*) from app_events group by 1 order by 2 desc;
