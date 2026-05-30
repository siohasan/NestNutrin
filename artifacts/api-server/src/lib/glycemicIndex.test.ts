import { describe, it, expect } from "vitest";
import { resolveGI, aliasQuery, DEFAULT_GI } from "./glycemicIndex";

describe("resolveGI", () => {
  it("returns high GI for rice-based staples", () => {
    expect(resolveGI("white rice")).toBeGreaterThanOrEqual(70);
    expect(resolveGI("Idli Batter")).toBeGreaterThanOrEqual(60);
  });

  it("returns low GI for pulses", () => {
    expect(resolveGI("Toor Dal")).toBeLessThan(40);
    expect(resolveGI("chana dal")).toBeLessThan(20);
  });

  it("prefers the longest matching key (basmati over rice)", () => {
    expect(resolveGI("Basmati Rice")).toBe(58);
    expect(resolveGI("rice")).toBe(73);
  });

  it("falls back to the documented medium GI for unknown foods", () => {
    expect(resolveGI("dragon fruit smoothie cube")).toBe(DEFAULT_GI);
  });

  it("never returns null/NaN", () => {
    for (const n of ["", "   ", "!!!", "xyz"]) {
      expect(Number.isFinite(resolveGI(n))).toBe(true);
    }
  });
});

describe("aliasQuery", () => {
  it("maps Indian ingredients to USDA-friendly search terms", () => {
    expect(aliasQuery("Idli Batter")).toContain("rice");
    expect(aliasQuery("toor dal")).toContain("pigeon peas");
    expect(aliasQuery("urad dal")).toContain("black gram");
    expect(aliasQuery("paneer")).toContain("cheese");
    expect(aliasQuery("ghee")).toContain("butter oil");
  });

  it("returns null when no alias applies", () => {
    expect(aliasQuery("tomato")).toBeNull();
    expect(aliasQuery("chicken breast")).toBeNull();
  });
});

describe("glycemic load — Idli & Sambar regression", () => {
  // Mirrors computeRecipeNutrition: GL = Σ carbs(g) × GI/100, then ÷ servings.
  // Representative per-100g carbs for a typical idli+sambar plate.
  const ingredients = [
    { name: "Idli Batter", grams: 250, carbsPer100g: 28 }, // rice-based, high GI
    { name: "Toor Dal", grams: 100, carbsPer100g: 63 },    // pulse, low GI
    { name: "Onion", grams: 60, carbsPer100g: 9 },
    { name: "Tomato", grams: 60, carbsPer100g: 4 },
  ];
  const servings = 2;

  const glPerServing =
    ingredients.reduce(
      (sum, i) => sum + (i.carbsPer100g * (i.grams / 100)) * (resolveGI(i.name) / 100),
      0,
    ) / servings;

  it("produces a realistic (non-zero, moderate-high) per-serving GL", () => {
    expect(glPerServing).toBeGreaterThan(10);
    expect(glPerServing).toBeLessThan(60);
  });

  it("does NOT score a perfect GL sub-score of 10 (the old inflation bug)", () => {
    // Same banding scoreRecipe uses: <10 → 10, <20 → 7, else 4.
    let glScore = 4;
    if (glPerServing < 10) glScore = 10;
    else if (glPerServing < 20) glScore = 7;
    expect(glScore).toBeLessThan(10);
  });
});
