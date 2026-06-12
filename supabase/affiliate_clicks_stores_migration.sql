-- Expands the affiliate_clicks.store CHECK constraint to cover the UAE
-- preferred providers (noon, instashop, talabat, …) in addition to the India
-- partners. Without this, clicks for noon/talabat/etc are rejected by the DB
-- and never appear in the admin "By Store" breakdown.
-- Run in Supabase SQL Editor AFTER affiliate_clicks_migration.sql.

ALTER TABLE affiliate_clicks
  DROP CONSTRAINT IF EXISTS affiliate_clicks_store_check;

ALTER TABLE affiliate_clicks
  ADD CONSTRAINT affiliate_clicks_store_check
  CHECK (store IN (
    'instamart', 'blinkit', 'noon', 'instashop', 'talabat',
    'amazonae', 'carrefour', 'careem', 'kibsons', 'lulu', 'nrtc', 'elgrocer'
  ));
