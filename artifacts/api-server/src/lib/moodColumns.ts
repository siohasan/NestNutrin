import { scoreRecipe, type RecipeIngredientInput } from "./mood-score";

/**
 * The mood_* columns written onto a recipe row, mirroring exactly the shape used
 * in the package's nextjs/api-route-example.ts and scripts/backfill.ts.
 */
export type MoodColumns = {
  mood_score_100g: number;
  mood_score_serving: number;
  mood_score_100g_pct: number;
  mood_antidep: number;
  mood_serotonin: number;
  mood_dopamine: number;
  mood_matched_ratio: number;
  mood_computed_at: string;
};

/**
 * All mood_* columns set to null. Use on UPDATE paths when a recipe's
 * ingredients are explicitly cleared, so stale scores don't linger.
 */
export const EMPTY_MOOD_COLUMNS: Record<keyof MoodColumns, null> = {
  mood_score_100g: null,
  mood_score_serving: null,
  mood_score_100g_pct: null,
  mood_antidep: null,
  mood_serotonin: null,
  mood_dopamine: null,
  mood_matched_ratio: null,
  mood_computed_at: null,
};

/**
 * Score a recipe's parsed ingredients and return the mood_* columns to persist.
 * Returns null when there are no ingredients to score (caller should then leave
 * the columns untouched / null).
 *
 * Ingredients may be free-text strings (e.g. "1 cup Toor dal") or pre-parsed
 * { text, grams } objects when the gram weight is already known.
 */
export function computeMoodColumns(
  ingredients: (string | RecipeIngredientInput)[],
  servings?: number,
): MoodColumns | null {
  if (!ingredients || ingredients.length === 0) return null;

  const result = scoreRecipe({ ingredients, servings });
  const matchedRatio = result.ingredientCount
    ? result.matchedCount / result.ingredientCount
    : 0;

  return {
    mood_score_100g: result.per100g.score,
    mood_score_serving: result.perServing.score,
    mood_score_100g_pct: result.per100g.percentile,
    mood_antidep: result.per100g.A,
    mood_serotonin: result.per100g.S,
    mood_dopamine: result.per100g.D,
    mood_matched_ratio: Math.round(matchedRatio * 1000) / 1000,
    mood_computed_at: new Date().toISOString(),
  };
}
