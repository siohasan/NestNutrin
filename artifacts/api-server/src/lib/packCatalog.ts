/**
 * Pack catalogue for Smart Shopping.
 *
 * Real partner stores (Instamart, Blinkit) sell items in fixed pack sizes
 * (e.g. 1 kg sugar, 1 L milk, 6-egg trays). The Smart Shopping page must
 * round each restock requirement up to whole packs and show a typical
 * street price per partner. We don't have partner price feeds, so this
 * catalogue is a curated list of common Indian household SKUs with
 * approximate street prices that are good enough for a shopper to compare
 * "Total at Instamart" vs "Total at Blinkit" at a glance.
 *
 * Prices are illustrative ₹ values rounded to the nearest 5; tweak as
 * partners change pricing. Instamart is typically a few ₹ cheaper on staples,
 * Blinkit a few ₹ cheaper on perishables — the catalogue reflects that.
 */
export type Store = "instamart" | "blinkit";

export interface PackOffer {
  store: Store;
  pack_qty: number;     // amount per pack in pack_unit
  pack_unit: string;    // canonical unit (kg, g, l, ml, pcs, dozen)
  packs_needed: number; // Math.ceil(need / pack_qty)
  unit_price: number;   // ₹ per pack
  line_total: number;   // unit_price * packs_needed
}

interface CatalogEntry {
  /** Lowercase keywords; ANY match → entry applies. Most specific first. */
  keywords: string[];
  /** Pack size shoppers usually buy. */
  pack_qty: number;
  pack_unit: string;
  /** Approx ₹ price per partner. */
  prices: Record<Store, number>;
}

// Order matters: entries are scanned top-down, first match wins.
// Put more specific entries (e.g. "basmati rice") above generic ("rice").
export const CATALOG: CatalogEntry[] = [
  // ── Grains / Rice / Atta ───────────────────────────────────────────────
  { keywords: ["basmati"],                     pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 175, blinkit: 180 } },
  { keywords: ["sona masoori", "ponni rice"],  pack_qty: 5,    pack_unit: "kg",    prices: { instamart: 380, blinkit: 395 } },
  { keywords: ["rice"],                        pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 75,  blinkit: 80  } },
  { keywords: ["atta", "wheat flour"],         pack_qty: 5,    pack_unit: "kg",    prices: { instamart: 285, blinkit: 295 } },
  { keywords: ["maida"],                       pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 55,  blinkit: 60  } },
  { keywords: ["sooji", "rava", "semolina"],   pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 65,  blinkit: 70  } },
  { keywords: ["poha", "flattened rice"],      pack_qty: 500,  pack_unit: "g",     prices: { instamart: 50,  blinkit: 55  } },
  { keywords: ["oats"],                        pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 245, blinkit: 255 } },
  { keywords: ["vermicelli", "sevai"],         pack_qty: 400,  pack_unit: "g",     prices: { instamart: 60,  blinkit: 65  } },

  // ── Dals / Pulses ──────────────────────────────────────────────────────
  { keywords: ["toor", "arhar", "tur"],        pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 195, blinkit: 200 } },
  { keywords: ["moong"],                       pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 165, blinkit: 170 } },
  { keywords: ["chana dal", "chana"],          pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 110, blinkit: 115 } },
  { keywords: ["urad"],                        pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 165, blinkit: 175 } },
  { keywords: ["masoor"],                      pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 130, blinkit: 135 } },
  { keywords: ["rajma"],                       pack_qty: 500,  pack_unit: "g",     prices: { instamart: 95,  blinkit: 100 } },
  { keywords: ["kabuli", "chickpea", "chole"], pack_qty: 500,  pack_unit: "g",     prices: { instamart: 75,  blinkit: 80  } },
  { keywords: ["dal"],                         pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 160, blinkit: 165 } },

  // ── Sugar / Salt / Sweeteners ──────────────────────────────────────────
  { keywords: ["sugar"],                       pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 50,  blinkit: 55  } },
  { keywords: ["jaggery", "gur"],              pack_qty: 500,  pack_unit: "g",     prices: { instamart: 60,  blinkit: 65  } },
  { keywords: ["salt"],                        pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 25,  blinkit: 28  } },
  { keywords: ["honey"],                       pack_qty: 500,  pack_unit: "g",     prices: { instamart: 285, blinkit: 295 } },

  // ── Oils / Ghee ────────────────────────────────────────────────────────
  { keywords: ["sunflower oil"],               pack_qty: 1,    pack_unit: "l",     prices: { instamart: 165, blinkit: 175 } },
  { keywords: ["mustard oil"],                 pack_qty: 1,    pack_unit: "l",     prices: { instamart: 175, blinkit: 185 } },
  { keywords: ["coconut oil"],                 pack_qty: 500,  pack_unit: "ml",    prices: { instamart: 215, blinkit: 225 } },
  { keywords: ["groundnut oil", "peanut oil"], pack_qty: 1,    pack_unit: "l",     prices: { instamart: 195, blinkit: 205 } },
  { keywords: ["oil"],                         pack_qty: 1,    pack_unit: "l",     prices: { instamart: 165, blinkit: 175 } },
  { keywords: ["ghee"],                        pack_qty: 500,  pack_unit: "ml",    prices: { instamart: 365, blinkit: 379 } },
  { keywords: ["butter"],                      pack_qty: 500,  pack_unit: "g",     prices: { instamart: 285, blinkit: 295 } },

  // ── Dairy & Eggs ───────────────────────────────────────────────────────
  { keywords: ["milk"],                        pack_qty: 1,    pack_unit: "l",     prices: { instamart: 68,  blinkit: 70  } },
  { keywords: ["curd", "dahi", "yogurt"],      pack_qty: 400,  pack_unit: "g",     prices: { instamart: 50,  blinkit: 55  } },
  { keywords: ["paneer"],                      pack_qty: 200,  pack_unit: "g",     prices: { instamart: 95,  blinkit: 99  } },
  { keywords: ["cheese"],                      pack_qty: 200,  pack_unit: "g",     prices: { instamart: 145, blinkit: 149 } },
  { keywords: ["egg"],                         pack_qty: 6,    pack_unit: "pcs",   prices: { instamart: 55,  blinkit: 58  } },

  // ── Vegetables ─────────────────────────────────────────────────────────
  { keywords: ["onion"],                       pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 35,  blinkit: 38  } },
  { keywords: ["potato", "aloo"],              pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 32,  blinkit: 35  } },
  { keywords: ["tomato"],                      pack_qty: 500,  pack_unit: "g",     prices: { instamart: 22,  blinkit: 25  } },
  { keywords: ["carrot", "gajar"],             pack_qty: 500,  pack_unit: "g",     prices: { instamart: 32,  blinkit: 35  } },
  { keywords: ["cabbage"],                     pack_qty: 1,    pack_unit: "pcs",   prices: { instamart: 35,  blinkit: 38  } },
  { keywords: ["cauliflower", "gobi"],         pack_qty: 1,    pack_unit: "pcs",   prices: { instamart: 45,  blinkit: 48  } },
  { keywords: ["capsicum", "bell pepper"],     pack_qty: 250,  pack_unit: "g",     prices: { instamart: 28,  blinkit: 30  } },
  { keywords: ["cucumber", "kheera"],          pack_qty: 500,  pack_unit: "g",     prices: { instamart: 25,  blinkit: 28  } },
  { keywords: ["coriander", "dhania", "cilantro"], pack_qty: 100, pack_unit: "g",  prices: { instamart: 15,  blinkit: 18  } },
  { keywords: ["mint", "pudina"],              pack_qty: 100,  pack_unit: "g",     prices: { instamart: 20,  blinkit: 22  } },
  { keywords: ["ginger", "adrak"],             pack_qty: 250,  pack_unit: "g",     prices: { instamart: 35,  blinkit: 38  } },
  { keywords: ["garlic", "lehsun"],            pack_qty: 250,  pack_unit: "g",     prices: { instamart: 55,  blinkit: 58  } },
  { keywords: ["chilli", "chili", "mirchi"],   pack_qty: 100,  pack_unit: "g",     prices: { instamart: 18,  blinkit: 20  } },
  { keywords: ["lemon", "nimbu"],              pack_qty: 250,  pack_unit: "g",     prices: { instamart: 30,  blinkit: 32  } },
  { keywords: ["spinach", "palak"],            pack_qty: 250,  pack_unit: "g",     prices: { instamart: 22,  blinkit: 25  } },
  { keywords: ["okra", "bhindi", "ladyfinger"], pack_qty: 500, pack_unit: "g",     prices: { instamart: 38,  blinkit: 42  } },
  { keywords: ["brinjal", "baingan", "eggplant"], pack_qty: 500, pack_unit: "g",   prices: { instamart: 32,  blinkit: 35  } },
  { keywords: ["bottle gourd", "lauki"],       pack_qty: 1,    pack_unit: "pcs",   prices: { instamart: 35,  blinkit: 38  } },
  { keywords: ["beans", "french bean"],        pack_qty: 250,  pack_unit: "g",     prices: { instamart: 28,  blinkit: 30  } },
  { keywords: ["peas", "matar"],               pack_qty: 500,  pack_unit: "g",     prices: { instamart: 55,  blinkit: 58  } },
  { keywords: ["mushroom"],                    pack_qty: 200,  pack_unit: "g",     prices: { instamart: 65,  blinkit: 70  } },

  // ── Fruits ─────────────────────────────────────────────────────────────
  { keywords: ["banana"],                      pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 55,  blinkit: 60  } },
  { keywords: ["apple"],                       pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 165, blinkit: 175 } },
  { keywords: ["orange", "santra"],            pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 95,  blinkit: 99  } },
  { keywords: ["mango", "aam"],                pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 145, blinkit: 155 } },
  { keywords: ["grape", "angur"],              pack_qty: 500,  pack_unit: "g",     prices: { instamart: 75,  blinkit: 80  } },
  { keywords: ["watermelon", "tarbooz"],       pack_qty: 1,    pack_unit: "pcs",   prices: { instamart: 75,  blinkit: 80  } },
  { keywords: ["pomegranate", "anar"],         pack_qty: 500,  pack_unit: "g",     prices: { instamart: 95,  blinkit: 99  } },
  { keywords: ["papaya"],                      pack_qty: 1,    pack_unit: "pcs",   prices: { instamart: 55,  blinkit: 60  } },
  { keywords: ["pineapple"],                   pack_qty: 1,    pack_unit: "pcs",   prices: { instamart: 75,  blinkit: 80  } },
  { keywords: ["strawberr"],                   pack_qty: 200,  pack_unit: "g",     prices: { instamart: 95,  blinkit: 99  } },

  // ── Spices / Masala ───────────────────────────────────────────────────
  { keywords: ["turmeric", "haldi"],           pack_qty: 200,  pack_unit: "g",     prices: { instamart: 55,  blinkit: 58  } },
  { keywords: ["red chilli powder", "mirchi powder"], pack_qty: 200, pack_unit: "g", prices: { instamart: 75, blinkit: 78 } },
  { keywords: ["coriander powder", "dhania powder"], pack_qty: 200, pack_unit: "g", prices: { instamart: 55, blinkit: 58 } },
  { keywords: ["garam masala"],                pack_qty: 100,  pack_unit: "g",     prices: { instamart: 65,  blinkit: 68  } },
  { keywords: ["cumin", "jeera"],              pack_qty: 200,  pack_unit: "g",     prices: { instamart: 95,  blinkit: 99  } },
  { keywords: ["mustard seed", "rai", "sarson"], pack_qty: 200, pack_unit: "g",    prices: { instamart: 45,  blinkit: 48  } },
  { keywords: ["cardamom", "elaichi"],         pack_qty: 50,   pack_unit: "g",     prices: { instamart: 145, blinkit: 155 } },
  { keywords: ["cinnamon", "dalchini"],        pack_qty: 50,   pack_unit: "g",     prices: { instamart: 55,  blinkit: 58  } },
  { keywords: ["clove", "laung"],              pack_qty: 50,   pack_unit: "g",     prices: { instamart: 95,  blinkit: 99  } },
  { keywords: ["bay leaf", "tej patta"],       pack_qty: 50,   pack_unit: "g",     prices: { instamart: 35,  blinkit: 38  } },
  { keywords: ["asafoetida", "hing"],          pack_qty: 50,   pack_unit: "g",     prices: { instamart: 75,  blinkit: 78  } },
  { keywords: ["pepper", "kali mirch"],        pack_qty: 100,  pack_unit: "g",     prices: { instamart: 95,  blinkit: 99  } },

  // ── Beverages / Pantry ────────────────────────────────────────────────
  { keywords: ["tea", "chai patti"],           pack_qty: 500,  pack_unit: "g",     prices: { instamart: 245, blinkit: 255 } },
  { keywords: ["coffee"],                      pack_qty: 200,  pack_unit: "g",     prices: { instamart: 295, blinkit: 305 } },
  { keywords: ["water bottle", "drinking water"], pack_qty: 1, pack_unit: "l",     prices: { instamart: 20,  blinkit: 22  } },
  { keywords: ["juice"],                       pack_qty: 1,    pack_unit: "l",     prices: { instamart: 110, blinkit: 115 } },
  { keywords: ["soft drink", "cola", "pepsi", "coke"], pack_qty: 750, pack_unit: "ml", prices: { instamart: 40, blinkit: 42 } },

  // ── Snacks / Packaged ──────────────────────────────────────────────────
  { keywords: ["biscuit", "cookie"],           pack_qty: 200,  pack_unit: "g",     prices: { instamart: 35,  blinkit: 38  } },
  { keywords: ["chips", "wafer"],              pack_qty: 100,  pack_unit: "g",     prices: { instamart: 30,  blinkit: 32  } },
  { keywords: ["bread"],                       pack_qty: 400,  pack_unit: "g",     prices: { instamart: 45,  blinkit: 48  } },
  { keywords: ["jam"],                         pack_qty: 500,  pack_unit: "g",     prices: { instamart: 165, blinkit: 175 } },
  { keywords: ["ketchup", "tomato sauce"],     pack_qty: 1,    pack_unit: "kg",    prices: { instamart: 145, blinkit: 155 } },
  { keywords: ["noodle", "maggi"],             pack_qty: 4,    pack_unit: "pcs",   prices: { instamart: 56,  blinkit: 60  } },
  { keywords: ["pasta"],                       pack_qty: 500,  pack_unit: "g",     prices: { instamart: 95,  blinkit: 99  } },

  // ── Cleaning / Hygiene ─────────────────────────────────────────────────
  { keywords: ["dish wash", "vim", "pril"],    pack_qty: 500,  pack_unit: "ml",    prices: { instamart: 95,  blinkit: 99  } },
  { keywords: ["detergent", "surf", "tide", "ariel"], pack_qty: 1, pack_unit: "kg", prices: { instamart: 195, blinkit: 205 } },
  { keywords: ["floor cleaner", "lizol"],      pack_qty: 1,    pack_unit: "l",     prices: { instamart: 195, blinkit: 199 } },
  { keywords: ["soap", "lifebuoy", "dettol"],  pack_qty: 1,    pack_unit: "pcs",   prices: { instamart: 45,  blinkit: 48  } },
  { keywords: ["shampoo"],                     pack_qty: 340,  pack_unit: "ml",    prices: { instamart: 245, blinkit: 255 } },
  { keywords: ["toothpaste", "colgate"],       pack_qty: 200,  pack_unit: "g",     prices: { instamart: 145, blinkit: 149 } },
  { keywords: ["toilet paper", "tissue"],      pack_qty: 4,    pack_unit: "pcs",   prices: { instamart: 95,  blinkit: 99  } },
  { keywords: ["sanitary", "pad", "whisper", "stayfree"], pack_qty: 8, pack_unit: "pcs", prices: { instamart: 95, blinkit: 99 } },
  { keywords: ["diaper", "huggies", "pampers"], pack_qty: 24, pack_unit: "pcs",    prices: { instamart: 545, blinkit: 559 } },
  { keywords: ["dustpro"],                     pack_qty: 1,    pack_unit: "pcs",   prices: { instamart: 65,  blinkit: 68  } },
  { keywords: ["microfiber", "duster"],        pack_qty: 1,    pack_unit: "pcs",   prices: { instamart: 95,  blinkit: 99  } },
  { keywords: ["broom"],                       pack_qty: 1,    pack_unit: "pcs",   prices: { instamart: 145, blinkit: 149 } },
];

/** Number of curated SKUs in the catalogue. */
export const CATALOG_SIZE: number = CATALOG.length;

/** Last time the catalogue was hand-edited (used for admin display). */
export const CATALOG_UPDATED_AT: string = "2026-05-06";

/**
 * Override entry sourced from the partner_prices DB table — when present
 * for an item it takes precedence over the curated CATALOG so suggestions
 * reflect today's actual partner prices instead of the hand-edited
 * "typical street" prices. See lib/partnerPrices.ts.
 */
export interface PriceOverride {
  pack_qty: number;
  pack_unit: string;
  prices: Partial<Record<Store, number>>;
}
export type PriceOverrideMap = Map<string, PriceOverride>;

function findEntry(itemName: string): CatalogEntry | undefined {
  const n = itemName.toLowerCase();
  return CATALOG.find(e => e.keywords.some(k => n.includes(k)));
}

function findOverride(
  itemName: string,
  overrides: PriceOverrideMap | null | undefined,
): PriceOverride | undefined {
  if (!overrides || overrides.size === 0) return undefined;
  const n = itemName.toLowerCase().trim();
  // Exact match on the (lowercased) item name first — that's what the
  // refresh job stores.
  const exact = overrides.get(n);
  if (exact) return exact;
  // Fall back to the longest matching key as a substring so "basmati rice"
  // still hits a row stored as "basmati".
  let best: PriceOverride | undefined;
  let bestLen = 0;
  for (const [key, val] of overrides) {
    if (n.includes(key) && key.length > bestLen) {
      best = val;
      bestLen = key.length;
    }
  }
  return best;
}

/**
 * Heuristic fallback when an item isn't catalogued — assume one pack of the
 * receipt's own unit at a typical mid-range price so the UI still shows
 * something sensible (and we never display fractional quantities).
 */
function fallbackEntry(unit: string): CatalogEntry {
  const u = unit.toLowerCase();
  if (u === "kg" || u === "g")    return { keywords: [], pack_qty: 1, pack_unit: "kg",  prices: { instamart: 95,  blinkit: 99  } };
  if (u === "l" || u === "ml")    return { keywords: [], pack_qty: 1, pack_unit: "l",   prices: { instamart: 110, blinkit: 115 } };
  if (u === "dozen")              return { keywords: [], pack_qty: 12, pack_unit: "pcs", prices: { instamart: 110, blinkit: 115 } };
  return                                  { keywords: [], pack_qty: 1, pack_unit: "pcs", prices: { instamart: 65,  blinkit: 68  } };
}

/**
 * Convert a need expressed in the receipt's unit to the catalogue's pack
 * unit. Handles the common kg↔g and l↔ml swaps; returns the need as-is when
 * units are compatible or unknown.
 */
function convertNeed(need: number, fromUnit: string, toUnit: string): number {
  const f = fromUnit.toLowerCase();
  const t = toUnit.toLowerCase();
  if (f === t) return need;
  if (f === "g"  && t === "kg") return need / 1000;
  if (f === "kg" && t === "g")  return need * 1000;
  if (f === "ml" && t === "l")  return need / 1000;
  if (f === "l"  && t === "ml") return need * 1000;
  if (f === "dozen" && t === "pcs") return need * 12;
  if (f === "pcs"   && t === "dozen") return need / 12;
  return need; // best effort — UI will still show a whole pack
}

/**
 * Compute per-partner pack offers for a single restock requirement.
 * `need` is the qty the user still needs in `unit`. Returns one offer per
 * partner with packs_needed (always rounded UP to a whole pack), unit_price
 * and line_total.
 */
export function computePackOffers(
  itemName: string,
  unit: string,
  need: number,
  overrides?: PriceOverrideMap | null,
): PackOffer[] {
  const curated = findEntry(itemName) ?? fallbackEntry(unit);
  const override = findOverride(itemName, overrides);
  // Override wins on pack size & per-store price; curated fills any gaps
  // (e.g. live feed only had instamart price for this SKU).
  const pack_qty = override?.pack_qty ?? curated.pack_qty;
  const pack_unit = override?.pack_unit ?? curated.pack_unit;
  // If the user already has more than they need, we still show one pack so
  // the "already stocked" rows render an offer (price reference + buy link).
  const safeNeed = need > 0 ? need : 0;
  const stores: Store[] = ["instamart", "blinkit"];
  return stores.map((store): PackOffer => {
    const needInPackUnit = convertNeed(safeNeed, unit, pack_unit);
    const packs = safeNeed > 0
      ? Math.max(1, Math.ceil(needInPackUnit / pack_qty))
      : 0;
    const unit_price = override?.prices[store] ?? curated.prices[store];
    return {
      store,
      pack_qty,
      pack_unit,
      packs_needed: packs,
      unit_price,
      line_total: packs * unit_price,
    };
  });
}
