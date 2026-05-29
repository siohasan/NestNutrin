import type { MoodLabel, MoodSubScores } from "./types";

// Verbatim disclaimer — used identically in the card, the recipe page, and shares.
export const HAPPINESS_DISCLAIMER =
  "Mood profile reflects amino-acid precursor content and pathway research (Wurtman / Fernstrom). Individual response varies. Not medical or dietary advice — consult a registered dietitian for personalized guidance.";

/**
 * Map sub-scores to one of six fixed labels.
 * Order matters — most specific / most distinctive first. Do not reshuffle.
 */
export function moodLabel(s: MoodSubScores, carb_gate: number): MoodLabel {
  if (s.serotonin >= 7 && carb_gate === 1.0) return "Comforting";
  if (s.dopamine >= 7 && s.serotonin < 5) return "Energizing";
  if (s.calm >= 7) return "Calming";
  if (s.brain_support >= 7) return "Brain-supportive";
  if (s.serotonin >= 5 && s.dopamine >= 5) return "Balanced";
  return "Neutral";
}
