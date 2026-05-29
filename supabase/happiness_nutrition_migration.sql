-- Run this in your Supabase SQL Editor:
-- Dashboard → SQL Editor → paste and run
--
-- HappinessScore v1 — adds amino-acid precursor + cofactor columns to the USDA
-- ingredient cache so mood scoring can read them. Safe to run multiple times
-- (IF NOT EXISTS). All values are stored as MILLIGRAMS per 100g.
--
-- Existing rows keep NULL for these columns; the API re-fetches them from USDA
-- on first use and back-fills the cache automatically.

ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS tryptophan_mg_per_100g    NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS tyrosine_mg_per_100g      NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS phenylalanine_mg_per_100g NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS leucine_mg_per_100g       NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS isoleucine_mg_per_100g    NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS valine_mg_per_100g        NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS b6_mg_per_100g            NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS magnesium_mg_per_100g     NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS ala_mg_per_100g           NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS epa_mg_per_100g           NUMERIC(12,3);
ALTER TABLE food_nutrition_cache ADD COLUMN IF NOT EXISTS dha_mg_per_100g           NUMERIC(12,3);
