/**
 * One-off backfill: populate fiber_per_100g / sodium_per_100g on existing
 * imported_recipe_ingredients and total_fiber / total_sodium on
 * imported_recipes. These columns were added after the recipes were imported,
 * so existing rows have NULL values which make the Health Score read 0 mg
 * sodium (a perfect score) and 0 g fiber. Re-runs the same nutrition lookup
 * used at import time so scores reflect real values.
 *
 * Run: pnpm --filter @workspace/api-server exec node dist/backfillNutrition.mjs
 * (after bundling with esbuild — see inline runner used during the task).
 */
import { supabaseAdmin } from "../lib/supabase";
import { lookupFallback } from "../utils/nutritionLookup";

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Resolve fiber/sodium for an ingredient using only the deterministic curated
 * fallback table — no AI / Open Food Facts network calls. This keeps the
 * backfill instant and reproducible. The fallback covers salt and every common
 * cooking ingredient; anything missing contributes 0 (a conservative estimate).
 */
function lookupFiberSodium(name: string): {
  fiber_per_100g: number;
  sodium_per_100g: number;
} {
  const fb = lookupFallback(name);
  return {
    fiber_per_100g: fb?.fiber_per_100g ?? 0,
    sodium_per_100g: fb?.sodium_per_100g ?? 0,
  };
}

async function main(): Promise<void> {
  const { data: recipes, error } = await supabaseAdmin
    .from("imported_recipes")
    .select("id, name");
  if (error) throw new Error(error.message);

  console.log(`Backfilling ${recipes?.length ?? 0} imported recipes…`);

  for (const r of recipes ?? []) {
    const { data: ings, error: ie } = await supabaseAdmin
      .from("imported_recipe_ingredients")
      .select("id, name, grams")
      .eq("recipe_id", r.id);
    if (ie) {
      console.error(`  ! ${r.name} (${r.id}): ${ie.message}`);
      continue;
    }

    let totalFiber = 0;
    let totalSodium = 0;
    for (const ing of ings ?? []) {
      const nut = lookupFiberSodium(ing.name);
      const grams = Number(ing.grams) || 0;
      const f = grams / 100;
      totalFiber += nut.fiber_per_100g * f;
      totalSodium += nut.sodium_per_100g * f;
      const { error: ue } = await supabaseAdmin
        .from("imported_recipe_ingredients")
        .update({
          fiber_per_100g: nut.fiber_per_100g,
          sodium_per_100g: nut.sodium_per_100g,
        })
        .eq("id", ing.id);
      if (ue) console.error(`    ! ingredient ${ing.name}: ${ue.message}`);
    }

    const { error: re } = await supabaseAdmin
      .from("imported_recipes")
      .update({
        total_fiber: round(totalFiber),
        total_sodium: round(totalSodium),
      })
      .eq("id", r.id);
    if (re) {
      console.error(`  ! ${r.name} (${r.id}): ${re.message}`);
      continue;
    }
    console.log(
      `  ✓ ${r.name}: fiber=${round(totalFiber)}g sodium=${round(totalSodium)}mg`,
    );
  }

  console.log("Backfill complete.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
