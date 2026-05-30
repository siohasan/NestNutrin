---
name: Planner per-person portioning model
description: How the meal planner sizes per-person grams, displayed kcal, and cost to each member's calorie target.
---

The planner sizes portions to MEET each person's required calories for a meal
plus a deliberate buffer — cook ~10% extra, never less.

Shape of the model (planner.tsx):
- `PORTION_BUFFER` (1.1): always provide target + 10%.
- `MAX_PORTION_FACTOR` (3): upper bound on scaling so a calorie-light dish
  doesn't demand an absurd portion/cost; the family simply undershoots for
  unusually light dishes instead of showing silly numbers.
- `REF_SERVING_GRAMS`: nominal per-meal-type single serving (Breakfast 250,
  Lunch 350, Snack 100, Dinner 300) — the weight anchor for grams.
- `gramsForMember(memTdee, mealType, mealKcal)`: the ONE source of per-member
  grams. Used by BOTH the day card and the WhatsApp share text — keep them on
  this helper so they never drift.
- `portionFactorFor(mealType, mealKcal)`: scales the whole slot toward the
  average member's target+buffer, capped. Drives displayed kcal, the day-kcal
  total, AND cost (`cost.costPerServing * portionFactor * mult * householdSize`).

**Why:** grams, displayed calories, and cost must all express the SAME buffered,
capped per-calorie-target math. Earlier they diverged — grams scaled up to a 2×
cap while the cost/kcal factor only scaled DOWN (min(1, …)) — so a low-density
dish (e.g. lasagna) flat-lined at the gram cap and under-provided calories.

**How to apply:** any change to how portions/cost track calories must touch
`portionFactorFor` (avg, for kcal+cost) and `gramsForMember` (per-member, for
grams) together, and keep both using PORTION_BUFFER + MAX_PORTION_FACTOR.
Combined dishes already sum component kcal/cost (getMealKcal/getMealCost), so
adding a dish dynamically recomputes everything automatically.
