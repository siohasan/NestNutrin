import type { HappinessIngredient, PrecursorTotals } from "./types";

const num = (v: number | null | undefined): number =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

/**
 * Sum per-serving precursor totals across all ingredients.
 *
 * Mood signals depend on the absolute amount of precursor that reaches the
 * brain, so everything is computed per serving: Σ(per100g × grams / 100) / servings.
 */
export function sumPrecursors(
  ingredients: HappinessIngredient[],
  servings = 1,
): PrecursorTotals {
  const s = Math.max(1, servings || 1);

  let trp = 0, tyr = 0, phe = 0, leu = 0, ile = 0, val = 0;
  let b6 = 0, mg = 0, omega3 = 0;

  for (const ing of ingredients) {
    const factor = num(ing.grams) / 100;
    trp += num(ing.tryptophan_mg_per_100g) * factor;
    tyr += num(ing.tyrosine_mg_per_100g) * factor;
    phe += num(ing.phenylalanine_mg_per_100g) * factor;
    leu += num(ing.leucine_mg_per_100g) * factor;
    ile += num(ing.isoleucine_mg_per_100g) * factor;
    val += num(ing.valine_mg_per_100g) * factor;
    b6 += num(ing.b6_mg_per_100g) * factor;
    mg += num(ing.magnesium_mg_per_100g) * factor;
    // Omega-3: marine forms (EPA/DHA) count fully; plant ALA at 10% conversion.
    omega3 +=
      (num(ing.epa_mg_per_100g) + num(ing.dha_mg_per_100g) + 0.1 * num(ing.ala_mg_per_100g)) *
      factor;
  }

  const trp_mg = trp / s;
  const tyr_mg = tyr / s;
  const phe_mg = phe / s;
  const leu_mg = leu / s;
  const ile_mg = ile / s;
  const val_mg = val / s;

  const lnaa_total_mg = phe_mg + tyr_mg + leu_mg + ile_mg + val_mg;
  const trp_to_lnaa = lnaa_total_mg > 0 ? trp_mg / lnaa_total_mg : 0;

  // Phenylalanine converts to tyrosine at ~50% downstream.
  const dopamine_precursor_mg = tyr_mg + 0.5 * phe_mg;

  return {
    trp_mg,
    tyr_mg,
    phe_mg,
    leu_mg,
    ile_mg,
    val_mg,
    b6_mg: b6 / s,
    magnesium_mg: mg / s,
    omega3_mg: omega3 / s,
    dopamine_precursor_mg,
    trp_to_lnaa,
  };
}

/**
 * Insulin-mediated carb gate. Carbs trigger insulin, which clears competing
 * LNAAs from the bloodstream and lets tryptophan cross the blood-brain barrier
 * more freely. High carbs + relatively low protein = wide-open gate.
 */
export function carbGate(serving_carbs_g: number, serving_protein_g: number): number {
  const carbs = num(serving_carbs_g);
  const protein = num(serving_protein_g);
  // protein/carbs ratio; when carbs are ~0 treat the gate as closed.
  const carb_protein_ratio = carbs > 0 ? protein / carbs : Number.POSITIVE_INFINITY;

  if (carbs >= 25 && carb_protein_ratio < 0.4) return 1.0; // open
  if (carbs >= 15 && carb_protein_ratio < 0.6) return 0.75; // partial
  return 0.5; // closed
}
