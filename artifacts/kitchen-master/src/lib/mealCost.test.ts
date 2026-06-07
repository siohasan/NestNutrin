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
