---
name: Currency display conversion (recipe/community costs)
description: Stored recipe costs are INR-based; every cost surface must convert to the viewer's local currency before display.
---

# Recipe cost currency must be converted at display time

Recipe/meal costs are persisted in the recipe's own currency (INR for AI
imports; manually-created recipes store the creator's currency). The viewer's
display currency comes from their profile country via `currencyForCountry`.

**Rule:** Any surface that shows a recipe/meal cost must convert from the
*stored* currency to the *viewer's* currency and render the viewer's symbol —
never the stored symbol directly.

**Why:** A UAE user saw ₹ on AI-imported recipe cards/detail because that
surface rendered the stored symbol with no conversion, while Home and Planner
already converted. All cost surfaces must agree in the viewer's currency.

**How to apply:**
- Reuse the exported `convertCurrency(amount, from, to)` from `lib/mealCost.ts`.
  It no-ops when `from === to`, so a manually-created AED recipe shown to an AED
  viewer is not double-converted.
- FX rates are duplicated in the web (mealCost, home) and api-server
  (priceLookup) — they MUST stay in sync (AED 25.34, USD 93 per the pivot).
