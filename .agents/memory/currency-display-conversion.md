---
name: Currency display conversion (recipe/community costs)
description: Stored recipe costs are INR-based; every cost surface must convert to the viewer's local currency before display.
---

# Recipe cost currency must be converted at display time

AI-imported recipe costs are persisted in the recipe's own `currency` field,
which is **INR** for AI imports (manually-created recipes store cost in the
creator's own currency). The viewer's display currency comes from their profile
country via `currencyForCountry(profileCountry(profile))` in `lib/region.ts`
(India→INR ₹, UAE/GCC→AED, US→USD $).

**Rule:** Any surface that displays a recipe/meal cost must convert from the
*stored* currency to the *viewer's* currency before rendering, and show the
viewer's symbol — never the stored symbol directly.

**Why:** A UAE user was seeing ₹ on AI-imported recipe cards/detail because the
community page rendered `importedSymbol(stored_currency)` with no conversion,
while home (RecipeOfDay) and planner already converted. Costs everywhere must
agree in the viewer's local currency.

**How to apply:**
- Use the exported `convertCurrency(amount, from, to)` from `lib/mealCost.ts`
  (FX_TO_INR pivot table). It no-ops when `from === to`, so converting a
  manually-created AED recipe for an AED viewer is safe (no double conversion).
- FX rates are duplicated across `lib/mealCost.ts` (FX_TO_INR),
  `pages/home.tsx` (ROD_INR_PER), and `api-server utils/priceLookup.ts`
  (INR_PER). They MUST stay in sync (AED 25.34, USD 93).
- React-Fast-Refresh aside: adding the *first* hook to a previously hook-less
  component (e.g. `useGetProfile()` in a card) throws a transient "Invalid hook
  call" only over HMR; a full reload clears it — it is not a real bug.
