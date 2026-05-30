---
name: Ingredient gram parsing for grocery list
description: How recipe ingredient strings become grams for the provision/grocery "cart", and the plural/herb pitfalls that inflate spice quantities.
---

`parseIngredient` (artifacts/api-server/src/lib/nutritionCompute.ts) turns each
recipe ingredient string into grams. The grocery/provision list
(artifacts/api-server/src/routes/provision.ts) aggregates those grams across the
plan (× householdSize / recipe.servings), then `toDisplay` picks the unit:
<100g → grams, else → kg (rounded up to 0.05). So an over-counted spice shows up
as absurd kilograms (e.g. "0.85 kg bay leaves", "2.25 kg cloves").

**Two recurring failure modes — both make light items fall back to 60g/piece:**
1. **Plurals miss singular `\b...\b` overrides.** Recipe strings are usually
   plural ("2 Bay leaves", "4 Cloves", "6 Dry Red Chillies"). A pattern like
   `\bbay leaf\b` / `\bclove\b` / `\bchilli\b` does NOT match the plural
   ("leaves"/"cloves"/"chillies"), so PIECE_OVERRIDES is skipped and the item
   gets the generic 60g per piece. **Every PIECE_OVERRIDES regex must match
   singular AND plural.** Test new produce both ways.
2. **Leafy herbs measured by volume.** Generic UNIT_TO_GRAMS has cup=240g, but a
   loose cup of mint/coriander leaves is ~20g and a single leaf <1g. LEAFY_HERB_RE
   re-weighs mint/coriander/curry/etc. leaves for cup/tbsp/tsp/pc after the piece
   override.

**Why:** grams resolve from the RAW (pre-canonicalize) name, so the
singularize logic in provision.ts does NOT help here — the fix must live in
parseIngredient's regexes.

**How to apply:** when grocery quantities look wrong, query the real recipe
strings from Supabase `recipes.ingredients` (don't guess phrasing), then unit-test
parseIngredient with a temp vitest file (`pnpm --filter @workspace/api-server exec
vitest run <file>`). No tsx/ts-node available; use vitest or esbuild for TS.
Note "X cloves Garlic" is garlic (clove = a UNIT, ~4g) while bare "X Cloves
(Laung)" is the clove spice (~1g/pc) — keep both correct.
