-- ─── Community multi-select category system ──────────────────────────────────
-- Adds a many-to-many style category system for the Community area ONLY.
-- A dish can belong to MANY categories, so this is a text[] array.
--
-- IMPORTANT: This migration ONLY alters `community_recipes` and `imported_recipes`.
-- It NEVER touches the master `recipes` table, its course/diet_types, the Excel /
-- bulk-upload flow, or the Recipes-tab filters.
--
-- Run once (applied via the Supabase Management API from Replit).

-- New category array + measure basis on community_recipes.
ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS categories    TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS measure_basis TEXT    NOT NULL DEFAULT 'per_serving';

-- Same on imported_recipes (AI imports / My Recipes).
ALTER TABLE imported_recipes  ADD COLUMN IF NOT EXISTS categories    TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE imported_recipes  ADD COLUMN IF NOT EXISTS measure_basis TEXT    NOT NULL DEFAULT 'per_serving';

-- Remove any singular columns from earlier iterations of this feature.
ALTER TABLE community_recipes DROP COLUMN IF EXISTS category;
ALTER TABLE community_recipes DROP COLUMN IF EXISTS category_group;
ALTER TABLE imported_recipes  DROP COLUMN IF EXISTS category;
ALTER TABLE imported_recipes  DROP COLUMN IF EXISTS category_group;

-- measure_basis is constrained to a small known set. Wrapped in a DO block so
-- re-running the migration doesn't error on the already-existing constraint.
DO $$ BEGIN
  ALTER TABLE community_recipes
    ADD CONSTRAINT community_recipes_measure_basis_chk
    CHECK (measure_basis IN ('per_serving','per_100g','per_tbsp'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE imported_recipes
    ADD CONSTRAINT imported_recipes_measure_basis_chk
    CHECK (measure_basis IN ('per_serving','per_100g','per_tbsp'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- GIN indexes so `categories && ARRAY[...]` overlap filters stay fast.
CREATE INDEX IF NOT EXISTS community_recipes_categories_idx ON community_recipes USING GIN (categories);
CREATE INDEX IF NOT EXISTS imported_recipes_categories_idx  ON imported_recipes  USING GIN (categories);
