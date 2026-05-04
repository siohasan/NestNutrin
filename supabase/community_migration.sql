-- Run this in your Supabase SQL Editor:
-- Dashboard → SQL Editor → paste and run

-- 1. community_recipes
CREATE TABLE IF NOT EXISTS community_recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  author_name text,
  title text NOT NULL,
  description text,
  course text DEFAULT 'Main Course',
  diet text DEFAULT 'Vegetarian',
  emoji text DEFAULT '🍲',
  ingredients text[] DEFAULT '{}',
  steps text[] DEFAULT '{}',
  social_link text,
  is_public boolean DEFAULT true,
  avg_rating numeric(3,2) DEFAULT 0,
  ratings_count integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE community_recipes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "view_public_or_own" ON community_recipes;
DROP POLICY IF EXISTS "insert_own"         ON community_recipes;
DROP POLICY IF EXISTS "update_own"         ON community_recipes;
DROP POLICY IF EXISTS "delete_own"         ON community_recipes;

CREATE POLICY "view_public_or_own" ON community_recipes
  FOR SELECT USING (is_public = true OR auth.uid() = user_id);
CREATE POLICY "insert_own" ON community_recipes
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "update_own" ON community_recipes
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "delete_own" ON community_recipes
  FOR DELETE USING (auth.uid() = user_id);

-- 2. recipe_ratings
CREATE TABLE IF NOT EXISTS recipe_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id uuid REFERENCES community_recipes(id) ON DELETE CASCADE NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  author_name text,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  created_at timestamptz DEFAULT now(),
  UNIQUE(recipe_id, user_id)
);

ALTER TABLE recipe_ratings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "view_ratings"       ON recipe_ratings;
DROP POLICY IF EXISTS "insert_own_rating"  ON recipe_ratings;
DROP POLICY IF EXISTS "update_own_rating"  ON recipe_ratings;
DROP POLICY IF EXISTS "delete_own_rating"  ON recipe_ratings;

CREATE POLICY "view_ratings" ON recipe_ratings FOR SELECT USING (true);
CREATE POLICY "insert_own_rating" ON recipe_ratings
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "update_own_rating" ON recipe_ratings
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "delete_own_rating" ON recipe_ratings
  FOR DELETE USING (auth.uid() = user_id);

-- 3. Trigger to keep avg_rating + ratings_count up to date
CREATE OR REPLACE FUNCTION update_recipe_avg_rating()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE community_recipes
  SET
    avg_rating = COALESCE((
      SELECT ROUND(AVG(rating)::numeric, 2)
      FROM recipe_ratings
      WHERE recipe_id = COALESCE(NEW.recipe_id, OLD.recipe_id)
    ), 0),
    ratings_count = (
      SELECT COUNT(*)
      FROM recipe_ratings
      WHERE recipe_id = COALESCE(NEW.recipe_id, OLD.recipe_id)
    )
  WHERE id = COALESCE(NEW.recipe_id, OLD.recipe_id);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_rating_stats ON recipe_ratings;
CREATE TRIGGER update_rating_stats
  AFTER INSERT OR UPDATE OR DELETE ON recipe_ratings
  FOR EACH ROW EXECUTE FUNCTION update_recipe_avg_rating();
