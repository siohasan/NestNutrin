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

export function calculateTDEE(member: {
  weight_kg?: number | null;
  height_cm?: number | null;
  age?: number | null;
  gender?: string | null;
  health_goal?: string | null;
  health_conditions?: string[] | null;
}): number {
  const bmr = calcBMR(member.weight_kg || 0, member.height_cm || 0, member.age || 0, member.gender || 'male');
  if (bmr === 0) return 2000; // default fallback
  
  let tdee = Math.round(bmr * 1.4);
  
  const goal = (member.health_goal || '').toLowerCase();
  if (goal === 'weightloss' || goal === 'weight loss') tdee -= 300;
  if (goal === 'musclegain' || goal === 'muscle gain') tdee += 300;
  
  const conditions = (member.health_conditions || []).map(c => c.toLowerCase());
  if (conditions.includes('diabetic') || conditions.includes('diabetes')) tdee -= 200;
  
  return tdee;
}

interface NutritionInput {
  cal?: number;
  protein?: number;
  fiber?: number;
  sodium?: number;
  gl?: number;
}

interface RecipeInput {
  nutrition?: NutritionInput | null;
}

interface UserProfileInput {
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
