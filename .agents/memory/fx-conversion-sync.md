---
name: Multi-currency FX conversion & table sync
description: Where money is aggregated across currencies and which FX tables must stay in sync.
---

# Multi-currency money aggregation

**Rule:** Any code that sums/averages money across rows MUST convert each amount
into one display currency first, pivoting through INR (`amount * fromRate / toRate`,
identity when from===to). Receipts/expenses/price observations are routinely stored
in mixed currencies (buy in AED, view in INR), so raw sums are silently wrong.

**Why:** A real bug shipped where AED receipts were added raw into INR totals,
inflating spend/cost numbers. The fix added a `convertCurrency` helper at each
aggregation site.

**How to apply:** When touching any of these, keep FX conversion intact:
- `api-server/src/routes/spendAnalytics.ts` — `totalOf(rows, displayCurrency)` +
  summary/trend/by-vendor/per-meal/export; their `fetchMonthRows` selects MUST
  include `currency` or conversion no-ops.
- `api-server/src/routes/receipts.ts` — `/receipts/summary` converts each item
  from its scan's currency to the display currency.
- `api-server/src/routes/ingredientPrices.ts` — bucket reduce averages in INR
  then converts back to the bucket's DOMINANT currency, so `PriceEntry.currency`
  matches the unit of `unit_price`.
- `kitchen-master/src/lib/mealCost.ts` — `lookupReceipt` compares candidates in
  the target currency; `computeMealCost` + `lookupIngredientPrice` convert once.

## FX rate table duplication (drift risk)
The canonical table is `INR_PER` in `api-server/src/utils/priceLookup.ts` (NOT
exported). It is hand-duplicated as `FX_TO_INR` in: ingredientPrices.ts,
mealCost.ts, spendAnalytics.ts, receipts.ts, and frontend `pricebook.tsx`.
Rates: `{ INR:1, AED:25.34, USD:93, EUR:89, GBP:104 }`. Change one → change all.
Each copy carries a sync comment pointing back to priceLookup.ts.
