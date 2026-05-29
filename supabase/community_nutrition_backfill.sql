-- Run this in your Supabase SQL Editor:
-- Dashboard → SQL Editor → paste and run
--
-- ONE-TIME BACKFILL — populate Health Scores for Community recipes that were
-- shared BEFORE nutrition started being copied at share time.
--
-- Nutrition is normally copied onto a community recipe at the moment it is
-- shared (see imports.ts → POST /imports/recipes/:id/share). Recipes shared
-- earlier have empty nutrition columns and therefore show no Health Score. This
-- script copies the totals + servings from the source imported recipe into the
-- matching community_recipes row, linked via
-- imported_recipes.shared_community_recipe_id.
--
-- Prerequisite: community_nutrition_migration.sql must have been run first so the
-- nutrition columns exist on community_recipes.
--
-- Safe to run multiple times — it only fills rows that are still missing
-- nutrition (community_recipes.total_calories IS NULL), so already-populated
-- recipes are left untouched.
--
-- Drift-resistant: only copies the nutrition columns that actually exist on BOTH
-- tables, so it won't error if (for example) total_fiber / total_sodium haven't
-- been added to imported_recipes yet.

DO $$
DECLARE
  candidate_cols TEXT[] := ARRAY[
    'total_calories','total_protein','total_carbs','total_fat',
    'total_fiber','total_sodium','total_grams','servings'
  ];
  col            TEXT;
  set_clauses    TEXT := '';
  sql            TEXT;
BEGIN
  FOREACH col IN ARRAY candidate_cols LOOP
    IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'community_recipes' AND column_name = col
        )
       AND EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'imported_recipes' AND column_name = col
        )
    THEN
      IF set_clauses <> '' THEN
        set_clauses := set_clauses || ', ';
      END IF;
      set_clauses := set_clauses || format('%I = ir.%I', col, col);
    END IF;
  END LOOP;

  IF set_clauses = '' THEN
    RAISE NOTICE 'No shared nutrition columns present on community_recipes — did you run community_nutrition_migration.sql first?';
    RETURN;
  END IF;

  sql := format($f$
    UPDATE community_recipes AS cr
    SET %s
    FROM imported_recipes AS ir
    WHERE ir.shared_community_recipe_id = cr.id
      AND cr.total_calories IS NULL
      AND ir.total_calories IS NOT NULL
  $f$, set_clauses);

  EXECUTE sql;
  RAISE NOTICE 'Backfill complete. Copied columns: %', set_clauses;
END $$;
