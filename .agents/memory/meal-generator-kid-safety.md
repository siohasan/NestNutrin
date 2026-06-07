---
name: Meal generator infant/toddler safety
description: Age-safety invariants for the 7-day meal-plan generator (mealGenerate.ts) — never serve adult dishes to babies.
---

# Infant/Toddler age-safety in the meal-plan generator

The 7-day generator (`artifacts/api-server/src/routes/mealGenerate.ts`) builds a
family plan (`buildWeekPlan`) and one plan per household member
(`buildMemberWeekPlan`). It supports a "per person" mode where each member can
override diet/cuisine/goal via a `members:[{id,name,diet,culture,goal}]` payload.

**Hard invariant: infants (age < 1) and toddlers (age <= 3) must never be served
an adult dish, no matter what override or diet/culture combo is requested.**

**Why:** the per-person override flow lets a user (or a stored adult goal like
"Fat-loss") otherwise leak adult meals into a baby's plan. A code-review caught a
fallback in `buildMemberWeekPlan` that, when no age-safe meal matched a
slot+diet+culture, broadened the catalog pool to ALL `base` meals (adult dishes
included), sorted by kcal — i.e. it would feed a baby low-calorie *adult* food.

**How to apply / the two enforcement points:**
1. Goal precedence is computed in the route, age-FIRST: `ageBabyGoal` derived
   purely from age (Infant/Toddler) wins over `override.goal` > family `category`
   > stored/General. Never reorder this so an override can outrank age.
2. In `buildMemberWeekPlan`, for a baby goal the catalog `pool` fallback must stay
   age-safe: relax ONLY culture (keep diet + `mealMatchesGoal`), and if still
   empty leave the slot empty rather than fall back to `base`/adult meals. Saved
   favourites are likewise `mealMatchesGoal`-filtered for baby goals before being
   prioritised. An empty slot is acceptable; an adult dish is not.
