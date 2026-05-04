#!/usr/bin/env node
/**
 * One-time migration: create community_recipes and recipe_ratings tables.
 * Run with: node scripts/migrate-community.mjs
 */
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

async function rpc(fnName, args = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  return { status: res.status, body: await res.text() };
}

// Try using pg_net or exec_sql if available
async function tryExecSql(sql) {
  const result = await rpc('exec_sql', { query: sql });
  console.log('exec_sql status:', result.status, result.body.substring(0, 200));
  return result;
}

// Check if tables already exist by querying them
async function tableExists(name) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${name}?select=id&limit=1`, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
    },
  });
  console.log(`Table '${name}' check: status=${res.status}`);
  return res.status !== 404 && res.status !== 400;
}

async function main() {
  console.log('Checking if tables exist...');
  const communityExists = await tableExists('community_recipes');
  const ratingsExists = await tableExists('recipe_ratings');

  console.log('community_recipes exists:', communityExists);
  console.log('recipe_ratings exists:', ratingsExists);

  if (communityExists && ratingsExists) {
    console.log('✅ Tables already exist. Nothing to do.');
    return;
  }

  // Try exec_sql RPC
  if (!communityExists) {
    const createCommunity = `
      CREATE TABLE IF NOT EXISTS community_recipes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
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
      DROP POLICY IF EXISTS "insert_own" ON community_recipes;
      DROP POLICY IF EXISTS "update_own" ON community_recipes;
      DROP POLICY IF EXISTS "delete_own" ON community_recipes;
      CREATE POLICY "view_public_or_own" ON community_recipes FOR SELECT USING (is_public = true OR auth.uid() = user_id);
      CREATE POLICY "insert_own" ON community_recipes FOR INSERT WITH CHECK (auth.uid() = user_id);
      CREATE POLICY "update_own" ON community_recipes FOR UPDATE USING (auth.uid() = user_id);
      CREATE POLICY "delete_own" ON community_recipes FOR DELETE USING (auth.uid() = user_id);
    `;
    await tryExecSql(createCommunity);
  }

  if (!ratingsExists) {
    const createRatings = `
      CREATE TABLE IF NOT EXISTS recipe_ratings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        recipe_id uuid NOT NULL,
        user_id uuid NOT NULL,
        author_name text,
        rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
        comment text,
        created_at timestamptz DEFAULT now(),
        UNIQUE(recipe_id, user_id)
      );
      ALTER TABLE recipe_ratings ENABLE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS "view_ratings" ON recipe_ratings;
      DROP POLICY IF EXISTS "insert_own_rating" ON recipe_ratings;
      DROP POLICY IF EXISTS "update_own_rating" ON recipe_ratings;
      DROP POLICY IF EXISTS "delete_own_rating" ON recipe_ratings;
      CREATE POLICY "view_ratings" ON recipe_ratings FOR SELECT USING (true);
      CREATE POLICY "insert_own_rating" ON recipe_ratings FOR INSERT WITH CHECK (auth.uid() = user_id);
      CREATE POLICY "update_own_rating" ON recipe_ratings FOR UPDATE USING (auth.uid() = user_id);
      CREATE POLICY "delete_own_rating" ON recipe_ratings FOR DELETE USING (auth.uid() = user_id);

      CREATE OR REPLACE FUNCTION update_recipe_avg_rating()
      RETURNS TRIGGER AS \$\$
      BEGIN
        UPDATE community_recipes
        SET
          avg_rating = COALESCE((SELECT ROUND(AVG(rating)::numeric,2) FROM recipe_ratings WHERE recipe_id = COALESCE(NEW.recipe_id, OLD.recipe_id)),0),
          ratings_count = (SELECT COUNT(*) FROM recipe_ratings WHERE recipe_id = COALESCE(NEW.recipe_id, OLD.recipe_id))
        WHERE id = COALESCE(NEW.recipe_id, OLD.recipe_id);
        RETURN NULL;
      END;
      \$\$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS update_rating_stats ON recipe_ratings;
      CREATE TRIGGER update_rating_stats
        AFTER INSERT OR UPDATE OR DELETE ON recipe_ratings
        FOR EACH ROW EXECUTE FUNCTION update_recipe_avg_rating();
    `;
    await tryExecSql(createRatings);
  }

  // Verify
  const communityOk = await tableExists('community_recipes');
  const ratingsOk = await tableExists('recipe_ratings');
  console.log('Final check - community_recipes:', communityOk, '| recipe_ratings:', ratingsOk);
}

main().catch(console.error);
