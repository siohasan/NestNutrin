import type { MoodTarget, MoodSubScoreKey } from "./types";

// Each row MUST sum to 1.0 (asserted in score.test.ts).
export const MOOD_WEIGHTS: Record<MoodTarget, Record<MoodSubScoreKey, number>> = {
  // "I want to feel calm" — evening, post-stress, family dinner, pre-sleep, comfort food.
  calming: {
    serotonin: 0.5,
    dopamine: 0.1,
    calm: 0.3,
    brain_support: 0.1,
  },
  // "I want to feel energized and focused" — pre-work, pre-workout, before mental effort.
  energizing: {
    serotonin: 0.15,
    dopamine: 0.5,
    calm: 0.15,
    brain_support: 0.2,
  },
  // "I just want a balanced meal" — default when the user hasn't picked.
  balanced: {
    serotonin: 0.3,
    dopamine: 0.3,
    calm: 0.2,
    brain_support: 0.2,
  },
};
