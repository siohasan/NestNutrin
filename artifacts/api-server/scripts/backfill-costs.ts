/**
 * One-time backfill — recompute ingredient + recipe costs for every existing
 * imported_recipe using the current price book and the fixed costForIngredient
 * (cooking water is now free, so older inflated/zero totals get corrected).
 *
 * Run from the repo root:
 *   npx tsx artifacts/api-server/scripts/backfill-costs.ts --dry   # preview
 *   npx tsx artifacts/api-server/scripts/backfill-costs.ts         # apply
 *
 * Env required (already present as Replit secrets):
 *   VITE_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY
 *
 * Only touches cost columns (ingredient cost/cost_unmatched + recipe
 * total_cost/cost_per_100g/currency). Nutrition and mood columns are left
 * untouched. Costs are normalized to INR exactly like enrich() in imports.ts.
 */
import { createClient } from "@supabase/supabase-js";
import { getPriceBookMap, costForIngredient, type PriceRow } from "../src/utils/priceLookup";

const supabase = createClient(
  (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL)!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

const DRY = process.argv.includes("--dry");

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

async function run() {
  const { data: recipes, error } = await supabase
    .from("imported_recipes")
    .select("id, user_id, name, total_cost, currency")
    .order("id", { ascending: true });
  if (error) throw error;
  if (!recipes || recipes.length === 0) {
    console.log("No imported recipes found.");
    return;
  }

  // Cache the price book per user so we build it once per owner.
  const bookByUser = new Map<string, Map<string, PriceRow>>();
  async function bookFor(userId: string) {
    let b = bookByUser.get(userId);
    if (!b) {
      b = await getPriceBookMap(userId);
      bookByUser.set(userId, b);
    }
    return b;
  }

  let changed = 0;
  for (const r of recipes) {
    const book = await bookFor(r.user_id);
    const { data: ings, error: ingErr } = await supabase
      .from("imported_recipe_ingredients")
      .select("id, name, grams, cost")
      .eq("recipe_id", r.id);
    if (ingErr) throw ingErr;
    if (!ings || ings.length === 0) continue;

    let totalGrams = 0;
    let totalCost = 0;
    let anyCost = false;
    const ingUpdates: { id: string; cost: number | null; cost_unmatched: boolean }[] = [];
    for (const ing of ings) {
      const grams = Number(ing.grams) || 0;
      totalGrams += grams;
      const c = costForIngredient(ing.name, grams, book);
      if (c.cost != null) {
        totalCost += c.cost;
        anyCost = true;
      }
      ingUpdates.push({
        // Persist the raw (unrounded) per-ingredient cost, exactly like enrich()
        // in imports.ts, so breakdown rows sum to the header without drift.
        id: ing.id,
        cost: c.cost,
        cost_unmatched: !c.matched,
      });
    }
    const newTotal = anyCost ? round(totalCost) : null;
    const newPer100 = anyCost && totalGrams > 0 ? round(totalCost / (totalGrams / 100)) : null;

    const before = r.total_cost;
    console.log(
      `${DRY ? "[dry] " : ""}${r.name}: ${before} ${r.currency} -> ${newTotal} INR (per100g ${newPer100})`,
    );

    if (DRY) continue;

    for (const u of ingUpdates) {
      const { error: uErr } = await supabase
        .from("imported_recipe_ingredients")
        .update({ cost: u.cost, cost_unmatched: u.cost_unmatched })
        .eq("id", u.id);
      if (uErr) throw uErr;
    }
    const { error: rErr } = await supabase
      .from("imported_recipes")
      .update({ total_cost: newTotal, cost_per_100g: newPer100, currency: "INR" })
      .eq("id", r.id);
    if (rErr) throw rErr;
    changed++;
  }

  console.log(DRY ? "Dry run complete (no writes)." : `Done. ${changed} recipes updated.`);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
