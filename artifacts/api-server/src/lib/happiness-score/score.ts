import type {
  HappinessScoreInput,
  HappinessScoreResult,
  MoodSubScoreKey,
  MoodSubScores,
} from "./types";
import { sumPrecursors, carbGate } from "./precursors";
import { computeSubScores, clamp } from "./sub-scores";
import { MOOD_WEIGHTS } from "./weights";
import { moodLabel, HAPPINESS_DISCLAIMER } from "./label";

const SUBSCORE_LABELS: Record<MoodSubScoreKey, string> = {
  serotonin: "Serotonin",
  dopamine: "Dopamine",
  calm: "Calm",
  brain_support: "Brain support",
};

const round = (v: number): number => Math.round(v);

/**
 * Compute the HappinessScore for a recipe. Returns a 0–10 mood score (weighted
 * by the chosen mood target), a fixed mood label, the four sub-scores, and the
 * two strongest contributors. Kept fully separate from HealthScore.
 */
export function scoreHappiness(input: HappinessScoreInput): HappinessScoreResult {
  const mood = input.mood ?? "balanced";
  const weights = MOOD_WEIGHTS[mood];

  const totals = sumPrecursors(input.ingredients, input.servings ?? 1);
  const gate = carbGate(input.serving_carbs_g, input.serving_protein_g);

  // Raw floats for the weighted sum.
  const raw = computeSubScores(totals, gate);

  const happiness_raw =
    raw.serotonin * weights.serotonin +
    raw.dopamine * weights.dopamine +
    raw.calm * weights.calm +
    raw.brain_support * weights.brain_support;

  const overall = clamp(round(happiness_raw), 0, 10);

  // Rounded sub-scores for display and labelling.
  const subScores: MoodSubScores = {
    serotonin: round(raw.serotonin),
    dopamine: round(raw.dopamine),
    calm: round(raw.calm),
    brain_support: round(raw.brain_support),
  };

  const label = moodLabel(subScores, gate);

  // Strongest two contributors = highest sub_score × weight.
  const keys: MoodSubScoreKey[] = ["serotonin", "dopamine", "calm", "brain_support"];
  const topPrecursors = keys
    .map((k) => ({ key: k, contribution: raw[k] * weights[k], value: subScores[k] }))
    .sort((a, b) => b.contribution - a.contribution)
    .slice(0, 2)
    .map((c) => ({ label: SUBSCORE_LABELS[c.key], value: c.value }));

  return {
    overall,
    mood,
    label,
    subScores,
    topPrecursors,
    disclaimer: HAPPINESS_DISCLAIMER,
  };
}

export { MOOD_WEIGHTS, HAPPINESS_DISCLAIMER };
export * from "./types";
