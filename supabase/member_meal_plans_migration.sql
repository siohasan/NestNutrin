-- Per-member persisted meal plans. The existing meal_plans table stays
-- untouched as the family-combined fallback view; this table stores one row
-- per member per day so the planner can show a per-member breakdown that
-- survives reload.
CREATE TABLE IF NOT EXISTS member_meal_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  plan_date date NOT NULL,
  member_name text NOT NULL,
  meal_goal text NOT NULL DEFAULT 'General',
  breakfast text,
  lunch text,
  snack text,
  dinner text,
  breakfast_kcal integer,
  lunch_kcal integer,
  snack_kcal integer,
  dinner_kcal integer,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(user_id, plan_date, member_name)
);

ALTER TABLE member_meal_plans ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'member_meal_plans'
      AND policyname = 'own_member_plans'
  ) THEN
    CREATE POLICY "own_member_plans" ON member_meal_plans
      FOR ALL USING (auth.uid() = user_id);
  END IF;
END $$;
