export function calcBMI(weight_kg: number, height_cm: number): number {
  if (!weight_kg || !height_cm) return 0;
  const height_m = height_cm / 100;
  return Number((weight_kg / (height_m * height_m)).toFixed(1));
}

export function getBMICategory(bmi: number): string {
  if (bmi === 0) return "Unknown";
  if (bmi < 18.5) return "Underweight";
  if (bmi < 25) return "Normal";
  if (bmi < 30) return "Overweight";
  return "Obese";
}

export function calcBMR(weight_kg: number, height_cm: number, age: number, gender: 'male' | 'female' | string): number {
  if (!weight_kg || !height_cm || !age) return 0;
  const isFemale = gender?.toLowerCase() === 'female';
  if (isFemale) {
    return Math.round(10 * weight_kg + 6.25 * height_cm - 5 * age - 161);
  }
  return Math.round(10 * weight_kg + 6.25 * height_cm - 5 * age + 5);
}

// Estimated daily energy needs (kcal) for infants and children by age & sex.
// Based on the USDA Dietary Guidelines "moderately active" Estimated Energy
// Requirement (EER) reference values. The Mifflin–St Jeor BMR model is only
// validated for adults, so anyone under 18 must use these age-appropriate
// references instead of the adult formula (which can't be computed for an
// infant at all and would otherwise fall back to the 2000 kcal adult default).
export function pediatricCalories(age: number, gender: 'male' | 'female' | string): number {
  const isFemale = gender?.toLowerCase() === 'female';
  const yr = Math.max(0, Math.floor(age)); // bucket fractional ages (e.g. 1.5 → 1)
  if (yr < 1) return 650;   // infant (0–12 months, averaged)
  if (yr === 1) return 900;
  const male: Record<number, number> = {
    2: 1000, 3: 1200, 4: 1400, 5: 1400, 6: 1600, 7: 1600, 8: 1600, 9: 1800,
    10: 1800, 11: 2000, 12: 2200, 13: 2200, 14: 2400, 15: 2600, 16: 2800, 17: 2800,
  };
  const female: Record<number, number> = {
    2: 1000, 3: 1200, 4: 1200, 5: 1200, 6: 1400, 7: 1500, 8: 1500, 9: 1600,
    10: 1600, 11: 1800, 12: 1800, 13: 2000, 14: 2000, 15: 2000, 16: 2000, 17: 2000,
  };
  const table = isFemale ? female : male;
  return table[yr] ?? (isFemale ? 2000 : 2400);
}

export function calculateTDEE(member: {
  weight_kg?: number | null;
  height_cm?: number | null;
  age?: number | null;
  gender?: string | null;
  health_goal?: string | null;
  health_conditions?: string[] | null;
}): number {
  const age = member.age || 0;
  const gender = member.gender || 'male';

  let tdee: number;
  if (age < 18) {
    // Infants & children: growth-driven, age-appropriate reference.
    tdee = pediatricCalories(age, gender);
  } else {
    const bmr = calcBMR(member.weight_kg || 0, member.height_cm || 0, age, gender);
    if (bmr === 0) return 2000; // adult with incomplete data → default fallback
    tdee = Math.round(bmr * 1.4);
  }

  // Goal & condition adjustments apply only from age 13 up (teens + adults).
  // Younger children's needs are growth-driven, so a flat ±300 is inappropriate.
  if (age >= 13) {
    const goal = (member.health_goal || '').toLowerCase();
    if (goal === 'weightloss' || goal === 'weight loss') tdee -= 300;
    if (goal === 'musclegain' || goal === 'muscle gain') tdee += 300;

    const conditions = (member.health_conditions || []).map(c => c.toLowerCase());
    if (conditions.includes('diabetic') || conditions.includes('diabetes')) tdee -= 200;
  }

  return tdee;
}

export interface NutritionInput {
  cal?: number;
  protein?: number;
  fiber?: number;
  sodium?: number;
  gl?: number;
}

interface RecipeInput {
  nutrition?: NutritionInput | null;
}

export interface UserProfileInput {
  weight_kg?: number | null;
  height_cm?: number | null;
  age?: number | null;
  gender?: string | null;
  health_goal?: string | null;
  health_conditions?: string[] | null;
}

export function scoreRecipe(recipe: RecipeInput, userProfile: UserProfileInput) {
  const n = recipe.nutrition || {};
  const cal = n.cal || 0;
  const protein = n.protein || 0;
  const fiber = n.fiber || 0;
  const sodium = n.sodium || 0;
  // Distinguish "GL not available" from a genuine GL of 0. Previously a missing
  // GL collapsed to 0 and scored a perfect 10, silently inflating the overall
  // score (e.g. Idli showing 7/10). When GL is unknown we score it neutral and
  // skip the GL-driven health/warning logic; a real GL (incl. 0) drives scoring.
  const hasGl = n.gl != null && !Number.isNaN(n.gl);
  const gl = hasGl ? (n.gl as number) : 0;

  // GL Score — neutral (5) when unavailable, otherwise driven by the real value.
  let glScore = hasGl ? 4 : 5;
  if (hasGl) {
    if (gl < 10) glScore = 10;
    else if (gl < 20) glScore = 7;
  }
  
  // Protein Score
  let proteinScore = 4;
  if (protein > 20) proteinScore = 10;
  else if (protein >= 10) proteinScore = 7;
  
  // Fiber Score
  let fiberScore = 4;
  if (fiber > 5) fiberScore = 10;
  else if (fiber >= 3) fiberScore = 7;
  
  // Satiety Score
  const satiety = (protein * 4 + fiber * 2) / Math.max(cal, 1) * 100;
  let satietyScore = 4;
  if (satiety > 20) satietyScore = 10;
  else if (satiety > 12) satietyScore = 7;
  
  // Cal Score
  const tdee = calculateTDEE(userProfile);
  const mealTarget = tdee / 3;
  const ratio = cal / mealTarget;
  let calScore = 4;
  if (ratio >= 0.8 && ratio <= 1.2) calScore = 10;
  else if (ratio >= 0.6 && ratio <= 1.4) calScore = 7;
  
  // Sodium Score
  let sodiumScore = 4;
  if (sodium < 400) sodiumScore = 10;
  else if (sodium < 600) sodiumScore = 7;
  
  // Health Score
  let healthScore = 10;
  const conditions = (userProfile.health_conditions || []).map((c: string) => c.toLowerCase());
  const isDiabetic = conditions.includes('diabetic') || conditions.includes('diabetes');
  const isHypertensive = conditions.includes('hypertension') || conditions.includes('blood pressure');
  
  if (isDiabetic && gl > 15) healthScore -= 4;
  if (isHypertensive && sodium > 500) healthScore -= 3;
  healthScore = Math.max(0, healthScore);
  
  const overall = Math.round((glScore + proteinScore + fiberScore + satietyScore + calScore + sodiumScore + healthScore) / 7);
  
  const warnings: string[] = [];
  const swaps: string[] = [];
  
  if (gl > 20) warnings.push('High glycemic load');
  if (sodium > 600) warnings.push('High sodium content');
  if (isDiabetic && gl > 15) warnings.push('Not ideal for diabetics');
  
  if (gl > 15) swaps.push('Try brown rice or millets instead');
  if (sodium > 500) swaps.push('Reduce salt, use lemon for flavour');
  
  return {
    overall,
    glScore,
    proteinScore,
    fiberScore,
    satietyScore,
    calScore,
    sodiumScore,
    healthScore,
    warnings,
    swaps
  };
}

// ---- Shared helpers for list-level health scoring (sort/filter/badges) ----

const toNumOrZero = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Which reference amount a score is computed against. */
export type ScoreBasis = '100g' | 'portion';

export interface RecipeTotalsRow {
  total_calories?: number | string | null;
  total_protein?: number | string | null;
  total_fiber?: number | string | null;
  total_sodium?: number | string | null;
  total_carbs?: number | string | null;
  total_grams?: number | string | null;
  gl?: number | string | null;
  servings?: number | string | null;
}

/**
 * Derive a ScoreNutrition from a recipe's stored totals for the requested basis:
 *  - 'portion' divides the totals by servings (per-serving values)
 *  - '100g'    scales the totals to a 100g reference using total_grams
 * Mirrors the inline logic used by the detail cards so list-level scoring stays
 * in lockstep. Returns null when calories are absent, or — for '100g' — when the
 * dish weight (total_grams) is unknown.
 */
export function nutritionFromTotals(
  row: RecipeTotalsRow,
  basis: ScoreBasis = 'portion',
): NutritionInput | null {
  const cal = toNumOrZero(row.total_calories);
  if (cal <= 0) return null;
  // GL: prefer a stored total GL, else estimate from carbs (~half are glycemic).
  const glTotal = row.gl != null ? toNumOrZero(row.gl) : toNumOrZero(row.total_carbs) / 2;
  if (basis === '100g') {
    const grams = toNumOrZero(row.total_grams);
    if (grams <= 0) return null;
    const f = 100 / grams;
    return {
      cal: cal * f,
      protein: toNumOrZero(row.total_protein) * f,
      fiber: toNumOrZero(row.total_fiber) * f,
      sodium: toNumOrZero(row.total_sodium) * f,
      gl: glTotal * f,
    };
  }
  const servings = Math.max(1, toNumOrZero(row.servings) || 1);
  return {
    cal: cal / servings,
    protein: toNumOrZero(row.total_protein) / servings,
    fiber: toNumOrZero(row.total_fiber) / servings,
    sodium: toNumOrZero(row.total_sodium) / servings,
    gl: glTotal / servings,
  };
}

/** Back-compat: per-serving nutrition from a recipe's stored totals. */
export function perServingNutrition(row: RecipeTotalsRow): NutritionInput | null {
  return nutritionFromTotals(row, 'portion');
}

/** Per-serving nutrition object (as carried on master recipes) plus the extra
 *  fields needed to rescale it to a 100g reference. */
export interface ServingNutrition extends NutritionInput {
  cal_per_100g?: number | null;
  total_grams?: number | null;
}

/**
 * Master-recipe nutrition (per-serving values plus total_grams/cal_per_100g) →
 * ScoreNutrition for the requested basis. '100g' scales the per-serving values by
 * 100/total_grams (preferring the stored cal_per_100g for calories). Returns null
 * when calories are absent, or — for '100g' — when total_grams is unknown.
 */
export function nutritionFromServing(
  n: ServingNutrition | null | undefined,
  basis: ScoreBasis = 'portion',
): NutritionInput | null {
  if (!n) return null;
  const cal = toNumOrZero(n.cal);
  if (cal <= 0) return null;
  if (basis === '100g') {
    const grams = toNumOrZero(n.total_grams);
    if (grams <= 0) return null;
    const f = 100 / grams;
    return {
      cal: n.cal_per_100g != null ? toNumOrZero(n.cal_per_100g) : cal * f,
      protein: toNumOrZero(n.protein) * f,
      fiber: toNumOrZero(n.fiber) * f,
      sodium: toNumOrZero(n.sodium) * f,
      gl: n.gl != null ? toNumOrZero(n.gl) * f : undefined,
    };
  }
  return {
    cal,
    protein: toNumOrZero(n.protein),
    fiber: toNumOrZero(n.fiber),
    sodium: toNumOrZero(n.sodium),
    gl: n.gl != null ? toNumOrZero(n.gl) : undefined,
  };
}

/**
 * Personalized health overall (0-10) for list sort/filter/badges. Returns null
 * when there is no usable nutrition or no user profile, so callers can sort such
 * recipes last and hide them when a health filter is active.
 */
export function healthOverall(
  nutrition: NutritionInput | null | undefined,
  profile: UserProfileInput | null | undefined,
): number | null {
  if (!nutrition || !nutrition.cal || !profile) return null;
  return scoreRecipe({ nutrition }, profile).overall;
}
