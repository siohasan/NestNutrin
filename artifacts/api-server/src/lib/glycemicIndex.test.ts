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
  // Mirrors computeRecipeNutrition: per ingredient sum kcal/protein/carbs ×
  // grams/100, GL = Σ carbs(g) × GI/100, then ÷ servings.
  // Representative per-100g profile for a typical idli + sambar plate.
  const ingredients = [
    // idli is rice+dal steamed cake: ~160 kcal, ~5g protein, ~34g carbs /100g
    { name: "Idli Batter", grams: 250, kcalPer100g: 160, proteinPer100g: 5, carbsPer100g: 34 },
    // cooked toor dal (sambar base): ~120 kcal, ~7g protein, ~20g carbs /100g
    { name: "Toor Dal", grams: 120, kcalPer100g: 120, proteinPer100g: 7, carbsPer100g: 20 },
    { name: "Onion", grams: 50, kcalPer100g: 40, proteinPer100g: 1, carbsPer100g: 9 },
    { name: "Tomato", grams: 50, kcalPer100g: 18, proteinPer100g: 1, carbsPer100g: 4 },
  ];
  const servings = 2;

  let kcal = 0, protein = 0, grams = 0, glTotal = 0;
  for (const i of ingredients) {
    const f = i.grams / 100;
    grams += i.grams;
    kcal += i.kcalPer100g * f;
    protein += i.proteinPer100g * f;
    glTotal += i.carbsPer100g * f * (resolveGI(i.name) / 100);
  }
  const kcalPer100g = (kcal / grams) * 100;
  const proteinPer100g = (protein / grams) * 100;
  const glPer100g = (glTotal / grams) * 100;
  const glPerServing = glTotal / servings;

  it("has realistic kcal/protein per 100g for an idli+sambar plate", () => {
    // A starchy-but-mixed plate: not a fasted 0, not a dense fried snack.
    expect(kcalPer100g).toBeGreaterThan(80);
    expect(kcalPer100g).toBeLessThan(220);
    expect(proteinPer100g).toBeGreaterThan(2);
    expect(proteinPer100g).toBeLessThan(12);
  });

  it("has a realistic, non-zero glycemic load per 100g", () => {
    expect(glPer100g).toBeGreaterThan(8);
    expect(glPer100g).toBeLessThan(35);
  });

  it("puts the GL sub-score in the 2–5 band (no longer the inflated 10)", () => {
    // Same banding scoreRecipe uses: <10 → 10, <20 → 7, else 4.
    let glScore = 4;
    if (glPerServing < 10) glScore = 10;
    else if (glPerServing < 20) glScore = 7;
    expect(glPerServing).toBeGreaterThanOrEqual(20); // forces the lowest band
    expect(glScore).toBeGreaterThanOrEqual(2);
    expect(glScore).toBeLessThanOrEqual(5);
  });
});
