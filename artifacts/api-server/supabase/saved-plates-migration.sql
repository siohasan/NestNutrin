-- NestNutrin — Saved Plates
-- Backing store for the Mood Score Studio "Meal" mode: a named plate
-- (a list of dishes + the grams eaten) the user can save and reopen later.
--
-- Idempotent: safe to re-run. Apply via the Management API runner
-- (pnpm --filter @workspace/scripts run migrate:supabase uses the same endpoint).

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS saved_plates (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  -- array of { name, ingredients: text[], grams } — the meal-mode plate
  dishes JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS saved_plates_user_idx ON saved_plates (user_id, created_at DESC);

ALTER TABLE saved_plates ENABLE ROW LEVEL SECURITY;

-- DROP first so the policy re-creates cleanly on re-run.
DROP POLICY IF EXISTS "Users can manage own saved plates" ON saved_plates;
CREATE POLICY "Users can manage own saved plates" ON saved_plates FOR ALL USING (auth.uid() = user_id);
