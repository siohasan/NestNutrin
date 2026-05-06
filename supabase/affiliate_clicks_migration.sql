-- Run this in your Supabase SQL Editor:
-- Dashboard → SQL Editor → paste and run

CREATE TABLE IF NOT EXISTS affiliate_clicks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  store text NOT NULL CHECK (store IN ('instamart', 'blinkit')),
  item_name text NOT NULL,
  source text DEFAULT 'shopping' CHECK (source IN ('shopping', 'grocery_list', 'bulk_basket')),
  deep_link_url text,
  clicked_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS affiliate_clicks_user_id_idx ON affiliate_clicks (user_id);
CREATE INDEX IF NOT EXISTS affiliate_clicks_clicked_at_idx ON affiliate_clicks (clicked_at DESC);
CREATE INDEX IF NOT EXISTS affiliate_clicks_item_name_idx ON affiliate_clicks (item_name);

ALTER TABLE affiliate_clicks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "insert_own_click" ON affiliate_clicks;
DROP POLICY IF EXISTS "view_own_clicks" ON affiliate_clicks;

CREATE POLICY "insert_own_click" ON affiliate_clicks
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "view_own_clicks" ON affiliate_clicks
  FOR SELECT USING (auth.uid() = user_id);
