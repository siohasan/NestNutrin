---
name: kitchen_items dedup (name_key)
description: How kitchen_items avoids duplicate stock rows, and the invariants any write path must uphold.
---

# kitchen_items deduplication

Each user's pantry stock lives in `kitchen_items`. Rows are deduplicated by a
canonical key, not the raw display name, so "Onion"/"Onions"/"Organic Onion 1kg"
collapse to one row.

- The key is produced by `canonicalize()` in `artifacts/api-server/src/utils/canonicalize.ts`
  and stored in the `name_key` column. There is a UNIQUE index on
  `(user_id, name_key)`.
- A frontend mirror `canon()` lives in `artifacts/kitchen-master/src/lib/mealCost.ts`
  (used for price-lookup substring matching). **It must stay logic-identical to the
  backend util** or backend-saved prices won't match in the UI.

## Invariants for any new write path
- **Always set `name_key = canonicalize(name)` on insert**, and recompute it when
  the name changes (PUT).
- **Match on `name_key`, never the raw name.**
- **Pre-aggregate incoming items by canonical key before applying quantities.** If
  two incoming lines collapse to the same key, sum them once — do not issue
  multiple updates against the same row (the second would race / lose qty). See
  `syncItemsToKitchen` (receipts) and bulk-add (kitchen.ts).

## Over-merge rule — the hard part
**Why:** the whole point is to merge noise (plurals, marketing, pack sizes) WITHOUT
merging meaningful variants. We shipped a regression where "Moong Dal (Split)" and
"Moong Dal (Whole)" both keyed to "moong dal".

**How to apply:**
- Do NOT strip parenthetical *contents* — turn parens into spaces so "(Split)" /
  "(Whole)" survive as qualifiers.
- "whole" is NOT noise (whole vs split dal, whole vs skim milk). Keep it in the key.
- Preserve distinguishing qualifiers: small / sambar / pearl / green / red / white /
  brown / full-cream / skim, etc. Only strip default *size grades* (big/large/jumbo →
  default) so "big onion" → "onion".
- Country-of-origin words are left as-is (e.g. "indian onion", "onion turkey" stay
  distinct). "turkey" especially must never be stripped — it's also a meat.
- Empty key (pure size/noise names like "1kg") falls back to the lowercased raw name
  so the unique index can't collide on "".

## One-time migration tooling
`artifacts/api-server/scripts/`: `supabase-sql.mjs` (Management API SQL runner),
`backfill-kitchen-name-key.mjs` (recompute name_key for all rows), and
`merge-kitchen-dups.mjs` (dry-run by default; `--apply` to merge). The merge sums
qty only when a group shares one normalized unit, else keeps the largest single row
(can't sum kg + pcs). DDL must go via the Management API — see
`supabase-ddl-from-replit.md`.
