---
name: Meal cost pantry-tax fallback
description: Why planner cost-sheet ingredients show "pantry tax" instead of using saved prices, and the size-adjective rule.
---

`computeMealCost` (mealCost.ts) routes an ingredient to the "pantry tax" tier whenever
`isPantryItem(name) || qty == null || unit == null`. So a missing quantity, not just a
missing price, is enough to bypass the user's price ledger entirely.

`qty`/`unit` come from `parseIngredientLine`. They are left null for genuinely vague
volume/size units (tsp/tbsp/cup/ball/sprig/inch) — this is intentional.

**Rule:** size adjectives `small/medium/large` are NOT vague units — they describe a
COUNT of whole items ("Eggs 4 large", "Onion 1 medium", "Tomatoes 2 medium"). Parse them
as piece counts (`qty=num`, `unit='pc'`) so saved per-piece prices apply.

**Why:** community/AI recipes phrase quantities as "<name> <n> <size>", and treating the
size word as a unit dropped the count → everything fell to pantry tax even when the user
had a price (e.g. eggs 0.85 AED/pc).

**How to apply:** when a planner dish wrongly shows "pantry tax", first check whether its
ingredient lines parse to qty=null (vague unit / no number), not whether a price exists.
A line that parses to a real qty+unit but has no ledger entry shows "No price yet"
instead (a missing tier, e.g. "Green chilies 2, slit" → 2pc).
