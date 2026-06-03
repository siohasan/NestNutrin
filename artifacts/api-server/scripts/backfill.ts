/**
 * One-time backfill — score every existing recipe in the static `recipes`
 * catalogue and write the mood_* columns.
 *
 * Run with (from the repo root):
 *   npx tsx artifacts/api-server/scripts/backfill.ts
 *
 * Env required (already present as Replit secrets):
 *   VITE_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY
 *
 * This is the package's scripts/backfill.ts, with only two changes for this app:
 *   - import path points at the copied engine (src/lib/mood-score)
 *   - SUPABASE_URL falls back to VITE_SUPABASE_URL (this app's secret name)
 * Processes in batches so it scales to the full recipe set (and beyond).
 */
import { createClient } from "@supabase/supabase-js";
import { scoreRecipe } from "../src/lib/mood-score/index";

const supabase = createClient(
  (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL)!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

const BATCH = 200;

async function run() {
  let from = 0;
  let total = 0;
  for (;;) {
    const { data, error } = await supabase
      .from("recipes")
      .select("id, name, servings, ingredients")
      .order("id", { ascending: true })
      .range(from, from + BATCH - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;

    const updates = data.map((recipe) => {
      const ingredients: string[] = Array.isArray(recipe.ingredients)
        ? recipe.ingredients
        : JSON.parse(recipe.ingredients ?? "[]");
      const servings = Number(recipe.servings) > 0 ? Number(recipe.servings) : 4;
      const r = scoreRecipe({ ingredients, servings });
      const matchedRatio = r.ingredientCount ? r.matchedCount / r.ingredientCount : 0;
      return {
        id: recipe.id,
        // recipes.name is NOT NULL in this app, so the upsert's insert-path
        // needs it present even though every id already exists (update path).
        name: recipe.name,
        mood_score_100g: r.per100g.score,
        mood_score_serving: r.perServing.score,
        mood_score_100g_pct: r.per100g.percentile,
        mood_antidep: r.per100g.A,
        mood_serotonin: r.per100g.S,
        mood_dopamine: r.per100g.D,
        mood_matched_ratio: Math.round(matchedRatio * 1000) / 1000,
        mood_computed_at: new Date().toISOString(),
      };
    });

    const { error: upErr } = await supabase
      .from("recipes")
      .upsert(updates, { onConflict: "id" });
    if (upErr) throw upErr;

    total += data.length;
    from += BATCH;
    console.log(`scored ${total} recipes…`);
    if (data.length < BATCH) break;
  }
  console.log(`Done. ${total} recipes scored.`);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
