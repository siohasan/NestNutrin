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
directly under an AED/USD symbol overstates it ~22x (AED) / ~83x (USD).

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

**Not fixed (deeper root cause):** `enrich()` still computes in INR for every
user. Importing someone *else's* shared recipe (no local imported twin) can
still show INR-as-display-currency. Proper fix would be server-side currency on
enrich + a currency column on community_recipes + re-enrich of existing rows.

# Two cost engines exist
- Frontend `mealCost.ts` `computeMealCost`: vague units (cup/tsp/tbsp) → qty null
  → pantry tax. Seed prices are per-gram in the user's currency (e.g. atta AED
  0.005/g). Unit must match the seed's unit or it's skipped (e.g. "oil"/"ghee"
  seeds are `ml`, so a `g` oil line falls to "missing", not pantry).
- Backend `nutritionCompute.ts`: cup = 240g; `priceLookup.costForIngredient`
  substring-matches ingredient names against the price book (e.g. "atta"
  substring-matches a seed keyed "flour").
