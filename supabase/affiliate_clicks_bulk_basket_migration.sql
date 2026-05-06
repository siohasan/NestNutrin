-- Adds 'bulk_basket' to the affiliate_clicks.source CHECK constraint.
-- Run this in Supabase SQL Editor AFTER affiliate_clicks_migration.sql.

ALTER TABLE affiliate_clicks
  DROP CONSTRAINT IF EXISTS affiliate_clicks_source_check;

ALTER TABLE affiliate_clicks
  ADD CONSTRAINT affiliate_clicks_source_check
  CHECK (source IN ('shopping', 'grocery_list', 'bulk_basket'));
