// Nutrition Pulse — pure gap math. No DB or network deps so it can be unit
// tested directly. The route (routes/nutritionPulse.ts) wires these helpers to
// receipt_items intake, ICMR family RDA, and the price book.
import type { PulseNutrientKey } from "./nutritionCompute";

// Only ~80% of purchased grocery weight is actually eaten (peels, bones, stalks,
// spoilage), so intake is discounted before it counts toward a target.
export const WASTE_TOLERANCE = 0.8;

/** Grams actually consumed after waste, given grams purchased. */
export function consumableGrams(gramsPurchased: number): number {
  return Math.max(0, gramsPurchased) * WASTE_TOLERANCE;
}

/** A nutrient amount (in its own unit) from `grams` of a food at `per100g`. */
export function contribution(per100g: number, grams: number): number {
  return (Math.max(0, per100g) * Math.max(0, grams)) / 100;
}

export type PulseStatus = "short" | "on_track" | "ahead";

export interface NutrientGap {
  intake: number;
  paceTarget: number;
  pct: number; // intake / paceTarget (0 when there is no target)
  status: PulseStatus;
  deficit: number; // max(0, paceTarget - intake)
}

/** Cumulative family target to date = daily family RDA × days elapsed. */
export function paceTarget(dailyFamilyRDA: number, daysElapsed: number): number {
  return Math.max(0, dailyFamilyRDA) * Math.max(0, daysElapsed);
}

export const SHORT_BELOW = 0.85; // < 85% of pace ⇒ short
export const AHEAD_ABOVE = 1.15; // > 115% of pace ⇒ comfortably ahead

export function nutrientGap(
  intake: number,
  dailyFamilyRDA: number,
  daysElapsed: number,
): NutrientGap {
  const target = paceTarget(dailyFamilyRDA, daysElapsed);
  const pct = target > 0 ? intake / target : 0;
  const status: PulseStatus =
    target > 0 && pct < SHORT_BELOW
      ? "short"
      : pct > AHEAD_ABOVE
        ? "ahead"
        : "on_track";
  return { intake, paceTarget: target, pct, status, deficit: Math.max(0, target - intake) };
}

export type PartialNutrients = Partial<Record<PulseNutrientKey, number>>;

export interface SuggestionInput {
  food: string;
  veg: boolean;
  emoji?: string;
  tip?: string; // editorial "how to use it" line, carried through to the card
  per100g: PartialNutrients; // resolved micronutrient density
  weeklyQtyG: number; // a realistic weekly serving for this food
  weeklyCostInr: number | null; // null when no price could be resolved
  estimated?: boolean; // true when the cost is a reference price, not a real one
}

export interface RankedSuggestion extends SuggestionInput {
  closes: PartialNutrients; // amount it adds for each currently-short nutrient
  gapNutrients: PulseNutrientKey[];
  fractionClosed: number; // Σ min(contribution, deficit)/deficit over short nutrients
  costPerGapClosed: number; // weeklyCost ÷ fractionClosed (cheapest first)
}

/**
 * Rank candidate foods cheapest-first by cost per fraction-of-gap-closed across
 * the currently-short nutrients. Each nutrient contributes at most 1.0 (a food
 * can't close more than 100% of one gap), so a cheap food that helps several
 * short nutrients scores best. Foods that close nothing relevant are dropped.
 * A food with unknown price sorts last; a genuinely free food (cost 0) sorts
 * first.
 */
export function rankSuggestions(
  candidates: SuggestionInput[],
  deficits: PartialNutrients,
): RankedSuggestion[] {
  const shortKeys = (Object.keys(deficits) as PulseNutrientKey[]).filter(
    (k) => (deficits[k] ?? 0) > 0,
  );
  const ranked: RankedSuggestion[] = [];
  for (const c of candidates) {
    const closes: PartialNutrients = {};
    const gapNutrients: PulseNutrientKey[] = [];
    let fractionClosed = 0;
    for (const k of shortKeys) {
      const per = c.per100g[k] ?? 0;
      if (per <= 0) continue;
      const add = contribution(per, c.weeklyQtyG);
      if (add <= 0) continue;
      const deficit = deficits[k] ?? 0;
      // Only count nutrients the food meaningfully helps with: a weekly portion
      // must close at least ~1% of the family's gap. Keeps "+0%" chips off the
      // cards and makes the "helps N gaps" count honest.
      if (deficit <= 0 || add / deficit < 0.01) continue;
      closes[k] = add;
      gapNutrients.push(k);
      fractionClosed += Math.min(add, deficit) / deficit; // cap at 1 per nutrient
    }
    if (fractionClosed <= 0) continue; // helps none of the short nutrients
    const cost = c.weeklyCostInr;
    const costPerGapClosed =
      cost == null ? Infinity : cost <= 0 ? 0 : cost / fractionClosed;
    ranked.push({ ...c, closes, gapNutrients, fractionClosed, costPerGapClosed });
  }
  // Best "all-rounder for the family's deficiencies" first: rank by how much of
  // the total gap a food closes (sum of capped per-nutrient fractions), so a
  // food covering several short nutrients outranks one covering only one. Cost
  // breaks ties so the cheaper of two equally-covering foods wins.
  ranked.sort(
    (a, b) => b.fractionClosed - a.fractionClosed || a.costPerGapClosed - b.costPerGapClosed,
  );
  return ranked;
}
