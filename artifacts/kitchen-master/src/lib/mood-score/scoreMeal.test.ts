import { describe, it, expect } from "vitest";
import { scoreMeal, scoreRecipe } from "./moodScore";
import { BY_CODE } from "./resolver";

// Real foods from the bundled database with distinct nutrient profiles, so the
// plate's weighted-average density is non-trivial and the per-dish scores differ.
const SPINACH = "C033"; // Spinach — micronutrient-dense, scores high
const RICE = "A013"; //    Brown rice — staple, scores lower
const GHEE = "U011"; //    Ghee — fat, scores near the floor

// A code that does not exist in the database — used to simulate a dish whose
// ingredients fail to resolve to any scorable food.
const UNKNOWN = "ZZZZ";

describe("scoreMeal", () => {
  it("scores a two-dish plate as the weighted-average density of its parts", () => {
    // 200 g of spinach eaten + 100 g of rice eaten. The plate density is the
    // sum of each dish's density * eaten grams, divided by total grams eaten —
    // identical to a single recipe holding the same ingredients at those grams.
    const meal = scoreMeal({
      dishes: [
        { name: "Spinach", ingredients: [{ code: SPINACH, grams: 250 }], grams: 200 },
        { name: "Rice", ingredients: [{ code: RICE, grams: 180 }], grams: 100 },
      ],
    });

    const equivalentRecipe = scoreRecipe({
      ingredients: [
        { code: SPINACH, grams: 200 },
        { code: RICE, grams: 100 },
      ],
    });

    // Same engine, same combined density -> same per-100g score and sub-scores.
    expect(meal.per100g.score).toBeCloseTo(equivalentRecipe.per100g.score, 10);
    expect(meal.per100g.M).toBeCloseTo(equivalentRecipe.per100g.M, 10);
    expect(meal.plateGrams).toBe(300);
    expect(meal.matchedDishCount).toBe(2);

    // The plate score must sit between the two single-dish scores (it is an
    // average of their densities), proving the parts are genuinely blended.
    const spinachScore = meal.dishes[0].score;
    const riceScore = meal.dishes[1].score;
    const lo = Math.min(spinachScore, riceScore);
    const hi = Math.max(spinachScore, riceScore);
    expect(meal.per100g.score).toBeGreaterThanOrEqual(lo);
    expect(meal.per100g.score).toBeLessThanOrEqual(hi);
    expect(spinachScore).not.toBe(riceScore);
  });

  it("excludes dishes eaten at 0 g from the plate", () => {
    const withZero = scoreMeal({
      dishes: [
        { name: "Spinach", ingredients: [{ code: SPINACH, grams: 250 }], grams: 200 },
        { name: "Rice", ingredients: [{ code: RICE, grams: 180 }], grams: 100 },
        { name: "Untouched ghee", ingredients: [{ code: GHEE, grams: 50 }], grams: 0 },
      ],
    });

    const withoutZero = scoreMeal({
      dishes: [
        { name: "Spinach", ingredients: [{ code: SPINACH, grams: 250 }], grams: 200 },
        { name: "Rice", ingredients: [{ code: RICE, grams: 180 }], grams: 100 },
      ],
    });

    // The 0 g dish contributes nothing: plate density, grams and matched count
    // are all identical to the plate without it.
    expect(withZero.per100g.score).toBe(withoutZero.per100g.score);
    expect(withZero.per100g.M).toBe(withoutZero.per100g.M);
    expect(withZero.plateGrams).toBe(withoutZero.plateGrams);
    expect(withZero.matchedDishCount).toBe(2);

    // It is still listed as a dish, just flagged as not on the plate.
    expect(withZero.dishCount).toBe(3);
    const ghee = withZero.dishes[2];
    expect(ghee.grams).toBe(0);
    expect(ghee.hasData).toBe(true); // resolvable food, simply not eaten
  });

  it("ignores a dish whose ingredients do not resolve", () => {
    const withUnmatched = scoreMeal({
      dishes: [
        { name: "Spinach", ingredients: [{ code: SPINACH, grams: 250 }], grams: 200 },
        { name: "Rice", ingredients: [{ code: RICE, grams: 180 }], grams: 100 },
        { name: "Mystery dish", ingredients: [{ code: UNKNOWN, grams: 120 }], grams: 150 },
      ],
    });

    const baseline = scoreMeal({
      dishes: [
        { name: "Spinach", ingredients: [{ code: SPINACH, grams: 250 }], grams: 200 },
        { name: "Rice", ingredients: [{ code: RICE, grams: 180 }], grams: 100 },
      ],
    });

    expect(BY_CODE[UNKNOWN]).toBeUndefined();

    // Unmatched dish leaves the plate score, grams and matched count untouched.
    expect(withUnmatched.per100g.score).toBe(baseline.per100g.score);
    expect(withUnmatched.plateGrams).toBe(baseline.plateGrams);
    expect(withUnmatched.matchedDishCount).toBe(2);

    const mystery = withUnmatched.dishes[2];
    expect(mystery.hasData).toBe(false);
    expect(mystery.matchedCount).toBe(0);
    expect(mystery.score).toBe(0);
  });

  it("returns each dish's own per-100g score", () => {
    const meal = scoreMeal({
      dishes: [
        { name: "Spinach", ingredients: [{ code: SPINACH, grams: 250 }], grams: 200 },
        { name: "Rice", ingredients: [{ code: RICE, grams: 180 }], grams: 100 },
        { name: "Ghee", ingredients: [{ code: GHEE, grams: 50 }], grams: 30 },
      ],
    });

    // Each dish's reported score equals scoring that dish on its own, per-100g
    // (portion-fair) — independent of how many grams were eaten on the plate.
    for (const [i, code] of [SPINACH, RICE, GHEE].entries()) {
      const solo = scoreRecipe({ ingredients: [{ code, grams: 100 }] });
      expect(meal.dishes[i].score).toBe(solo.per100g.score);
    }
  });
});
