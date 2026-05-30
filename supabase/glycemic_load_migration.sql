-- ─── Persisted glycemic load (GL) ────────────────────────────────────────────
-- Run this in your Supabase SQL Editor (Dashboard → SQL Editor → paste & run).
-- Safe to run multiple times (IF NOT EXISTS).
--
-- Adds a whole-recipe glycemic-load column so imported and shared community
-- recipes can show an accurate Health Score (per-food GI × carbs) instead of
-- the crude carbs/2 estimate the frontend falls back to when this is absent.
-- The catalog `recipes` table stores GL inside its `nutrition` JSONB, so it
-- needs no column here — re-run the admin "Recompute All" to refresh it.

ALTER TABLE imported_recipes  ADD COLUMN IF NOT EXISTS gl NUMERIC(10,2);
ALTER TABLE community_recipes ADD COLUMN IF NOT EXISTS gl NUMERIC(10,2);
