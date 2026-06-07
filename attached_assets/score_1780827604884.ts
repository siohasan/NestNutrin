# NestNutrin · Meal Catalog + Planner — Integration Guide

This package drops the full 1,500-meal catalog, Health + **Mood (Happiness)** scores with
reasons, favourites, and an **auto meal planner** into your existing app (repo *Kitchen Master*:
Supabase + Express API + React/Capacitor PWA).

Everything is additive and prefixed `nn_`, so nothing in your current `recipes` / `meal_plans`
is overwritten. You can later fold `nn_meals` into `recipes` if you want a single table.

## Files in this package
```
supabase/migrations/20260606_nestnutrin_meal_catalog.sql   → DB tables, RLS, indexes, view
scripts/import_meals.mjs                                    → seed the catalog into Supabase
data/nestnutrin_meals_full.json                            → the 1,500 meals (source data)
api-server/src/routes/meal-catalog.routes.ts               → catalog + favourites + planner API
kitchen-master/src/pages/MealCatalog.tsx                   → browse → recipe card (scores+why)
kitchen-master/src/pages/MealPlanner.tsx                   → auto planner + grocery list + save
```

## 1 · Database  (≈2 min)
Copy the migration into your repo and apply it:
```
cp supabase/migrations/20260606_nestnutrin_meal_catalog.sql  <repo>/supabase/migrations/
supabase db push          # or run the SQL in the Supabase SQL editor
```
Creates `nn_meals`, `nn_meal_ingredients`, `nn_favourites`, RLS (catalog public-read,
favourites per-user) and the `nn_meal_cards` view.

## 2 · Seed the catalog  (≈1 min)
```
cp -r data scripts <repo>/api-server/        # or anywhere with node + @supabase/supabase-js
cd <repo>/api-server
SUPABASE_URL=https://xxxx.supabase.co \
SUPABASE_SERVICE_KEY=<service_role_key> \
node scripts/import_meals.mjs ./data/nestnutrin_meals_full.json
```
Upserts 1,500 meals + ~6,000 ingredient rows. Re-runnable (idempotent on meal id).

## 3 · Backend route
```
cp api-server/src/routes/meal-catalog.routes.ts  <repo>/artifacts/api-server/src/routes/
```
Fix the one import to your Supabase client, then register it (next to your other routes):
```ts
import { mealCatalogRouter } from './routes/meal-catalog.routes';
app.use('/api/catalog', mealCatalogRouter);   // protect with your existing auth middleware
```
Endpoints:
| Method | Path | Purpose |
|---|---|---|
| GET | /api/catalog/categories | category list + counts |
| GET | /api/catalog/meals?category&group&type&q&sort | browse / search / sort |
| GET | /api/catalog/meals/:id | full recipe card + ingredients |
| GET/POST/DELETE | /api/catalog/favourites[/:id] | the ♥ per user |
| POST | /api/catalog/planner/generate | auto-build a 1–7 day plan |

## 4 · Frontend pages
```
cp kitchen-master/src/pages/MealCatalog.tsx  <repo>/artifacts/kitchen-master/src/pages/
cp kitchen-master/src/pages/MealPlanner.tsx  <repo>/artifacts/kitchen-master/src/pages/
```
Add routes + a bottom-tab/menu entry (you already have a **Planner** tab — point it here, and
add the catalog under **Recipes**):
```tsx
<Route path="/recipes/catalog" element={<MealCatalog />} />
<Route path="/planner"        element={<MealPlanner />} />
```
Set `VITE_API_BASE` (e.g. `/api`) in your env. The pages read the Supabase session token from
`window.supabase` for favourites/save — adjust `authHeaders()` to however you expose the session.

## How it maps to your existing app
- **Recipe card** — `nn_meals` already carries Cal/serving, Cal/100g, Protein and Cost in your
  base currency, exactly what your recipe cards show. Swap the seeded ₹ for your **Price Book**
  values to make costs live per user currency.
- **Recipes-tab filters** — `meal_type` and `diet_goal[]` (Veg / Non-Veg / Eggetarian / Diabetic /
  Hi-Pro Veg/NV) line up with your existing Meal-type and Diet/goal filter rows.
- **Happiness Score** — the Mood score *is* your happiness model: `mood_profile`
  (Calming / Energizing / Balanced) plus `calming/energizing/balanced` sub-scores and a
  `mood_reason`. You can replace the seeded values by running each meal’s ingredients through
  `lib/happiness-score/score.ts` and updating the rows.
- **Meal Planner** — `/planner/generate` uses your **B40 / L30 / S5 / D25** split, supports
  1–7 days, per-person + family totals, a combined grocery list, and writes one row per
  `plan_date` into **`meal_plans`** (breakfast/lunch/snack/dinner ids). Check the column names in
  the `save` block match your `meal_plans` schema and tweak if needed.
- **Favourites** — `nn_favourites` is per-user with RLS; wire it to your Community → Favourites tab.

## Honest note (so you can plan the polish)
Nutrition and scores are solid at the **meal** level. Ingredient **grams, ₹ costs and method
steps are auto-generated starting points** (price book + dish-type templates), not chef-verified
per dish. This is exactly what your **Smart Recipe import (Gemini + USDA FoodData Central)**
refines — so this seeds a complete, usable catalog that the app then sharpens over time.
The Diabetic / Fat-loss / Muscle-gain / Pregnancy categories carry “planning aid, not medical
advice” framing — keep that on the cards.

---

## 6 · Scoring engine (compute Health + Mood inside the app)
File: `kitchen-master/src/lib/nutrition/score.ts` — the same capped 0–100 logic that built the
catalog, so anything the app scores matches the seeded data.

```ts
import { scoreMeal } from '@/lib/nutrition/score';

const meal = {
  name: recipe.title,
  ingredients: recipe.ingredients.map(i => i.name),   // any number
  servingG: recipe.serving_g,
  per100: { kcal, protein, carbs, fat, fibre, iron, calcium },   // from your USDA pipeline
  gi: recipe.gi ?? null, gl: recipe.gl ?? null,
};

const s = scoreMeal(meal);                 // balanced-adult reference
// s.health.score 77 · band 'Good' · color ['#2f7a3e','#EAF6E0'] · reason '...'
// s.mood.score 65 · band 'Fair' · profile 'Balanced' · calming/energizing/balanced · reason '...'
```

**Per family member** (the real differentiator — re-anchors targets to who's eating):
```ts
const member = { goal: 'musclegain', lifeStage: 'adult', tdee: 2600 }; // from your profiles
const s = scoreMeal(meal, member);         // same engine, targets shifted for this eater
```
- `goal`: maintain | fatloss | musclegain | diabetic
- `lifeStage`: adult | child | infant | pregnancy | lactation
- `tdee`: optional, from your existing `lib/nutrition` TDEE calc

**Where to call it**
1. *On recipe import* — run `scoreMeal()` once and store `health_score / mood_score` (+ reasons) on the recipe row, so lists/sort are cheap. This is also how to **replace the seeded catalog scores** with app-native ones: loop the catalog through `scoreMeal()` and update `nn_meals`.
2. *At display time* — call `scoreMeal(meal, currentMember)` on the recipe/plate screen to show the **personalised** band for the selected family member. The band + colour render as `77 · Good`.

**Bands:** Excellent 85+ · Good 70–84 · Fair 55–69 · Go easy <55. 90+ is rare by design.
**Mood = your Happiness Score:** `profile` (Calming/Energizing/Balanced) + the three sub-scores
map straight onto `lib/happiness-score`. You can keep one engine and drop the duplicate.

Keep the "planning aid, not medical advice" framing on Diabetic / Fat-loss / Muscle-gain /
Pregnancy meals.
