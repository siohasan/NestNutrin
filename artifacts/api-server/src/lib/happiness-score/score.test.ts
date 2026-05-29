import { describe, it, expect } from "vitest";
import { scoreHappiness } from "./score";
import { MOOD_WEIGHTS } from "./weights";
import { sumPrecursors, carbGate } from "./precursors";
import { computeSubScores } from "./sub-scores";
import type { HappinessIngredient } from "./types";

// ─── Reference per-100g precursor data (mg) — approximate raw USDA values ──────
// Only the fields the scorer reads are listed; the rest default to 0.
const RICE = {
  tryptophan_mg_per_100g: 77, tyrosine_mg_per_100g: 220, phenylalanine_mg_per_100g: 380,
  leucine_mg_per_100g: 590, isoleucine_mg_per_100g: 300, valine_mg_per_100g: 420,
  b6_mg_per_100g: 0.16, magnesium_mg_per_100g: 25, ala_mg_per_100g: 27,
};
const MOONG_DAL = {
  tryptophan_mg_per_100g: 260, tyrosine_mg_per_100g: 750, phenylalanine_mg_per_100g: 1440,
  leucine_mg_per_100g: 1850, isoleucine_mg_per_100g: 1000, valine_mg_per_100g: 1240,
  b6_mg_per_100g: 0.38, magnesium_mg_per_100g: 189, ala_mg_per_100g: 70,
};
const GHEE = {}; // pure fat — negligible precursors
const EGG = {
  tryptophan_mg_per_100g: 167, tyrosine_mg_per_100g: 500, phenylalanine_mg_per_100g: 680,
  leucine_mg_per_100g: 1090, isoleucine_mg_per_100g: 670, valine_mg_per_100g: 860,
  b6_mg_per_100g: 0.17, magnesium_mg_per_100g: 12, dha_mg_per_100g: 37, ala_mg_per_100g: 30,
};
const SPINACH = {
  tryptophan_mg_per_100g: 40, tyrosine_mg_per_100g: 110, phenylalanine_mg_per_100g: 130,
  leucine_mg_per_100g: 220, isoleucine_mg_per_100g: 150, valine_mg_per_100g: 160,
  b6_mg_per_100g: 0.195, magnesium_mg_per_100g: 79, ala_mg_per_100g: 138,
};
const SUGAR = {}; // empty calories
const CORNMEAL = {
  tryptophan_mg_per_100g: 60, tyrosine_mg_per_100g: 380, phenylalanine_mg_per_100g: 460,
  leucine_mg_per_100g: 1100, isoleucine_mg_per_100g: 330, valine_mg_per_100g: 460,
  b6_mg_per_100g: 0.13, magnesium_mg_per_100g: 18, ala_mg_per_100g: 10,
};
const OIL = {}; // refined oil — no precursors

const ing = (base: object, grams: number): HappinessIngredient =>
  ({ ...base, grams }) as HappinessIngredient;

describe("MOOD_WEIGHTS", () => {
  it("each mood preset sums to 1.0", () => {
    for (const mood of Object.keys(MOOD_WEIGHTS) as (keyof typeof MOOD_WEIGHTS)[]) {
      const w = MOOD_WEIGHTS[mood];
      const sum = w.serotonin + w.dopamine + w.calm + w.brain_support;
      expect(sum).toBeCloseTo(1.0, 6);
    }
  });
});

describe("carbGate", () => {
  it("opens fully for high-carb, low-protein meals", () => {
    expect(carbGate(120, 10)).toBe(1.0);
  });
  it("is partial for moderate carbs", () => {
    expect(carbGate(18, 8)).toBe(0.75);
  });
  it("closes for low-carb / high-protein meals", () => {
    expect(carbGate(5, 15)).toBe(0.5);
    expect(carbGate(0, 20)).toBe(0.5);
  });
});

describe("sub-scores clamp to [0,10]", () => {
  it("never exceeds 10 even for extreme inputs", () => {
    const totals = sumPrecursors([ing({ ...MOONG_DAL, dha_mg_per_100g: 5000 }, 1000)], 1);
    const s = computeSubScores(totals, 1.0);
    for (const v of Object.values(s)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(10);
    }
  });
  it("never drops below 0 for empty inputs", () => {
    const totals = sumPrecursors([ing(GHEE, 100)], 1);
    const s = computeSubScores(totals, 0.5);
    for (const v of Object.values(s)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(10);
    }
  });
});

describe("scoreHappiness — representative recipes", () => {
  it("pongal (rice + moong dal + ghee) scores 7+ for calming", () => {
    const res = scoreHappiness({
      ingredients: [ing(RICE, 150), ing(MOONG_DAL, 50), ing(GHEE, 10)],
      servings: 1,
      serving_carbs_g: 151.5,
      serving_protein_g: 22.5,
      mood: "calming",
    });
    expect(res.overall).toBeGreaterThanOrEqual(7);
  });

  it("eggs + spinach scores 7+ for energizing", () => {
    const res = scoreHappiness({
      ingredients: [ing(EGG, 100), ing(SPINACH, 100)],
      servings: 1,
      serving_carbs_g: 4.7,
      serving_protein_g: 15.5,
      mood: "energizing",
    });
    expect(res.overall).toBeGreaterThanOrEqual(7);
  });

  it("white rice + sugar scores high serotonin but low brain-support", () => {
    const res = scoreHappiness({
      ingredients: [ing(RICE, 200), ing(SUGAR, 20)],
      servings: 1,
      serving_carbs_g: 180,
      serving_protein_g: 14.2,
      mood: "balanced",
    });
    expect(res.subScores.serotonin).toBeGreaterThanOrEqual(6);
    expect(res.subScores.brain_support).toBeLessThanOrEqual(2);
  });

  it("deep-fried corn snack scores low across the board", () => {
    const res = scoreHappiness({
      ingredients: [ing(CORNMEAL, 40), ing(OIL, 30)],
      servings: 1,
      serving_carbs_g: 31.6,
      serving_protein_g: 2.8,
      mood: "balanced",
    });
    expect(res.subScores.serotonin).toBeLessThanOrEqual(4);
    expect(res.subScores.dopamine).toBeLessThanOrEqual(4);
    expect(res.subScores.calm).toBeLessThanOrEqual(4);
    expect(res.subScores.brain_support).toBeLessThanOrEqual(4);
    expect(res.overall).toBeLessThanOrEqual(3);
  });
});

describe("scoreHappiness — result shape", () => {
  it("returns a label, two top precursors, and the disclaimer", () => {
    const res = scoreHappiness({
      ingredients: [ing(RICE, 150), ing(MOONG_DAL, 50)],
      serving_carbs_g: 151.5,
      serving_protein_g: 22.5,
    });
    expect(res.mood).toBe("balanced");
    expect(typeof res.label).toBe("string");
    expect(res.topPrecursors).toHaveLength(2);
    expect(res.disclaimer).toMatch(/Wurtman/);
  });
});
