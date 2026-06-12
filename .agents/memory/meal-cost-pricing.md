---
name: Meal cost-sheet pricing invariants
description: Design rules for the NestNutrin planner cost sheet (mealCost.ts + planner.tsx) — keep ingredients priceable and the header total honest.
---

# Cost-sheet pricing invariants

Rule 1 — every real ingredient must be priceable per-unit, not silently dumped
into the flat pantry tax. parseIngredientLine must convert each measure to a base
unit (g/ml/pc) wherever plausible. In particular VOLUME staple measures must be
converted: "cup" is the default measure for the main cost drivers in Indian
cooking (dal/rice/flour/batter), so leaving cup as qty=null pushed urad dal / idli
rice into the pantry-tax branch — their per-kg price input disappeared and saved
per-kg receipt prices stopped matching. Cups are converted with a conservative
dry-goods density; the original wording is preserved (the `measure` field) for
display so the user still sees "1 cup".
**Why:** users repeatedly reported "quantity gone" and "price not updating" for
cup-measured staples; the breakdown silently zeroed them.
**How to apply:** when adding/adjusting units in the parser, make staple measures
resolve to a weight; only genuinely tiny/vague units (tsp, tbsp, ball, sprig,
inch) may stay qty=null and fall to the pantry tax.

Rule 2 — the header "per serving" total must equal the sum of the visible
ingredient rows. Both come from the same computeMealCost result, so any branch
that hides a line's cost (pantry tax, missing) while the line still shows in the
breakdown makes the header look unexplained (the "where does 6.62 come from"
report). Prefer explicit per-row costs over opaque caps.

Rule 3 — the confidence tier (exact/estimate/partial) must be judged over the
PRICED lines only, never the full recipe weight. `exactWeightPct = exactWeight /
totalKnownWeight` (exact+stale+seed), NOT `/ totalRecipeWeight`. Pantry-tax/spice
lines carry no weight and unpriced "missing" lines would otherwise dilute the
ratio, so a chutney/masala whose every real ingredient came from a recent receipt
was wrongly labelled "estimate". Missing-price coverage is surfaced separately via
`knownPct = totalKnownWeight / totalRecipeWeight` → "partial".
**Why:** spice-heavy recipes with all real ingredients receipt-matched read as low
confidence even though the cost was fully grounded in receipts.
**How to apply:** confidence math may change `exactWeightPct`/`knownPct`, but must
never alter `totalCost`/`costPerServing`; there is a locked cost-invariance test in
mealCost.test.ts asserting an exact per-serving figure.

Rule 4 — free/non-purchasable ingredients (esp. cooking water) must be priced
at zero in BOTH cost engines. The web engine (mealCost.ts PANTRY_KEYWORDS) has a
free list; the api-server engine (priceLookup.ts costForIngredient) did not, so
"water" fell through to its loose substring match and got priced against rows
like "watermelon"/"coconut water" — and since recipes use large water volumes
this badly inflated total_cost on AI imports.
**Why:** the two cost paths diverged; the server lacked the client's free list.
**How to apply:** keep water/free handling in parity across both engines. Match
cooking water conservatively (temperature/state prefixes + "for…/as…" qualifiers,
stripping parentheticals) so real items survive — "coconut water", "rose water",
"water chestnut", "watercress" must stay priced. The broad substring fallback in
costForIngredient remains a latent false-match risk for other ingredients.

Display note: the cost sheet shows the recipe's own `measure` text; it only
appends the converted gram estimate "(~Ng)" for volume measures (cup), since
weight ("100g") and count ("1 pc") measures already equal the parsed qty and
would otherwise duplicate.
