/**
 * Public API — score a recipe from free-text ingredients (or pre-resolved codes).
 *
 * Typical use (NestNutrin):
 *   import { scoreRecipe } from "@/lib/mood-score";
 *   const result = scoreRecipe({
 *     ingredients: ["Toor dal 1 cup", "Spinach 80g", "2 tbsp Ghee", ...],
 *     servings: 4,
 *   });
 *   // store result.per100g.score etc. on the recipe row
 */
import {
  resolveIngredient,
  BY_CODE,
  Food,
} from "./resolver";
import {
  scaleFood,
  sumVectors,
  reAmount,
  scoreVector,
  scoreToTen_percentile,
  scoreToTen_fixed,
  trpLnaaPublic,
  topContributors,
  Contributor,
  NutrientVector,
} from "./scorer";

export interface RecipeIngredientInput {
  /** Free text, e.g. "Toor dal 1 cup" or "500 grams Chicken". */
  text?: string;
  /** Or supply a known food code + grams directly to skip resolution. */
  code?: string;
  grams?: number;
}

export interface ScoreRecipeInput {
  ingredients: (string | RecipeIngredientInput)[];
  servings?: number; // default 4
  /** "avg" (default), "m", or "w" — which RDA basis to score against. */
  sex?: "m" | "w" | "avg";
}

export interface ResolvedLine {
  raw: string;
  matchedName: string | null;
  code: string | null;
  grams: number;
  confidence: number;
  hasNutrient: boolean;
}

export interface ScoreBlock {
  /** 1-10, percentile vs the 558-food database (recommended headline). */
  score: number;
  percentile: number;
  /** 1-10, fixed scale (0 -> 1, 45 -> 10). */
  scoreFixed: number;
  /** raw density 0-~48. */
  M: number;
  A: number; // antidepressant-nutrient sub-score 0-100
  S: number; // serotonin sub-score 0-100
  D: number; // dopamine sub-score 0-100
}

export interface ScoreRecipeResult {
  per100g: ScoreBlock;      // portion-fair — use this as the searchable/sortable field
  perServing: ScoreBlock;   // depends on servings
  dishGrams: number;
  servings: number;
  servingGrams: number;
  matchedCount: number;
  ingredientCount: number;
  trpLnaaRatio: number;
  contributors: Contributor[]; // top nutrients driving the per-100g score
  contributorsServing: Contributor[]; // top nutrients driving the per-serving score
  lines: ResolvedLine[];    // audit: what each ingredient resolved to
}

function block(nv: NutrientVector): ScoreBlock {
  const sv = scoreVector(nv, "avg");
  const pct = scoreToTen_percentile(sv.M);
  return {
    score: pct.score,
    percentile: pct.percentile,
    scoreFixed: scoreToTen_fixed(sv.M),
    M: Math.round(sv.M * 10) / 10,
    A: Math.round(sv.A),
    S: Math.round(sv.S),
    D: Math.round(sv.D),
  };
}

interface ResolvedBatch {
  lines: ResolvedLine[];
  /** summed nutrient vector across all matched ingredients */
  total: NutrientVector;
  /** total grams of matched ingredients */
  gramsTotal: number;
  /** number of matched (scorable) ingredients */
  matchedCount: number;
}

/** Resolve a list of ingredients into a summed nutrient vector + audit lines. */
function resolveBatch(ingredients: (string | RecipeIngredientInput)[]): ResolvedBatch {
  const lines: ResolvedLine[] = [];
  const vectors: NutrientVector[] = [];
  let gramsTotal = 0;

  for (const item of ingredients) {
    let code: string | null = null;
    let grams = 0;
    let raw = "";
    let matchedName: string | null = null;
    let confidence = 0;

    if (typeof item === "string") {
      const r = resolveIngredient(item);
      raw = r.raw; code = r.code; grams = r.grams;
      matchedName = r.food?.name ?? null; confidence = r.confidence;
    } else if (item.code) {
      code = item.code; grams = item.grams ?? 0; raw = `${item.code} ${grams}g`;
      matchedName = BY_CODE[item.code]?.name ?? null; confidence = 1;
    } else if (item.text) {
      const r = resolveIngredient(item.text);
      raw = r.raw; code = r.code; grams = item.grams ?? r.grams;
      matchedName = r.food?.name ?? null; confidence = r.confidence;
    }

    const food: Food | null = code ? BY_CODE[code] ?? null : null;
    const hasNutrient = !!food;
    if (hasNutrient && grams > 0) {
      vectors.push(scaleFood(food as Food, grams));
      gramsTotal += grams;
    }
    lines.push({ raw, matchedName, code, grams, confidence, hasNutrient });
  }

  return { lines, total: sumVectors(vectors), gramsTotal, matchedCount: vectors.length };
}

export function scoreRecipe(input: ScoreRecipeInput): ScoreRecipeResult {
  const servings = Math.max(1, input.servings ?? 4);
  const { lines, total, gramsTotal, matchedCount } = resolveBatch(input.ingredients);

  const nv100 = reAmount(total, gramsTotal, 100);
  const servingGrams = gramsTotal / servings;
  const nvServ = reAmount(total, gramsTotal, servingGrams);

  return {
    per100g: block(nv100),
    perServing: block(nvServ),
    dishGrams: Math.round(gramsTotal),
    servings,
    servingGrams: Math.round(servingGrams),
    matchedCount,
    ingredientCount: lines.length,
    trpLnaaRatio: Math.round(trpLnaaPublic(total) * 1000) / 1000,
    contributors: topContributors(nv100, 6),
    contributorsServing: topContributors(nvServ, 6),
    lines,
  };
}

// ──────────────────────────── Whole-meal scoring ────────────────────────────
// A "meal" is a plate of several dishes eaten together at real portions
// (e.g. rice 300 g + sambar 150 g + fish fry 80 g). Each dish's nutrient
// density is scaled to the grams actually eaten, summed into one plate vector,
// then scored with the exact same engine as a single dish.

export interface MealDishInput {
  /** Display name of the dish (for the UI). */
  name?: string;
  /** The dish's ingredient lines (free text or pre-resolved codes). */
  ingredients: (string | RecipeIngredientInput)[];
  /** Grams of this dish actually eaten on the plate. */
  grams: number;
}

export interface ScoreMealInput {
  dishes: MealDishInput[];
}

export interface MealDishResult {
  name: string;
  /** grams eaten of this dish */
  grams: number;
  /** total grams of the source recipe (sum of its ingredient grams) */
  dishGrams: number;
  matchedCount: number;
  ingredientCount: number;
  /** this dish's own mood score (per-100g, portion-fair) */
  score: number;
  /** true when the dish resolved to matched ingredients (scorable); note a
   *  dish only contributes to the plate when its eaten grams are also > 0 */
  hasData: boolean;
}

export interface ScoreMealResult {
  per100g: ScoreBlock;     // density of the whole plate
  perServing: ScoreBlock;  // the whole plate as eaten (one person's plate)
  plateGrams: number;      // total grams eaten across all dishes
  dishCount: number;
  matchedDishCount: number;
  contributors: Contributor[];        // top nutrients driving the per-100g score
  contributorsServing: Contributor[]; // top nutrients driving the whole-plate score
  dishes: MealDishResult[];
}

export function scoreMeal(input: ScoreMealInput): ScoreMealResult {
  const contributions: NutrientVector[] = [];
  const dishes: MealDishResult[] = [];
  let plateGrams = 0;
  let matchedDishCount = 0;

  for (const dish of input.dishes) {
    const batch = resolveBatch(dish.ingredients);
    const eaten = Math.max(0, dish.grams || 0);
    const hasData = batch.matchedCount > 0 && batch.gramsTotal > 0;

    if (hasData && eaten > 0) {
      // contribution of `eaten` grams of this dish = its density * eaten grams
      contributions.push(reAmount(batch.total, batch.gramsTotal, eaten));
      plateGrams += eaten;
      matchedDishCount++;
    }

    const dish100 = reAmount(batch.total, batch.gramsTotal, 100);
    dishes.push({
      name: dish.name ?? "",
      grams: Math.round(eaten),
      dishGrams: Math.round(batch.gramsTotal),
      matchedCount: batch.matchedCount,
      ingredientCount: batch.lines.length,
      score: hasData ? block(dish100).score : 0,
      hasData,
    });
  }

  const plateTotal = sumVectors(contributions);
  const nv100 = reAmount(plateTotal, plateGrams, 100);

  return {
    per100g: block(nv100),
    perServing: block(plateTotal),
    plateGrams: Math.round(plateGrams),
    dishCount: input.dishes.length,
    matchedDishCount,
    contributors: topContributors(nv100, 6),
    contributorsServing: topContributors(plateTotal, 6),
    dishes,
  };
}
