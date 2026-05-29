-- Run this in your Supabase SQL Editor:
-- Dashboard → SQL Editor → paste and run
--
-- Adds nutrition columns to community_recipes so shared recipes can show the
-- personalized Health Score. Safe to run multiple times (IF NOT EXISTS).

ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS total_calories NUMERIC(10,2);
ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS total_protein  NUMERIC(10,2);
ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS total_carbs    NUMERIC(10,2);
ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS total_fat      NUMERIC(10,2);
ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS total_fiber    NUMERIC(10,2);
ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS total_sodium   NUMERIC(10,2);
ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS total_grams    NUMERIC(10,2);
ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS servings       INTEGER;
