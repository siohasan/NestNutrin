-- Recipe cost columns
-- Run this in your Supabase SQL Editor (Dashboard → SQL Editor → paste and run).
-- Adds a per-serving cost field (in the user's primary currency) to both
-- the master recipes catalogue and the user/community recipes table.

ALTER TABLE recipes
  ADD COLUMN IF NOT EXISTS cost numeric(10,2);

ALTER TABLE community_recipes
  ADD COLUMN IF NOT EXISTS cost numeric(10,2);

COMMENT ON COLUMN recipes.cost IS
  'Per-serving cost in the project''s primary currency (₹/AED/$). NULL = use receipt → seed waterfall.';
COMMENT ON COLUMN community_recipes.cost IS
  'Per-serving cost in the user''s primary currency. NULL = unknown.';
