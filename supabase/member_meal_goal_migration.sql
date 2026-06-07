-- Per-member meal planning: add a meal_goal to each household member.
-- Valid values: 'General', 'Diabetic-friendly', 'Fat-loss', 'Muscle-gain',
-- 'Pregnancy', 'Toddler', 'Infant'
ALTER TABLE household_members
  ADD COLUMN IF NOT EXISTS meal_goal text DEFAULT 'General';
