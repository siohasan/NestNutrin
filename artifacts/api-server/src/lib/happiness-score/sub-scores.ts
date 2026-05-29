import type { MoodSubScores, PrecursorTotals } from "./types";

export const clamp = (v: number, min = 0, max = 10): number =>
  Math.min(max, Math.max(min, v));

/**
 * The four mood sub-scores (raw floats, each clamped to 0–10).
 * Keep the raw floats for the weighted overall; round only for display.
 */
export function computeSubScores(
  totals: PrecursorTotals,
  carb_gate: number,
): MoodSubScores {
  // SEROTONIN — 70% on the trp:LNAA ratio (predicts BBB transport), gated by
  // carb availability; 30% on absolute tryptophan.
  const serotonin = clamp(
    ((totals.trp_to_lnaa - 0.02) / 0.04) * 7 * carb_gate + (totals.trp_mg / 100) * 3,
  );

  // DOPAMINE — pure precursor availability; 800 mg/serving caps at 10.
  const dopamine = clamp((totals.dopamine_precursor_mg / 800) * 10);

  // CALM — GABA pathway cofactors. Magnesium and B6 each contribute half.
  const calm = clamp((totals.magnesium_mg / 100) * 5 + (totals.b6_mg / 1.3) * 5);

  // BRAIN-SUPPORT — omega-3 membrane health; 250 mg equivalents → full marks.
  const brain_support = clamp((totals.omega3_mg / 250) * 10);

  return { serotonin, dopamine, calm, brain_support };
}
