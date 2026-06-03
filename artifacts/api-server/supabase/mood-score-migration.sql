-- NestNutrin — Mood Score columns
-- Adapted from the package's supabase/migration.sql to cover all three recipe
-- tables in this app: `recipes` (static catalogue), `imported_recipes`
-- (user-created/edited), and `community_recipes` (shared).
--
-- Idempotent: safe to re-run. Apply via the Management API runner
-- (pnpm --filter @workspace/scripts run migrate:supabase uses the same endpoint).

-- ── recipes (static catalogue) ───────────────────────────────────────────────
alter table recipes
  add column if not exists mood_score_100g      numeric(3,1),
  add column if not exists mood_score_serving   numeric(3,1),
  add column if not exists mood_score_100g_pct  smallint,
  add column if not exists mood_antidep         smallint,
  add column if not exists mood_serotonin       smallint,
  add column if not exists mood_dopamine        smallint,
  add column if not exists mood_matched_ratio   numeric(4,3),
  add column if not exists mood_computed_at      timestamptz;

create index if not exists idx_recipes_mood_100g
  on recipes (mood_score_100g desc nulls last);

create or replace view recipes_with_mood as
  select *
  from recipes
  where mood_score_100g is not null
    and coalesce(mood_matched_ratio, 0) >= 0.70;

-- ── imported_recipes (user-created / edited) ─────────────────────────────────
alter table imported_recipes
  add column if not exists mood_score_100g      numeric(3,1),
  add column if not exists mood_score_serving   numeric(3,1),
  add column if not exists mood_score_100g_pct  smallint,
  add column if not exists mood_antidep         smallint,
  add column if not exists mood_serotonin       smallint,
  add column if not exists mood_dopamine        smallint,
  add column if not exists mood_matched_ratio   numeric(4,3),
  add column if not exists mood_computed_at      timestamptz;

create index if not exists idx_imported_recipes_mood_100g
  on imported_recipes (mood_score_100g desc nulls last);

create or replace view imported_recipes_with_mood as
  select *
  from imported_recipes
  where mood_score_100g is not null
    and coalesce(mood_matched_ratio, 0) >= 0.70;

-- ── community_recipes (shared) ───────────────────────────────────────────────
alter table community_recipes
  add column if not exists mood_score_100g      numeric(3,1),
  add column if not exists mood_score_serving   numeric(3,1),
  add column if not exists mood_score_100g_pct  smallint,
  add column if not exists mood_antidep         smallint,
  add column if not exists mood_serotonin       smallint,
  add column if not exists mood_dopamine        smallint,
  add column if not exists mood_matched_ratio   numeric(4,3),
  add column if not exists mood_computed_at      timestamptz;

create index if not exists idx_community_recipes_mood_100g
  on community_recipes (mood_score_100g desc nulls last);

create or replace view community_recipes_with_mood as
  select *
  from community_recipes
  where mood_score_100g is not null
    and coalesce(mood_matched_ratio, 0) >= 0.70;
