-- kitchen_items dedup migration: introduce a canonical name_key so the same
-- item (e.g. "Onion" / "Onions" / "Organic Onion 1kg") collapses to ONE stocked
-- row instead of accumulating duplicates. Meaningful variants stay distinct
-- because canonicalize() keeps qualifiers (small onion ≠ onion, green ≠ red
-- chilli, full-fat ≠ skim milk).
--
-- NOT auto-applied. The DDL steps (1, 3) are run via the Supabase Management API
-- (see .agents/memory/supabase-ddl-from-replit.md). Step 2 (backfill + merge of
-- existing duplicates) is run by scripts/backfill-kitchen-name-key.mjs because
-- the canonical key is computed in TypeScript (src/utils/canonicalize.ts), not
-- reproducible in pure SQL.

-- 1) Add the column (idempotent).
ALTER TABLE kitchen_items ADD COLUMN IF NOT EXISTS name_key text;

-- 2) Backfill name_key = canonicalize(name) and MERGE duplicates per
--    (user_id, name_key): sum qty into one surviving row, delete the rest.
--    Done in scripts/backfill-kitchen-name-key.mjs (TS canonicalize).

-- 3) Enforce one row per (user_id, name_key) and let inserts rely on it.
CREATE UNIQUE INDEX IF NOT EXISTS kitchen_items_user_name_key_uniq
  ON kitchen_items (user_id, name_key);
