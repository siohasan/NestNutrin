-- ============================================================
-- NestNutrin · Meal Catalog + Mood/Health scores + Favourites
-- Drop-in migration. Tables are prefixed nn_ so they sit alongside
-- the existing `recipes` / `meal_plans` without clobbering anything.
-- ============================================================

create extension if not exists pg_trgm;

-- 1) The 1,500-meal catalog (one row per meal) -----------------
create table if not exists nn_meals (
  id                int primary key,
  category          text not null,
  grp               text,
  name              text not null,
  type              text not null check (type in ('Veg','Non-veg')),
  region            text,
  meal_type         text,
  serving_g         int,
  kcal_100          numeric, protein_100 numeric, carbs_100 numeric, fat_100 numeric,
  fibre_100         numeric, iron_100 numeric, calcium_100 numeric,
  kcal_serv         numeric, protein_serv numeric, carbs_serv numeric, fat_serv numeric,
  fibre_serv        numeric, iron_serv numeric, calcium_serv numeric,
  health_score      int,
  health_reason     text,
  mood_score        int,
  mood_profile      text,
  mood_reason       text,
  calming           int, energizing int, balanced int,
  gi                int, gl numeric,
  cost_per_serving  numeric,
  diet_goal         text[] default '{}',
  tip               text,
  method            text[] default '{}',
  allergens         text[] default '{}',
  goal_fit          int,
  created_at        timestamptz default now()
);

-- Idempotent column adds for installs where nn_meals predates these fields.
alter table nn_meals add column if not exists method    text[] default '{}';
alter table nn_meals add column if not exists allergens text[] default '{}';
alter table nn_meals add column if not exists goal_fit  int;

-- 2) Any number of ingredients per meal ------------------------
create table if not exists nn_meal_ingredients (
  id        bigserial primary key,
  meal_id   int not null references nn_meals(id) on delete cascade,
  position  int not null,
  name      text not null,
  grams     numeric,
  cost      numeric
);
create index if not exists nn_ingredients_meal on nn_meal_ingredients(meal_id);

-- 3) Per-user favourites (the heart on each meal) --------------
create table if not exists nn_favourites (
  user_id    uuid not null references auth.users(id) on delete cascade,
  meal_id    int  not null references nn_meals(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (user_id, meal_id)
);

-- 4) Indexes for the explorer filters/sort ---------------------
create index if not exists nn_meals_category  on nn_meals(category);
create index if not exists nn_meals_mealtype  on nn_meals(meal_type);
create index if not exists nn_meals_type      on nn_meals(type);
create index if not exists nn_meals_health    on nn_meals(health_score desc);
create index if not exists nn_meals_mood      on nn_meals(mood_score desc);
create index if not exists nn_meals_cost      on nn_meals(cost_per_serving);
create index if not exists nn_meals_name_trgm on nn_meals using gin (name gin_trgm_ops);

-- 5) RLS: catalog is public-read; favourites are private --------
alter table nn_meals             enable row level security;
alter table nn_meal_ingredients  enable row level security;
alter table nn_favourites        enable row level security;

drop policy if exists nn_meals_read on nn_meals;
create policy nn_meals_read on nn_meals for select using (true);
drop policy if exists nn_ing_read on nn_meal_ingredients;
create policy nn_ing_read on nn_meal_ingredients for select using (true);

drop policy if exists nn_fav_rw on nn_favourites;
create policy nn_fav_rw on nn_favourites
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 6) Convenience view for the recipe card ----------------------
create or replace view nn_meal_cards as
select m.*,
  coalesce((select json_agg(json_build_object('name',i.name,'grams',i.grams,'cost',i.cost)
            order by i.position) from nn_meal_ingredients i where i.meal_id = m.id), '[]') as ingredients
from nn_meals m;

-- 7) Authoritative category counts (SQL-side group by; avoids client-side
--    aggregation that would silently truncate at the PostgREST max-rows cap).
create or replace view nn_category_counts as
select category as name, count(*)::int as count
from nn_meals
group by category
order by category;
