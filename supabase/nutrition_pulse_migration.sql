-- Run this in your Supabase SQL Editor:
-- Dashboard → SQL Editor → paste and run
--
-- Nutrition Pulse — adds micronutrient columns to the USDA ingredient cache so
-- the live family micronutrient dashboard can read them. Safe to run multiple
-- times (IF NOT EXISTS). All values are MILLIGRAMS per 100g.
--
-- NOTE: Fiber and Magnesium are intentionally NOT added here — they already
-- exist on food_nutrition_cache (fiber_per_100g from the base schema,
-- magnesium_mg_per_100g from happiness_nutrition_migration.sql) and are reused.
--
-- Existing rows keep NULL for these columns; the API re-fetches them from USDA
-- on first use and back-fills the cache automatically. Until this migration is
-- applied the route degrades gracefully (PGRST204) and reports cache_ready=false.

ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS calcium_mg_per_100g NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS iron_mg_per_100g    NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS zinc_mg_per_100g    NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS vitc_mg_per_100g    NUMERIC(12,3);
