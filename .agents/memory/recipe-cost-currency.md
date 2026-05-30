---
name: Recipe cost currency convention
description: Stored recipe costs are in INR base; how/where to convert for display, and the planner currency-overstatement bug class.
---

# Stored recipe costs are in the app's base currency (INR)

`imported_recipes.total_cost` and `community_recipes.cost` are captured at import
time in INR — the api-server `enrich()` step prices ingredients off global INR
seed rows regardless of the user's display currency. Neither `community_recipes`
nor the community share carries a currency column.

**Rule:** any place that renders a *stored* recipe cost must convert from INR to
the user's display currency, OR recompute the cost live from gram-based
ingredient lines against the user's price ledger. Rendering a stored INR value
directly under an AED/USD symbol overstates it ~25x (AED) / ~93x (USD).

**FX rates (1 USD = 93 INR, 1 USD = 3.67 AED ⇒ 1 AED ≈ 25.34 INR)** are
duplicated in FOUR places that MUST stay in sync: backend `priceLookup.ts`
`INR_PER`, `home.tsx` `ROD_INR_PER`, `planner.tsx` `convertInrCost`+`INR_PER`,
`pricebook.tsx` `FX_TO_INR`. There is no shared FX module yet — change all four.

**Why:** this exact bug shipped on the planner — a shared "Chappathi" showed
9.73/person · 38.92 fam in AED when the real cost was ~0.5 AED/serving.

**How to apply (planner):**
- The planner *prefers recomputation*: imported recipes carry gram lines, so it
  sets `cost: null` and lets `getMealCost`/`computeMealCost` recost in the user's
  currency. Community rows that were created by sharing an import reuse those
  gram lines via the link `imported_recipes.shared_community_recipe_id` ==
  community row id (a definitive link — do NOT match on title, which collides
  with manually-costed community recipes that share a name).
- Manually-entered community costs (no imported twin) are kept as-is — the
  community form stores them in the user's own currency and they are meant to
  override estimation.
- The stored-cost *fallback* (imported recipe with no gram lines) is converted
  via a coarse FX map mirroring `convertInrCost` (AED = ÷22, USD = ÷83).
- The `recipeByName` memo reads `priceCurrency`, so `priceCurrency` MUST be in
  its dependency array — it defaults to `'INR'` then updates to the profile
  currency after load, and a stale memo would show converted values under the
  wrong symbol.

**Fixed — mixed-currency price-book summing:** price-book rows can each carry a
different currency (global INR seed, the user's manual AED/USD overrides, scanned
receipts in their scan currency). `costForIngredient` now normalizes EACH row's
price to INR (via `toInr`/`INR_PER`) before the unit math, and `enrich()` always
labels the recipe `currency = "INR"`. **Why:** it previously summed e.g. a
10 AED/kg fish row raw onto INR seed items and labeled the total with the *first*
map entry's currency — so a real ~2.5 AED/serving recipe showed 0.15 AED after
the UI divided the mislabeled "INR" total by the AED rate (~25x too small).
costForIngredient has ONE caller (imports.ts). Pre-existing wrong records must be
re-enriched or data-patched (the stored total won't recompute on its own).

**Still not fully fixed:** `enrich()` always normalizes to INR base (good), but
there's no shared FX source-of-truth and no currency column on
`community_recipes`; importing someone else's shared recipe still relies on the
UI converting from an assumed-INR base.

# Two cost engines exist
- Frontend `mealCost.ts` `computeMealCost`: vague units (cup/tsp/tbsp) → qty null
  → pantry tax. Seed prices are per-gram in the user's currency (e.g. atta AED
  0.005/g). Unit must match the seed's unit or it's skipped (e.g. "oil"/"ghee"
  seeds are `ml`, so a `g` oil line falls to "missing", not pantry).
- Backend `nutritionCompute.ts`: cup = 240g; `priceLookup.costForIngredient`
  substring-matches ingredient names against the price book (e.g. "atta"
  substring-matches a seed keyed "flour").
