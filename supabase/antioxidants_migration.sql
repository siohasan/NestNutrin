-- Run this in your Supabase SQL Editor:
-- Dashboard → SQL Editor → paste and run
--
-- Adds the antioxidant columns to the USDA nutrition cache so they persist for
-- foods resolved from USDA (foods not in IFCT). IFCT foods carry these values in
-- the bundled table and don't depend on this cache. Vitamin E in mg/100g;
-- Vitamin A (RAE) and Selenium in micrograms/100g. The server degrades
-- gracefully until this is applied (writes fall back to the existing columns;
-- values backfill once the columns exist), so applying it is an optimisation.

ALTER TABLE food_nutrition_cache
  ADD COLUMN IF NOT EXISTS vite_mg_per_100g     numeric,
  ADD COLUMN IF NOT EXISTS vita_ug_per_100g     numeric,
  ADD COLUMN IF NOT EXISTS selenium_ug_per_100g numeric;
