---
name: Meal add-on value shape
description: The per-meal {mealtype}_addons JSON column stores mixed legacy/new value shapes; always normalise on read.
---

The meal-plan add-on columns (`breakfast_addons`, `lunch_addons`,
`snack_addons`, `dinner_addons`) are free-form JSON maps keyed by item name.

The VALUE has two shapes that coexist in stored data:
- Legacy: a bare `number` = kcal only.
- Current: an object `{ kcal, cost, emoji? }` (cost is per single serving, used
  by AI-estimated custom items from the "Create your own" flow).

**Why:** the add-on model was originally kcal-only; cost was added later for
AI-estimated custom items without a DB migration (the column already accepts
arbitrary JSON). Old saved plans still hold bare numbers.

**How to apply:** never assume a single shape. Always read through
`getAddonsFromPlan()` in planner.tsx, which normalises both into
`{ kcal, cost, emoji? }`. Sum with `addonKcalTotal` / `addonCostTotal`. Add-on
kcal and cost are treated as per-person (per serving) and multiplied by
household size for family/day totals — consistent with dish costing.
