// HappinessScore v1 — type definitions.
// Mood scoring derived from amino-acid precursor content + supporting cofactors.
// All precursor values are expressed in milligrams (mg) per 100g of the ingredient.

export type MoodTarget = "calming" | "energizing" | "balanced";

export type MoodSubScoreKey = "serotonin" | "dopamine" | "calm" | "brain_support";

export type MoodLabel =
  | "Comforting"
  | "Energizing"
  | "Calming"
  | "Brain-supportive"
  | "Balanced"
  | "Neutral";

/** Per-100g precursor nutrients (mg). All optional — missing values count as 0. */
export interface PrecursorNutrients {
  tryptophan_mg_per_100g?: number | null;
  tyrosine_mg_per_100g?: number | null;
  phenylalanine_mg_per_100g?: number | null;
  leucine_mg_per_100g?: number | null;
  isoleucine_mg_per_100g?: number | null;
  valine_mg_per_100g?: number | null;
  b6_mg_per_100g?: number | null;
  magnesium_mg_per_100g?: number | null;
  ala_mg_per_100g?: number | null;
  epa_mg_per_100g?: number | null;
  dha_mg_per_100g?: number | null;
}

/** A single ingredient contributing to a recipe, with its gram weight in the recipe. */
export interface HappinessIngredient extends PrecursorNutrients {
  grams: number;
}

/** Per-serving precursor totals (mg) plus the derived composites used by the scorer. */
export interface PrecursorTotals {
  trp_mg: number;
  tyr_mg: number;
  phe_mg: number;
  leu_mg: number;
  ile_mg: number;
  val_mg: number;
  b6_mg: number;
  magnesium_mg: number;
  omega3_mg: number; // EPA + DHA + 0.10 × ALA (plant→marine conversion discount)
  dopamine_precursor_mg: number; // tyrosine + 0.5 × phenylalanine
  trp_to_lnaa: number; // tryptophan / Σ(LNAAs)
}

export interface MoodSubScores {
  serotonin: number;
  dopamine: number;
  calm: number;
  brain_support: number;
}

export interface HappinessScoreInput {
  /** Ingredients with their TOTAL gram weights across the whole recipe. */
  ingredients: HappinessIngredient[];
  /** Number of servings the recipe yields; totals are divided by this. */
  servings?: number;
  /** Carbohydrate grams PER SERVING (for the insulin/carb gate). */
  serving_carbs_g: number;
  /** Protein grams PER SERVING (for the insulin/carb gate). */
  serving_protein_g: number;
  /** Mood preset; defaults to "balanced". */
  mood?: MoodTarget;
}

export interface HappinessScoreResult {
  overall: number; // 0–10 integer
  mood: MoodTarget;
  label: MoodLabel;
  subScores: MoodSubScores; // rounded for display
  topPrecursors: { label: string; value: number }[]; // strongest 2 contributors
  disclaimer: string;
}
