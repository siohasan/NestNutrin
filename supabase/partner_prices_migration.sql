-- Run this in your Supabase SQL Editor:
-- Dashboard → SQL Editor → paste and run
--
-- Stores live (or daily-refreshed) per-partner pack prices used by
-- /api/shopping/suggestions and /api/shopping/pack-offers. Rows are seeded
-- from the curated CATALOG in packCatalog.ts the first time
-- /api/admin/partner-prices/refresh runs and then kept fresh from any
-- configured price feed. The catalog auto-grows from real receipt items
-- (source = 'receipt') so long-tail SKUs eventually get their own row.

CREATE TABLE IF NOT EXISTS partner_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_name text NOT NULL,
  store text NOT NULL CHECK (store IN ('instamart', 'blinkit')),
  pack_qty numeric NOT NULL,
  pack_unit text NOT NULL,
  unit_price numeric NOT NULL,
  source text NOT NULL DEFAULT 'curated'
    CHECK (source IN ('curated', 'live', 'receipt')),
  last_refreshed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (item_name, store)
);

CREATE INDEX IF NOT EXISTS partner_prices_item_idx
  ON partner_prices (item_name);
CREATE INDEX IF NOT EXISTS partner_prices_refreshed_idx
  ON partner_prices (last_refreshed_at DESC);

ALTER TABLE partner_prices ENABLE ROW LEVEL SECURITY;

-- Reads happen exclusively through the service-role server (no direct
-- client access), so no SELECT/INSERT policies are needed for end users.
-- Admins manage rows through /api/admin/partner-prices/* which uses the
-- service-role key and bypasses RLS.
