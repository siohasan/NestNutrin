-- Shared global ingredient library.
-- ONE table, readable AND writable by every authenticated user (open library,
-- no admin approval). Nutrition is universal and lives here (per 100g).
-- PRICE IS NOT STORED HERE — prices stay in the per-user `price_book`.
-- This file is documentation; it is applied via the Supabase Management API.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS ingredients (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  aliases       TEXT[] DEFAULT '{}',
  category      TEXT,
  default_unit  TEXT,
  serving_size  TEXT,                 -- free text from OFF if present, e.g. "30g"
  nutrition_per_100g JSONB NOT NULL,  -- {kcal,protein,carbs,fat,fiber,sugar,sodium}
  barcodes      TEXT[] DEFAULT '{}',
  image_url     TEXT,
  source        TEXT NOT NULL,        -- 'openfoodfacts'|'fallback'|'gemini-estimate'
  created_by    UUID REFERENCES auth.users(id),
  created_at    TIMESTAMPTZ DEFAULT now()
);

-- fuzzy/partial search (type "atta" -> match "Whole Wheat Flour (Atta)")
CREATE INDEX IF NOT EXISTS idx_ingredients_name_trgm ON ingredients USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_ingredients_barcodes  ON ingredients USING gin (barcodes);

-- RLS: open library — any authenticated user can read/insert/update.
ALTER TABLE ingredients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ingredients_select ON ingredients;
CREATE POLICY ingredients_select ON ingredients
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS ingredients_insert ON ingredients;
CREATE POLICY ingredients_insert ON ingredients
  FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS ingredients_update ON ingredients;
CREATE POLICY ingredients_update ON ingredients
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Trigram + alias + prefix search used by GET /ingredients/search.
CREATE OR REPLACE FUNCTION search_ingredients(q TEXT)
RETURNS SETOF ingredients
LANGUAGE sql STABLE
AS $$
  SELECT *
  FROM ingredients
  WHERE q IS NULL OR btrim(q) = ''
     OR name ILIKE '%' || q || '%'
     OR EXISTS (SELECT 1 FROM unnest(aliases) a WHERE a ILIKE '%' || q || '%')
     OR similarity(name, q) > 0.2
  ORDER BY
    CASE
      WHEN name ILIKE q || '%' THEN 0
      WHEN name ILIKE '%' || q || '%' THEN 1
      ELSE 2
    END,
    similarity(name, q) DESC,
    name ASC
  LIMIT 20;
$$;

GRANT EXECUTE ON FUNCTION search_ingredients(TEXT) TO authenticated;
