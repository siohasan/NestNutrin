import { describe, it, expect } from "vitest";
import {
  consumableGrams,
  contribution,
  paceTarget,
  nutrientGap,
  rankSuggestions,
  WASTE_TOLERANCE,
  type SuggestionInput,
  type PartialNutrients,
} from "./nutritionPulseMath";

describe("intake math", () => {
  it("applies the 0.8 waste tolerance to purchased grams", () => {
    expect(consumableGrams(1000)).toBe(800);
    expect(consumableGrams(0)).toBe(0);
    expect(consumableGrams(-50)).toBe(0); // never negative
    expect(WASTE_TOLERANCE).toBe(0.8);
  });

  it("scales a per-100g density by grams", () => {
    // 99 mg calcium / 100 g spinach, eaten 800 g ⇒ 792 mg.
    expect(contribution(99, 800)).toBeCloseTo(792, 6);
    expect(contribution(0, 800)).toBe(0);
    expect(contribution(50, 0)).toBe(0);
  });
});

describe("pace target + nutrient gap", () => {
  it("pace target = daily family RDA × days elapsed", () => {
    expect(paceTarget(4500, 90)).toBe(405000);
    expect(paceTarget(4500, 0)).toBe(0);
  });

  it("on_track when intake meets pace", () => {
    const g = nutrientGap(405000, 4500, 90);
    expect(g.paceTarget).toBe(405000);
    expect(g.pct).toBeCloseTo(1, 6);
    expect(g.status).toBe("on_track");
    expect(g.deficit).toBe(0);
  });

  it("short with a positive deficit when well under pace", () => {
    const g = nutrientGap(100000, 4500, 90);
    expect(g.status).toBe("short");
    expect(g.pct).toBeCloseTo(100000 / 405000, 6);
    expect(g.deficit).toBe(305000);
  });

  it("ahead when comfortably over pace, deficit floored at 0", () => {
    const g = nutrientGap(500000, 4500, 90);
    expect(g.status).toBe("ahead");
    expect(g.deficit).toBe(0);
  });

  it("status thresholds are 0.85 (short) and 1.15 (ahead), inclusive→on_track", () => {
    // target = 1000
    expect(nutrientGap(850, 100, 10).status).toBe("on_track"); // exactly 0.85
    expect(nutrientGap(849, 100, 10).status).toBe("short"); // just under
    expect(nutrientGap(1150, 100, 10).status).toBe("on_track"); // exactly 1.15
    expect(nutrientGap(1151, 100, 10).status).toBe("ahead"); // just over
  });

  it("no target (0 RDA) ⇒ pct 0, on_track, no deficit", () => {
    const g = nutrientGap(0, 0, 90);
    expect(g.pct).toBe(0);
    expect(g.status).toBe("on_track");
    expect(g.deficit).toBe(0);
  });
});

describe("rankSuggestions — best family-deficiency coverage first", () => {
  const deficits: PartialNutrients = { iron: 1000, calcium: 2000 };

  const A: SuggestionInput = {
    food: "Cheap Iron", veg: true, per100g: { iron: 50 }, weeklyQtyG: 100, weeklyCostInr: 10,
  }; // closes iron 50 ⇒ fractionClosed 0.05
  const B: SuggestionInput = {
    food: "Multi", veg: true, per100g: { iron: 20, calcium: 100 }, weeklyQtyG: 100, weeklyCostInr: 7,
  }; // iron 20 + calcium 100 ⇒ fractionClosed 0.02 + 0.05 = 0.07 (covers most)
  const C: SuggestionInput = {
    food: "Irrelevant", veg: true, per100g: { zinc: 100 }, weeklyQtyG: 100, weeklyCostInr: 5,
  }; // zinc not short ⇒ dropped
  const D: SuggestionInput = {
    food: "Free", veg: true, per100g: { iron: 10 }, weeklyQtyG: 100, weeklyCostInr: 0,
  }; // fractionClosed 0.01 (covers least) ⇒ last despite being free
  const E: SuggestionInput = {
    food: "No price", veg: false, per100g: { iron: 30 }, weeklyQtyG: 100, weeklyCostInr: null,
  }; // fractionClosed 0.03

  it("orders by total gap closed (coverage), drops foods that help none", () => {
    const r = rankSuggestions([A, B, C, D, E], deficits);
    expect(r.map((x) => x.food)).toEqual(["Multi", "Cheap Iron", "No price", "Free"]);
    expect(r.find((x) => x.food === "Irrelevant")).toBeUndefined();
  });

  it("cost breaks ties when two foods close the same fraction", () => {
    // Both close iron 30 ⇒ fractionClosed 0.03; cheaper one ranks first.
    const dear: SuggestionInput = { food: "Dear", veg: true, per100g: { iron: 30 }, weeklyQtyG: 100, weeklyCostInr: 20 };
    const cheap: SuggestionInput = { food: "Cheap", veg: true, per100g: { iron: 30 }, weeklyQtyG: 100, weeklyCostInr: 5 };
    const r = rankSuggestions([dear, cheap], deficits);
    expect(r.map((x) => x.food)).toEqual(["Cheap", "Dear"]);
  });

  it("drops sub-1% contributions so no '+0%' nutrient is reported", () => {
    // iron 0.5/100g over 100g ⇒ closes 0.5 of a 1000 gap = 0.05% ⇒ ignored.
    const tiny: SuggestionInput = { food: "Tiny", veg: true, per100g: { iron: 0.5, calcium: 100 }, weeklyQtyG: 100, weeklyCostInr: 5 };
    const r = rankSuggestions([tiny], deficits);
    expect(r[0]!.gapNutrients).toEqual(["calcium"]); // iron dropped (<1%)
    expect(r[0]!.closes.iron).toBeUndefined();
  });

  it("computes contribution + costPerGapClosed correctly", () => {
    const r = rankSuggestions([A], deficits);
    expect(r[0].closes.iron).toBe(50);
    expect(r[0].fractionClosed).toBeCloseTo(0.05, 6);
    expect(r[0].costPerGapClosed).toBeCloseTo(200, 6);
    expect(r[0].gapNutrients).toEqual(["iron"]);
  });

  it("caps each nutrient's closed fraction at 1.0 (can't over-close a gap)", () => {
    const over: SuggestionInput = {
      food: "Iron bomb", veg: true, per100g: { iron: 5000 }, weeklyQtyG: 100, weeklyCostInr: 10,
    }; // contribution 5000 >> deficit 1000 ⇒ fraction capped at 1.0
    const r = rankSuggestions([over], deficits);
    expect(r[0].fractionClosed).toBe(1);
    expect(r[0].costPerGapClosed).toBeCloseTo(10, 6);
  });

  it("returns nothing when there are no short nutrients", () => {
    expect(rankSuggestions([A, B], {})).toEqual([]);
  });
});
