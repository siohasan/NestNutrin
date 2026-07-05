import { describe, it, expect } from "vitest";
import { computeMealCost, canon, type PriceEntry } from "./mealCost";

function recentReceipt(
  name: string,
  unit: "g" | "ml" | "pc",
  unit_price: number,
): PriceEntry {
  return {
    name: canon(name),
    unit,
    unit_price,
    currency: "INR",
    source: "receipt",
    last_seen: new Date().toISOString().slice(0, 10),
    samples: 5,
    tier: 1,
  };
}

describe("computeMealCost confidence tier", () => {
  // Regression: a chutney/masala is mostly spices/salt (pantry-tax lines that
  // carry no weight). Previously those unweighted lines collapsed
  // totalRecipeWeight so exactWeightPct read 0 and confidence was forced to
  // "estimate" even when every REAL ingredient came from a recent receipt.
  it("reports 'exact' for an all-receipt-matched chutney that is mostly spices", () => {
    const recipe = [
      "100 g coconut",
      "50 g chana dal",
      "salt to taste",
      "mustard seeds for tempering",
      "few curry leaves",
      "a pinch of asafoetida",
    ];
    const ledger: PriceEntry[] = [
      recentReceipt("coconut", "g", 0.4),
      recentReceipt("chana dal", "g", 0.2),
    ];

    const result = computeMealCost(recipe, 4, ledger, "INR");

    expect(result.confidence).toBe("exact");
    expect(result.exactWeightPct).toBe(1);
  });

  it("keeps the cost number unchanged regardless of the confidence tier", () => {
    const recipe = ["100 g coconut", "50 g chana dal", "salt to taste"];
    const ledger: PriceEntry[] = [
      recentReceipt("coconut", "g", 0.4),
      recentReceipt("chana dal", "g", 0.2),
    ];

    const result = computeMealCost(recipe, 4, ledger, "INR");

    // Locked, exact invariant so any future change to the confidence math that
    // accidentally perturbs cost fails loudly:
    //   coconut   100 g * 0.4 = 40
    //   chana dal  50 g * 0.2 = 10
    //   salt → 1 pantry hit  = PANTRY_TAX.INR (4) / 3 = 1.3333…
    //   total 51.3333… / 4 servings = 12.8333… → rounds to 12.83
    expect(result.costPerServing).toBe(12.83);
  });
});

describe("computeMealCost whole-pack / pantry-hijack regressions (the AED 19 ghee bug)", () => {
  it("prices '2 tablespoons ghee' as ~30g at per-kg rates, never as a whole tin", () => {
    // The bug: tbsp was un-parseable → the line was priced as 1 "pc" against a
    // receipt where a whole ghee tin was scanned as one piece at 19.00 — the
    // ENTIRE tin billed to one dish.
    const recipe = ["2 tablespoons Ghee"];
    const ledger: PriceEntry[] = [
      recentReceipt("ghee", "pc", 19.0), // scanned tin: 1 pc = whole-tin price
      recentReceipt("ghee", "g", 0.6),   // proper per-gram price also on file
    ];
    const r = computeMealCost(recipe, 1, ledger, "INR");
    const ghee = r.breakdown.find((b) => b.name.toLowerCase().includes("ghee"))!;
    // 2 tbsp → 30 g × 0.6/g = 18 (fine); the catastrophic path was 19.00 flat
    // via the pc entry — assert grams were used, not the tin.
    expect(ghee.qty).toBe(30);
    expect(ghee.unit).toBe("g");
    expect(ghee.cost).toBeCloseTo(18, 5);
  });

  it("keeps pantry staples in the pantry tax even when a receipt price exists", () => {
    // The bug: receipt lookup ran BEFORE the pantry check, so a scanned
    // bunch/bottle price hijacked curry leaves (8 pc × pack price = 15.92)
    // and tap water (0.48) into real line items.
    const recipe = ["Curry Leaves -10 leaves · 8pc", "2 cups water", "100 g rice"];
    const ledger: PriceEntry[] = [
      recentReceipt("curry leaves", "pc", 1.99),
      recentReceipt("water", "g", 0.001),
      recentReceipt("rice", "g", 0.07),
    ];
    const r = computeMealCost(recipe, 1, ledger, "INR");
    const leaves = r.breakdown.find((b) => b.name.toLowerCase().includes("curry"))!;
    const water = r.breakdown.find((b) => b.name.toLowerCase().includes("water"))!;
    const rice = r.breakdown.find((b) => b.name.toLowerCase().includes("rice"))!;
    expect(leaves.tier).toBe("pantry");
    expect(leaves.cost).toBe(0);
    expect(water.tier).toBe("pantry");
    expect(water.cost).toBe(0);
    expect(rice.tier).toBe("exact"); // real ingredients still use receipts
  });
});

describe("computeMealCost outlier guard (receipt → reference price)", () => {
  it("drops a receipt price >4x the reference and uses the reference, but keeps a sane one", () => {
    // INR seeds: rice 0.07/g, toor dal 0.16/g.
    const recipe = ["100 g rice", "100 g toor dal"];
    const ledger: PriceEntry[] = [
      recentReceipt("rice", "g", 0.5),      // 7.1x seed → outlier → reference 0.07
      recentReceipt("toor dal", "g", 0.3),  // 1.9x seed → kept (real receipt)
    ];
    const r = computeMealCost(recipe, 1, ledger, "INR");
    const rice = r.breakdown.find((b) => b.name === canon("rice"))!;
    const dal = r.breakdown.find((b) => b.name === canon("toor dal"))!;
    expect(rice.tier).toBe("default"); // fell back to the price list
    expect(rice.cost).toBeCloseTo(7, 5); // 0.07 * 100
    expect(dal.tier).toBe("exact"); // legit receipt price kept
    expect(dal.cost).toBeCloseTo(30, 5); // 0.30 * 100
  });
});
