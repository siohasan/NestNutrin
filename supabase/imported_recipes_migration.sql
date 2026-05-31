-- ─── Recipe Import feature ────────────────────────────────────────────────
-- New tables only — does NOT touch the existing `recipes` or `community_recipes` tables.
-- Run once in the Supabase SQL Editor.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- A recipe imported by a user via photo / dish photo / URL / text / YouTube.
CREATE TABLE IF NOT EXISTS imported_recipes (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_type     TEXT NOT NULL CHECK (source_type IN ('photo','dish','url','text','youtube')),
  source_value    TEXT,                          -- url / youtube id / pasted text / null for photos
  name            TEXT NOT NULL,
  servings        INT NOT NULL DEFAULT 2,
  time_minutes    INT,
  total_calories  NUMERIC(10,2),
  cal_per_100g    NUMERIC(10,2),
  total_fiber     NUMERIC(10,2),   -- grams of dietary fiber for the whole recipe
  total_sodium    NUMERIC(10,2),   -- milligrams of sodium for the whole recipe
  total_cost      NUMERIC(10,2),
  cost_per_100g   NUMERIC(10,2),
  cost_currency   TEXT NOT NULL DEFAULT 'INR',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Backfill columns for databases created before fiber/sodium tracking.
ALTER TABLE imported_recipes ADD COLUMN IF NOT EXISTS total_fiber  NUMERIC(10,2);
ALTER TABLE imported_recipes ADD COLUMN IF NOT EXISTS total_sodium NUMERIC(10,2);

-- Meal-type / course tags chosen by the user when saving into "My Recipes".
-- A recipe can belong to MULTIPLE meal types (e.g. idli sambar = Breakfast AND
-- Dinner), so this is a text[] array rather than a single column.
ALTER TABLE imported_recipes ADD COLUMN IF NOT EXISTS courses text[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS imported_recipes_user_idx ON imported_recipes (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS imported_recipe_ingredients (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recipe_id       UUID NOT NULL REFERENCES imported_recipes(id) ON DELETE CASCADE,
  position        INT  NOT NULL DEFAULT 0,
  name            TEXT NOT NULL,
  display_qty     TEXT,
  grams           NUMERIC(10,2),
  cal_per_100g    NUMERIC(10,2),
  protein_per_100g NUMERIC(10,2),
  carbs_per_100g  NUMERIC(10,2),
  fat_per_100g    NUMERIC(10,2),
  fiber_per_100g  NUMERIC(10,2),   -- grams of dietary fiber per 100g
  sodium_per_100g NUMERIC(10,2),   -- milligrams of sodium per 100g
  nutrition_source TEXT CHECK (nutrition_source IN ('openfoodfacts','fallback_db','ai_estimate','unknown')),
  cost            NUMERIC(10,2),
  cost_unmatched  BOOLEAN NOT NULL DEFAULT FALSE
);

-- Backfill columns for databases created before fiber/sodium tracking.
ALTER TABLE imported_recipe_ingredients ADD COLUMN IF NOT EXISTS fiber_per_100g  NUMERIC(10,2);
ALTER TABLE imported_recipe_ingredients ADD COLUMN IF NOT EXISTS sodium_per_100g NUMERIC(10,2);

CREATE INDEX IF NOT EXISTS imported_recipe_ingredients_recipe_idx ON imported_recipe_ingredients (recipe_id, position);

CREATE TABLE IF NOT EXISTS imported_recipe_steps (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recipe_id       UUID NOT NULL REFERENCES imported_recipes(id) ON DELETE CASCADE,
  position        INT  NOT NULL DEFAULT 0,
  text            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS imported_recipe_steps_recipe_idx ON imported_recipe_steps (recipe_id, position);

-- Editable price book for cost calculation. user_id NULL = global seed; per-user
-- rows override seeds for that user.
CREATE TABLE IF NOT EXISTS price_book (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  ingredient_name TEXT NOT NULL,
  ingredient_key  TEXT NOT NULL,                 -- lower-cased trimmed name for lookup
  price           NUMERIC(10,2) NOT NULL,
  unit            TEXT NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg','g','l','ml','piece','bunch')),
  currency        TEXT NOT NULL DEFAULT 'INR',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, ingredient_key)
);

CREATE INDEX IF NOT EXISTS price_book_lookup_idx ON price_book (ingredient_key);

-- Seed Indian-rupee defaults (user_id NULL = global). ON CONFLICT keeps existing.
INSERT INTO price_book (user_id, ingredient_name, ingredient_key, price, unit, currency) VALUES
  (NULL, 'Rice',           'rice',           85,  'kg', 'INR'),
  (NULL, 'Chicken',        'chicken',        180, 'kg', 'INR'),
  (NULL, 'Onion',          'onion',          30,  'kg', 'INR'),
  (NULL, 'Tomato',         'tomato',         40,  'kg', 'INR'),
  (NULL, 'Potato',         'potato',         25,  'kg', 'INR'),
  (NULL, 'Yogurt',         'yogurt',         80,  'kg', 'INR'),
  (NULL, 'Milk',           'milk',           55,  'l',  'INR'),
  (NULL, 'Ghee',           'ghee',           550, 'kg', 'INR'),
  (NULL, 'Oil',            'oil',            130, 'l',  'INR'),
  (NULL, 'Eggs',           'eggs',           7,   'piece', 'INR'),
  (NULL, 'Dal',            'dal',            90,  'kg', 'INR'),
  (NULL, 'Flour',          'flour',          40,  'kg', 'INR'),
  (NULL, 'Sugar',          'sugar',          45,  'kg', 'INR'),
  (NULL, 'Paneer',         'paneer',         300, 'kg', 'INR'),
  (NULL, 'Basmati rice',   'basmati rice',   120, 'kg', 'INR'),
  (NULL, 'Biryani masala', 'biryani masala', 350, 'kg', 'INR'),
  (NULL, 'Butter',         'butter',         450, 'kg', 'INR'),
  (NULL, 'Ginger',         'ginger',         120, 'kg', 'INR'),
  (NULL, 'Garlic',         'garlic',         200, 'kg', 'INR'),
  (NULL, 'Turmeric',       'turmeric',       250, 'kg', 'INR'),
  (NULL, 'Cumin',          'cumin',          300, 'kg', 'INR'),
  (NULL, 'Chilli powder',  'chilli powder',  200, 'kg', 'INR'),
  (NULL, 'Coriander',      'coriander',      30,  'bunch', 'INR'),
  (NULL, 'Green chilli',   'green chilli',   80,  'kg', 'INR'),
  (NULL, 'Coconut',        'coconut',        30,  'piece', 'INR')
ON CONFLICT (user_id, ingredient_key) DO NOTHING;
