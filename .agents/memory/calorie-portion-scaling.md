---
name: Calorie portion-factor scaling (Home vs Planner)
description: Displayed per-meal kcal is portion-scaled to family TDEE; the formula is duplicated in two pages and must be kept in sync.
---

Displayed per-meal kcal in NestNutrin is NOT the recipe's raw per-serving value. It is the base kcal scaled by a portion factor so a slot meets the family's per-person calorie target:

`avgTarget = (familyTdee / householdSize) * (mealSplitPct[mealType] / 100)`
`portionFactor = min((avgTarget * 1.1) / mealKcal, 3)`  (1.1 = cook buffer, 3 = cap)

Inputs: `familyTdee` = Σ `calculateTDEE(member)` over household members; `householdSize` = member count (denominator must match the members summed); `mealSplitPct` is read from localStorage key `nn_mealSplitPct` (default Breakfast 25 / Lunch 35 / Snack 10 / Dinner 30, only accepted if it sums to 100).

**Why:** Home's "Today's Summary" once showed raw base kcal (~960/person) while the Planner showed scaled values (~1911/person) for the same day — same meals, very different numbers, which read as a bug.

**How to apply:** This formula and the `nn_mealSplitPct` defaults are duplicated in `pages/home.tsx` and `pages/planner.tsx` with no shared helper. Any change to the buffer, cap, split defaults, or TDEE derivation must be mirrored in BOTH pages or the two screens will silently diverge again. If you touch it more than once, consider extracting a shared helper first.
