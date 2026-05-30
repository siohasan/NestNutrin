---
name: Recipe calorie / nutrition data shape
description: Non-obvious facts about where recipe calories live and how to read them
---

The `recipes` table (NestNutrin) has NO flat `kcal`/`calories`/`cost` column —
per-recipe nutrition lives only in a `nutrition` JSON column.

**Non-obvious gotchas (not discoverable from the type):**
- `nutrition.cal` is the WHOLE-recipe total, not one serving. The backend divides
  by `servings`, but AI-imported recipes have `servings = null` → no-op, so `cal`
  ≈ 1400–1660 for a normal dish. To get a per-person figure, normalise by weight
  (`cal_per_100g`, `total_grams`) or assume ~4 servings as a last resort.
- `nutrition.per_serving: true` is misleading — do NOT trust it.
- `cal_per_100g` / `total_grams` are reliable but are NOT in the generated
  `RecipeNutrition` type. They survive at runtime because the API client's
  `customFetch` does a raw `JSON.parse` with no schema stripping — read via cast.

**Why it matters:** anything needing a recipe's calories must parse `nutrition`
(there is no precomputed per-serving column); cost must be computed from
`ingredients` against the price ledger. Reading a flat `r.kcal`/`r.cost` silently
yields 0/undefined and breaks calorie/cost display.
