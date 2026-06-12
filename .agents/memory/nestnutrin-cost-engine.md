---
name: NestNutrin server cost engine (priceLookup) quirks
description: How imported-recipe costs behave server-side, why they go wrong, and how to apply an engine/price fix to existing rows.
---

# Server cost engine (artifacts/api-server priceLookup.ts + imports.ts enrich)

**Costs are stored, not computed on read.** The price lookup runs at
import / manual-save / edit time and persists totals + per-ingredient cost in
base currency INR; the UI converts INR → viewer currency.
**Why it matters:** an engine fix or price-book change does NOT touch existing
rows — you must re-save each recipe or run a backfill. `scripts/backfill-costs.ts`
recomputes every recipe by reusing the same lookup + totals math; keep it in
parity with enrich() (notably: persist the *raw* per-ingredient cost, not a
rounded one, so breakdown rows sum to the header).

**Matcher quirks that yield both inflated AND ~zero totals:**
- Unmatched ingredients contribute 0 (no fallback price), so a recipe whose
  ingredients aren't in the price book reads near-zero.
- Loose substring match (first hit wins) grabs wrong rows — e.g. "red bell
  pepper" → the "pepper" spice. Latent, not hardened.
- "piece" unit assumes ~50g/piece, so items entered per *piece* but used by
  weight explode (a per-piece beef/water-bottle price × 1kg). Usually a
  price-book data-entry problem amplified by the heuristic. Cooking water itself
  is free (isFreeCookingWater).

**Price-correction write paths (e.g. recipe Edit screen):** persist the
override into `price_book` BEFORE re-running enrich() — enrich rebuilds the price
map per call, so a row written after it won't be used. Key the row by the
*literal lowercased ingredient name* (`name.toLowerCase().trim()`): matchPriceRow
tries an EXACT key match before the loose substring match, so an exact-name row
both fixes the current recipe and propagates to every other recipe using that
name, and overrides bad substring matches (e.g. "red bell pepper" no longer
hitting the "pepper" spice). Only offer/store units the engine can convert
(kg/g/l/ml/piece/bunch) and validate currency against the INR_PER table, else
costs silently distort (unknown unit → unmatched, unknown currency → rate 1).

**Operator note for one-off TS scripts:** tsx is NOT installed; the api-server
runs via esbuild + node. Bundle with `pnpm exec esbuild scripts/x.ts --bundle
--platform=node --format=esm --packages=external --outfile=dist/x.mjs` then
`node dist/x.mjs`. Output must land inside the package dir (not /tmp) or node
can't resolve the workspace node_modules left external by the bundle.
