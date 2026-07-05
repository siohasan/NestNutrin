// Meal cost engine — turns a recipe's ingredient lines + a receipt-derived
// price ledger into a per-serving cost (₹) with a transparent breakdown
// and a confidence tier so the user can trust the number.
//
// Pricing waterfall (per ingredient):
//   1. Receipt ≤90 days  (tier "exact")
//   2. Receipt > 90 days  (tier "stale")
//   3. Seed reference price (tier "default")
//   4. Pantry tax — lumped together for spices/condiments
//   5. Skipped — qty unknown ("Curry leaves", "Salt to taste")

export type BaseUnit = "g" | "ml" | "pc";

export interface PriceEntry {
  name: string;
  unit: BaseUnit;
  unit_price: number;
  currency: string;
  source: "receipt";
  last_seen: string;
  samples: number;
  tier: 1 | 2;
}

export interface ParsedIngredient {
  raw: string;
  name: string;
  qty: number | null;
  unit: BaseUnit | null;
  // The quantity exactly as written in the recipe ("1 Cup", "2 tbsp",
  // "100g"). Kept for display so vague units (cup/tsp) that can't convert to
  // grams still show the amount the recipe called for, instead of nothing.
  measure: string | null;
}

export type CostTier = "exact" | "stale" | "default" | "pantry" | "missing";

export interface IngredientCost {
  raw: string;
  name: string;
  qty: number | null;
  unit: BaseUnit | null;
  measure: string | null;
  cost: number;
  tier: CostTier;
  source: string;
}

export interface MealCost {
  costPerServing: number;
  currency: string;
  confidence: "exact" | "estimate" | "partial";
  exactWeightPct: number;
  breakdown: IngredientCost[];
  pantryTax: number;
}

export const STALE_DAYS = 90;

// Pantry tax per currency — flat amount added per recipe to cover spices,
// oil, salt, water, condiments, etc. that aren't worth tracking individually.
const PANTRY_TAX: Record<string, number> = {
  INR: 4,
  AED: 0.20,
  USD: 0.05,
};

// FX rates: how many INR one unit of each currency is worth. Identical to
// pricebook.tsx FX_TO_INR. MUST stay in sync with utils/priceLookup.ts
// (api-server INR_PER) so a price recorded in one currency converts the same
// way everywhere. A ledger entry can be in a different currency than the user's
// display currency (buy in AED, view in INR), so we convert via INR as pivot.
const FX_TO_INR: Record<string, number> = {
  INR: 1,
  USD: 93,
  EUR: 89,
  GBP: 104,
  AED: 25.34,
};
export function convertCurrency(amount: number, from: string, to: string): number {
  const f = (from || "INR").toUpperCase();
  const t = (to || "INR").toUpperCase();
  if (f === t || !amount) return amount;
  const fromRate = FX_TO_INR[f] ?? 1;
  const toRate = FX_TO_INR[t] ?? 1;
  return (amount * fromRate) / toRate;
}

/**
 * Tier 5 seed prices in INR per base unit. Conservative Indian-retail
 * averages, refreshed quarterly. Only staples — anything missing here that
 * the user hasn't bought falls back to the pantry tax.
 */
const SEED_PRICES_INR: Record<string, { unit: BaseUnit; price: number }> = {
  // Grains & flours (₹/g)
  "rice": { unit: "g", price: 0.07 },
  "basmati rice": { unit: "g", price: 0.12 },
  "idli batter": { unit: "g", price: 0.06 },
  "dosa batter": { unit: "g", price: 0.06 },
  "wheat flour": { unit: "g", price: 0.05 },
  "atta": { unit: "g", price: 0.05 },
  "maida": { unit: "g", price: 0.05 },
  "rava": { unit: "g", price: 0.06 },
  "sooji": { unit: "g", price: 0.06 },
  "poha": { unit: "g", price: 0.08 },
  "rice flour": { unit: "g", price: 0.07 },
  "besan": { unit: "g", price: 0.10 },
  "sabudana": { unit: "g", price: 0.15 },
  // Pulses & lentils (₹/g)
  "toor dal": { unit: "g", price: 0.16 },
  "moong dal": { unit: "g", price: 0.14 },
  "chana dal": { unit: "g", price: 0.10 },
  "urad dal": { unit: "g", price: 0.18 },
  "masoor dal": { unit: "g", price: 0.12 },
  "rajma": { unit: "g", price: 0.16 },
  "chole": { unit: "g", price: 0.12 },
  "chickpeas": { unit: "g", price: 0.12 },
  "kabuli chana": { unit: "g", price: 0.12 },
  // Vegetables (₹/g or ₹/pc)
  "onion": { unit: "pc", price: 8 },
  "tomato": { unit: "pc", price: 6 },
  "potato": { unit: "pc", price: 8 },
  "carrot": { unit: "g", price: 0.05 },
  "cabbage": { unit: "g", price: 0.04 },
  "cauliflower": { unit: "pc", price: 40 },
  "ginger": { unit: "g", price: 0.20 },
  "garlic": { unit: "g", price: 0.30 },
  "chilli": { unit: "g", price: 0.20 },
  "green chilli": { unit: "g", price: 0.20 },
  "capsicum": { unit: "g", price: 0.10 },
  "spinach": { unit: "g", price: 0.05 },
  "palak": { unit: "g", price: 0.05 },
  "methi": { unit: "g", price: 0.06 },
  "beans": { unit: "g", price: 0.10 },
  "peas": { unit: "g", price: 0.15 },
  "matar": { unit: "g", price: 0.15 },
  // Dairy (₹/ml or ₹/g)
  "milk": { unit: "ml", price: 0.068 },
  "curd": { unit: "g", price: 0.08 },
  "yogurt": { unit: "g", price: 0.08 },
  "paneer": { unit: "g", price: 0.40 },
  "ghee": { unit: "ml", price: 0.65 },
  "butter": { unit: "g", price: 0.50 },
  "cheese": { unit: "g", price: 0.80 },
  "cream": { unit: "ml", price: 0.30 },
  // Protein (₹/g)
  "chicken": { unit: "g", price: 0.30 },
  "mutton": { unit: "g", price: 0.80 },
  "fish": { unit: "g", price: 0.40 },
  "prawn": { unit: "g", price: 0.60 },
  "egg": { unit: "pc", price: 8 },
  // Oils & fats
  "oil": { unit: "ml", price: 0.18 },
  "coconut oil": { unit: "ml", price: 0.30 },
  "mustard oil": { unit: "ml", price: 0.20 },
  // Sweeteners
  "sugar": { unit: "g", price: 0.05 },
  "jaggery": { unit: "g", price: 0.06 },
  "honey": { unit: "g", price: 0.50 },
  // Misc staples
  "coconut": { unit: "g", price: 0.15 },
  "coconut milk": { unit: "ml", price: 0.20 },
  "tamarind": { unit: "g", price: 0.40 },
  "sambar powder": { unit: "g", price: 0.60 },
  "garam masala": { unit: "g", price: 0.80 },
  "tea": { unit: "g", price: 0.40 },
  "coffee": { unit: "g", price: 0.80 },
  "biscuit": { unit: "g", price: 0.20 },
  "bread": { unit: "g", price: 0.10 },
  "groundnut": { unit: "g", price: 0.20 },
  "peanut": { unit: "g", price: 0.20 },
  "cashew": { unit: "g", price: 0.90 },
  "almond": { unit: "g", price: 1.00 },
};

/**
 * Tier 5 seed prices in AED per base unit. UAE retail (Carrefour / Lulu /
 * Union Coop averages, May 2026). Hand-curated rather than INR-converted
 * because UAE retail prices for many staples are structurally different.
 */
const SEED_PRICES_AED: Record<string, { unit: BaseUnit; price: number }> = {
  // Grains & flours (AED/g)
  "rice": { unit: "g", price: 0.006 },
  "basmati rice": { unit: "g", price: 0.014 },
  "wheat flour": { unit: "g", price: 0.005 },
  "atta": { unit: "g", price: 0.005 },
  "maida": { unit: "g", price: 0.005 },
  "rava": { unit: "g", price: 0.007 },
  "sooji": { unit: "g", price: 0.007 },
  "poha": { unit: "g", price: 0.010 },
  "rice flour": { unit: "g", price: 0.008 },
  "besan": { unit: "g", price: 0.012 },
  "idli batter": { unit: "g", price: 0.012 },
  "dosa batter": { unit: "g", price: 0.012 },
  // Pulses (AED/g)
  "toor dal": { unit: "g", price: 0.014 },
  "moong dal": { unit: "g", price: 0.013 },
  "chana dal": { unit: "g", price: 0.011 },
  "urad dal": { unit: "g", price: 0.016 },
  "masoor dal": { unit: "g", price: 0.012 },
  "rajma": { unit: "g", price: 0.018 },
  "chole": { unit: "g", price: 0.013 },
  "chickpeas": { unit: "g", price: 0.013 },
  // Vegetables (AED)
  "onion": { unit: "pc", price: 0.40 },
  "tomato": { unit: "pc", price: 0.35 },
  "potato": { unit: "pc", price: 0.50 },
  "carrot": { unit: "g", price: 0.005 },
  "cabbage": { unit: "g", price: 0.004 },
  "cauliflower": { unit: "pc", price: 4.50 },
  "ginger": { unit: "g", price: 0.018 },
  "garlic": { unit: "g", price: 0.025 },
  "chilli": { unit: "g", price: 0.020 },
  "green chilli": { unit: "g", price: 0.020 },
  "capsicum": { unit: "g", price: 0.012 },
  "spinach": { unit: "g", price: 0.008 },
  "palak": { unit: "g", price: 0.008 },
  "beans": { unit: "g", price: 0.012 },
  "peas": { unit: "g", price: 0.014 },
  // Dairy
  "milk": { unit: "ml", price: 0.007 },
  "curd": { unit: "g", price: 0.008 },
  "yogurt": { unit: "g", price: 0.008 },
  "paneer": { unit: "g", price: 0.045 },
  "ghee": { unit: "ml", price: 0.060 },
  "butter": { unit: "g", price: 0.040 },
  "cheese": { unit: "g", price: 0.060 },
  "cream": { unit: "ml", price: 0.030 },
  // Protein
  "chicken": { unit: "g", price: 0.030 },
  "mutton": { unit: "g", price: 0.085 },
  "fish": { unit: "g", price: 0.045 },
  "prawn": { unit: "g", price: 0.075 },
  "egg": { unit: "pc", price: 0.85 },
  // Oils
  "oil": { unit: "ml", price: 0.018 },
  "coconut oil": { unit: "ml", price: 0.030 },
  // Sweeteners
  "sugar": { unit: "g", price: 0.005 },
  "jaggery": { unit: "g", price: 0.008 },
  "honey": { unit: "g", price: 0.045 },
  // Misc
  "coconut": { unit: "g", price: 0.012 },
  "coconut milk": { unit: "ml", price: 0.020 },
  "tamarind": { unit: "g", price: 0.040 },
  "sambar powder": { unit: "g", price: 0.060 },
  "garam masala": { unit: "g", price: 0.080 },
  "tea": { unit: "g", price: 0.040 },
  "coffee": { unit: "g", price: 0.090 },
  "biscuit": { unit: "g", price: 0.018 },
  "bread": { unit: "g", price: 0.012 },
  "groundnut": { unit: "g", price: 0.020 },
  "peanut": { unit: "g", price: 0.020 },
  "cashew": { unit: "g", price: 0.100 },
  "almond": { unit: "g", price: 0.110 },
};

const SEED_TABLES: Record<string, Record<string, { unit: BaseUnit; price: number }>> = {
  INR: SEED_PRICES_INR,
  AED: SEED_PRICES_AED,
};

/**
 * Words that mean "qty unknown / pinch" — we count them as covered by
 * the pantry tax instead of demanding a number.
 */
const PANTRY_KEYWORDS = [
  "salt", "pepper", "water", "curry leaves", "coriander leaves", "mustard seeds",
  "cumin seeds", "jeera", "hing", "asafoetida", "turmeric", "haldi",
  "chilli powder", "coriander powder", "to taste", "for tempering", "for garnish",
];

/**
 * Lowercase + strip qualifier words so receipt names ("Organic Toor Dal 1kg")
 * and recipe lines ("Toor Dal 100g") collapse to the same lookup key. MUST
 * stay in sync with `canonicalize()` in api-server/src/routes/ingredientPrices.ts
 * — otherwise prices saved by the backend won't match here.
 */
/**
 * Receipt-label → recipe-name aliases. Applied AFTER the generic cleanup so
 * a UAE receipt line like "IND VEAL BONELESS" collapses to the same lookup
 * key as the recipe ingredient "beef". MUST stay in sync with the matching
 * table in `canonicalize()` (api-server/src/routes/ingredientPrices.ts) —
 * otherwise the backend stores a price under one key and the planner looks
 * it up under another.
 */
const NAME_ALIASES: Array<[RegExp, string]> = [
  // "Indian veal" / "ind veal boneless" / "veal with bone" → beef.
  // In GCC supermarkets "veal" is essentially young beef and shoppers buy it
  // interchangeably with beef cuts.
  [/\b(?:ind|indian)?\s*veal(?:\s+(?:boneless|with\s+bone|cubes|mince))?\b/, "beef"],
  // Pathiri / pathiri powder / pathiri podi → rice flour. Pathiri is finely
  // ground rice; receipts and recipes label it both ways.
  [/\bpath?iri(?:\s+(?:powder|podi|flour))?\b/, "rice flour"],
];

// Variant aliases: synonymous labels for the SAME meaningful variant. Applied
// AFTER plural-normalisation. Keeps the small-onion family distinct from the
// plain/big onion (which keys as "onion").
const VARIANT_ALIASES: Array<[RegExp, string]> = [
  [/\b(?:sambar onion|chinna vengayam|madras onion|pearl onion|shallot)\b/, "small onion"],
];

// Size-grade / packaging noise — stripped. "small"/"baby"/"mini" are NOT here
// (they distinguish the small-onion family); only default grades collapse so
// "big onion" → "onion". "whole" is NOT here either — it is meaningful
// (whole vs split dal, whole vs skim milk) and must stay in the key.
const CANON_NOISE =
  /\b(?:organic|fresh|farm|farmfresh|premium|pack|packet|packed|brand|branded|loose|natural|imported|local|grade|quality|value|economy|family|combo|assorted|select|big|large|jumbo|xl|xxl|extra)\b/g;

const CANON_SIZE_TOKENS =
  /\b\d+(?:\.\d+)?\s?(?:kgs?|kilograms?|kilo|gm?s?|grams?|mg|ltrs?|litres?|liters?|l|millilitres?|milliliters?|ml|pcs?|pieces?|packs?|packets?|dozen|nos?)\b/g;

const CANON_PLURAL_GUARD = new Set([
  "peas", "oats", "greens", "lentils", "molasses", "hummus", "couscous",
  "asparagus", "watercress",
]);

function canonSingularizeHead(s: string): string {
  if (!s) return s;
  const parts = s.split(" ");
  const i = parts.length - 1;
  const w = parts[i];
  if (!w || w.length <= 3) return s;
  if (CANON_PLURAL_GUARD.has(w)) return s;
  if (/(?:ss|us|is)$/.test(w)) return s;
  let sing = w;
  if (/ies$/.test(w)) sing = w.slice(0, -3) + "y";
  else if (/(?:ches|shes|xes|zes|ses)$/.test(w)) sing = w.slice(0, -2);
  else if (/oes$/.test(w)) sing = w.slice(0, -2);
  else if (/s$/.test(w)) sing = w.slice(0, -1);
  if (sing === w) return s;
  parts[i] = sing;
  return parts.join(" ");
}

/**
 * Lowercase + strip qualifier words so receipt names ("Organic Toor Dal 1kg")
 * and recipe lines ("Toor Dal 100g") collapse to the same lookup key. MUST stay
 * in sync with `canonicalize()` in api-server/src/utils/canonicalize.ts —
 * otherwise prices saved by the backend won't match here.
 */
export function canon(s: string): string {
  let cleaned = (s ?? "")
    .toLowerCase()
    .replace(/[®©™]/g, "")
    .replace(CANON_SIZE_TOKENS, " ")
    .replace(CANON_NOISE, " ")
    // Parens -> spaces (contents kept) so "(Split)"/"(Whole)" survive as
    // distinguishing qualifiers. Keep in sync with canonicalize() in api-server.
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return (s ?? "").toLowerCase().trim();
  for (const [pat, repl] of NAME_ALIASES) {
    if (pat.test(cleaned)) return repl;
  }
  cleaned = canonSingularizeHead(cleaned);
  for (const [pat, repl] of VARIANT_ALIASES) {
    if (pat.test(cleaned)) return repl;
  }
  return cleaned;
}

/**
 * Parse a recipe ingredient string like "Toor Dal 100g" or "Onion 1 pc"
 * into { name, qty, unit }. Returns null when the line has no useful name.
 */
export function parseIngredientLine(raw: string): ParsedIngredient | null {
  if (!raw || !raw.trim()) return null;
  const text = raw.trim();
  // Match a number (with optional decimal/fraction) + optional unit.
  // Examples: "100g", "1 pc", "2 tsp", "1.5 kg", "1/2 cup"
  const m = text.match(
    /(\d+(?:\.\d+)?(?:\/\d+)?)\s*(kg|kgs|g|gm|gms|gram|grams|kilogram|kilograms|l|ltr|litre|liter|ml|millilitre|milliliter|pc|pcs|piece|pieces|no|nos|unit|units|pack|packet|dozen|bunch|tablespoons|tablespoon|teaspoons|teaspoon|tsp|tbsp|cups|cup|small|medium|large|ball|sprig|inch)?\b/i,
  );
  let qty: number | null = null;
  let unit: BaseUnit | null = null;
  let measure: string | null = null;
  let name = text;
  if (m) {
    // The quantity exactly as written ("1 Cup", "100g") for display — kept even
    // when the unit is too vague (cup/tsp) to convert into grams below.
    measure = m[0].trim() || null;
    const numStr = m[1];
    let num: number;
    if (numStr.includes("/")) {
      const [a, b] = numStr.split("/").map(Number);
      num = b > 0 ? a / b : 0;
    } else {
      num = parseFloat(numStr);
    }
    const u = (m[2] ?? "").toLowerCase();
    name = (text.slice(0, m.index) + text.slice(m.index! + m[0].length)).trim();
    name = name.replace(/[,;]+$/g, "").trim();
    // Convert to base units; vague units (tsp/cup/small) leave qty null
    // so we route to pantry tax instead of guessing.
    if (u === "kg" || u === "kgs" || u === "kilogram" || u === "kilograms") {
      qty = num * 1000; unit = "g";
    } else if (u === "g" || u === "gm" || u === "gms" || u === "gram" || u === "grams") {
      qty = num; unit = "g";
    } else if (u === "l" || u === "ltr" || u === "litre" || u === "liter") {
      qty = num * 1000; unit = "ml";
    } else if (u === "ml" || u === "millilitre" || u === "milliliter") {
      qty = num; unit = "ml";
    } else if (u === "" || u === "pc" || u === "pcs" || u === "piece" || u === "pieces" ||
               u === "no" || u === "nos" || u === "unit" || u === "units" ||
               u === "pack" || u === "packet" || u === "bunch" ||
               // Size adjectives describe a COUNT of whole items — "4 large eggs",
               // "1 medium onion", "2 medium tomatoes" — so the number is a piece
               // count, not an un-priceable vague measure. Without this they fell
               // to the pantry tax and ignored the user's saved per-piece prices.
               u === "small" || u === "medium" || u === "large") {
      qty = num; unit = "pc";
    } else if (u === "dozen") {
      qty = num * 12; unit = "pc";
    } else if (u === "cup" || u === "cups") {
      // A "cup" is the staple measure for the main ingredients in Indian
      // cooking — dal, rice, flour, batter. Leaving it un-priceable dumped
      // those (often the biggest cost drivers) into the flat pantry tax, so
      // their per-kg price input disappeared. Convert with a conservative
      // density of 240 g/cup so they're priced per-kg like any other weight-
      // based line. 240 matches the nutrition parser (UNIT_TO_GRAMS.cup) and the
      // grocery aggregation, so the cost chip and the shopping quantity agree
      // for cup-measured staples. It's an estimate — `measure` still shows
      // "1 cup" and the user can override with their own price.
      qty = num * 240; unit = "g";
    } else if (u === "tbsp" || u === "tablespoon" || u === "tablespoons") {
      // Spoon measures convert to grams so fats like ghee/oil/butter price at
      // per-kg rates. Left un-priceable, "2 tablespoons ghee" matched a
      // receipt's whole-tin per-piece entry and billed the ENTIRE tin to one
      // dish (the AED 19 ghee line that made pongal cost 10× reality).
      qty = num * 15; unit = "g";
    } else if (u === "tsp" || u === "teaspoon" || u === "teaspoons") {
      qty = num * 5; unit = "g";
    } else if (u === "inch" || u === "inches") {
      qty = num * 10; unit = "g"; // ginger-style pieces ≈10g per inch
    } else if (u === "clove" || u === "cloves") {
      qty = num * 5; unit = "g";
    }
    // ball/sprig/pinch/handful → leave qty=null (genuinely vague size)
  }
  if (!name) name = text;
  return { raw, name, qty, unit, measure };
}

function isPantryItem(name: string): boolean {
  const n = canon(name);
  return PANTRY_KEYWORDS.some(k => n.includes(k));
}

/**
 * Returns true when the receipt entry's unit_price is so far above the seed
 * baseline that it's almost certainly an OCR mistake — the classic case being
 * a 1 kg bag of onions scanned as "1 pc, 16.99 AED" which would otherwise
 * poison every onion-based recipe with a wildly inflated cost.
 */
function isReceiptOutlier(
  receiptPrice: number,
  seedPrice: number | null,
): boolean {
  if (seedPrice == null || seedPrice <= 0) return false;
  // A receipt/price-book price more than 4× the reference for the same
  // ingredient (in the same unit) is treated as a data artifact — a small pack
  // priced high, a wrong unit, a multipack-as-one-piece, or a mis-scan. We drop
  // it so the cost falls back to the reference ("price list") price instead of
  // inflating the meal. The seed prices are currency-specific (AED seeds reflect
  // UAE retail), so a genuine local price sits ~1-2× and is never flagged; only
  // clearly-wrong entries (e.g. rice at 40 AED/kg, moong dal at 70 AED/kg) are.
  return receiptPrice > seedPrice * 4;
}

function lookupReceipt(
  ledger: PriceEntry[],
  name: string,
  unit: BaseUnit,
  currency: string,
): PriceEntry | null {
  const target = canon(name);
  // Collect every plausible match (exact name first, substring second).
  // Substring matches are real product variants — "small onion" (shallots,
  // expensive) vs "big onion" (cheap) vs plain "onion" — so we score them
  // by distance to the seed baseline rather than grabbing whichever the
  // ledger happens to list first.
  const exact: PriceEntry[] = [];
  const loose: PriceEntry[] = [];
  // Grams and millilitres are interchangeable for cooking liquids (density ≈ 1),
  // so a saved price in g still matches a recipe line in ml and vice-versa
  // (mirrors lookupSeed — otherwise saved oil/ghee/liquid prices were dropped).
  const unitOk = (a: BaseUnit) =>
    a === unit || ((a === "g" || a === "ml") && (unit === "g" || unit === "ml"));
  for (const p of ledger) {
    if (!unitOk(p.unit)) continue;
    if (p.name === target) exact.push(p);
    else if (p.name.includes(target) || target.includes(p.name)) loose.push(p);
  }
  const seed = lookupSeed(name, unit, currency);
  // The seed price is in the target `currency`, but a ledger entry may be in a
  // different currency, so compare in the target currency (no-op when they
  // already match, keeping behaviour identical for single-currency households).
  const inCurrency = (p: PriceEntry) => convertCurrency(p.unit_price, p.currency, currency);
  // Exact-name matches always win; only fall back to loose matches if none.
  const candidates = exact.length > 0 ? exact : loose;
  // Drop wildly-out-of-range entries (e.g. a 1 kg bag scanned as "1 pc").
  const sane = candidates.filter(p => !isReceiptOutlier(inCurrency(p), seed?.price ?? null));
  if (sane.length === 0) return null;
  if (sane.length === 1 || !seed) return sane[0];
  // Multiple plausible variants ⇒ pick the one closest to the seed price.
  // Ties broken by cheapest (a sane "everyday cooking" assumption).
  return sane.slice().sort((a, b) => {
    const da = Math.abs(inCurrency(a) - seed.price);
    const db = Math.abs(inCurrency(b) - seed.price);
    if (da !== db) return da - db;
    return inCurrency(a) - inCurrency(b);
  })[0];
}

function lookupSeed(
  name: string,
  unit: BaseUnit,
  currency: string,
): { price: number; key: string } | null {
  const target = canon(name);
  const table = SEED_TABLES[currency] ?? SEED_TABLES.INR;
  // Treat grams and millilitres as interchangeable (density ≈ 1 for cooking
  // liquids), so an oil/ghee seed listed per ml still matches a recipe line —
  // or a price-book entry — recorded in grams. Without this, oils entered in
  // grams had no reference, so the outlier guard couldn't catch a mistyped
  // per-gram price (e.g. olive oil at 0.25 AED/g ≈ 250 AED/kg).
  const unitOk = (a: BaseUnit) =>
    a === unit || ((a === "g" || a === "ml") && (unit === "g" || unit === "ml"));
  // Exact key first, then loose contains-match.
  if (table[target] && unitOk(table[target].unit)) {
    return { price: table[target].price, key: target };
  }
  for (const [key, val] of Object.entries(table)) {
    if (!unitOk(val.unit)) continue;
    if (target.includes(key) || key.includes(target)) {
      return { price: val.price, key };
    }
  }
  return null;
}

/**
 * Convert a (qty, unit) pair from a free-form input (kitchen item, shopping
 * row, etc.) into the canonical base unit + qty used by the price ledger.
 * Returns null for vague units (cup, tsp, box, packet) where we can't
 * meaningfully look up a unit price.
 */
export function toBaseUnit(
  qty: number,
  unit: string | null | undefined,
): { qty: number; unit: BaseUnit } | null {
  if (!isFinite(qty) || qty <= 0) return null;
  const u = (unit ?? "").toLowerCase().trim();
  if (u === "kg" || u === "kgs" || u === "kilogram" || u === "kilograms") return { qty: qty * 1000, unit: "g" };
  if (u === "g" || u === "gm" || u === "gms" || u === "gram" || u === "grams") return { qty, unit: "g" };
  if (u === "l" || u === "ltr" || u === "litre" || u === "liter" || u === "litres" || u === "liters") return { qty: qty * 1000, unit: "ml" };
  if (u === "ml" || u === "millilitre" || u === "milliliter") return { qty, unit: "ml" };
  if (u === "" || u === "pc" || u === "pcs" || u === "piece" || u === "pieces" ||
      u === "no" || u === "nos" || u === "unit" || u === "units" || u === "bunch") {
    return { qty, unit: "pc" };
  }
  if (u === "dozen") return { qty: qty * 12, unit: "pc" };
  // box / packet / pack — too variable to price reliably without weight.
  return null;
}

/**
 * Look up the unit price for a single ingredient, running the same
 * receipt → seed waterfall the meal-cost engine uses. Returns null when no
 * tier can produce a number (e.g. unknown ingredient with no receipt and
 * no seed entry).
 */
export function lookupIngredientPrice(
  name: string,
  unit: BaseUnit,
  ledger: PriceEntry[],
  currency: string,
): {
  unitPrice: number;
  currency: string;
  tier: "exact" | "stale" | "default";
  source: string;
} | null {
  const receipt = lookupReceipt(ledger, name, unit, currency);
  if (receipt) {
    return {
      // Convert into the requested display currency (no-op when they match).
      unitPrice: convertCurrency(receipt.unit_price, receipt.currency, currency),
      currency,
      tier: receipt.tier === 1 ? "exact" : "stale",
      source: receipt.tier === 1 ? `Your receipt · ${receipt.last_seen}` : `Older receipt · ${receipt.last_seen}`,
    };
  }
  const seed = lookupSeed(name, unit, currency);
  if (seed) {
    return {
      unitPrice: seed.price,
      currency,
      tier: "default",
      source: "Reference price",
    };
  }
  return null;
}

/**
 * Compute the cost of one serving of `recipeIngredients` using the price
 * waterfall. `recipeServings` is how many servings the ingredient list
 * represents (we divide at the end).
 */
export function computeMealCost(
  recipeIngredients: string[],
  recipeServings: number,
  ledger: PriceEntry[],
  currency: string = "INR",
  // Canonical ingredient names the user has explicitly flagged as pantry
  // staples they already keep at home. These are always excluded from the real
  // cost (rolled into the flat pantry tax), no matter what price is on file.
  pantryOverrides: Set<string> = new Set(),
): MealCost {
  const breakdown: IngredientCost[] = [];
  let totalCost = 0;
  let totalKnownWeight = 0;
  let totalRecipeWeight = 0;
  let exactWeight = 0;
  let pantryHits = 0;

  for (const raw of recipeIngredients ?? []) {
    const parsed = parseIngredientLine(raw);
    if (!parsed) continue;
    const { name, qty, unit, measure } = parsed;
    const canonName = canon(name);

    // (a) User marked this ingredient as a pantry staple they already own →
    // truly free. Unlike the automatic spice/salt pantry tax, an explicit
    // user override does NOT add to pantryHits, so flagging items can only ever
    // lower the meal cost (matches the "excluded from cost" promise in the UI).
    if (pantryOverrides.has(canonName)) {
      breakdown.push({
        raw, name, qty, unit, measure, cost: 0, tier: "pantry", source: "Pantry (you have it)",
      });
      continue;
    }

    // (b) Pantry staples (salt, water, curry leaves, everyday spices) ALWAYS
    // roll into the flat pantry tax — even when a receipt price exists. A
    // scanned bunch/pack/bottle price applied per-leaf or per-cup produced
    // absurd charges (curry leaves at AED 15.92, tap water at AED 0.48 in one
    // dish). These items are exactly what the pantry tax models.
    if (isPantryItem(name)) {
      pantryHits += 1;
      breakdown.push({
        raw, name, qty, unit, measure, cost: 0, tier: "pantry", source: "Pantry tax",
      });
      continue;
    }

    // (c) Honor an explicit user / receipt price for real ingredients. A line
    // with no unit is priced as a single flat amount (1 "pc"); otherwise
    // qty × per-unit price. This is what lets the main ingredients (dal,
    // rice, …) be priced instead of being buried in the pantry tax.
    const lookUnit: BaseUnit = unit ?? "pc";
    const lookQty = qty ?? 1;
    const receipt = lookupReceipt(ledger, name, lookUnit, currency);
    if (receipt) {
      // The ledger entry may be in a different currency than the target
      // `currency` (e.g. an AED receipt with an INR display); convert before
      // costing. No-op when they already match.
      const unitPrice = convertCurrency(receipt.unit_price, receipt.currency, currency);
      const cost = unitPrice * lookQty;
      const weight = lookUnit === "pc" ? lookQty * 50 : lookQty;
      totalCost += cost;
      totalRecipeWeight += weight;
      totalKnownWeight += weight;
      if (receipt.tier === 1) exactWeight += weight;
      breakdown.push({
        // Keep the original (possibly null) qty/unit for clean display.
        raw, name, qty, unit, measure, cost,
        tier: receipt.tier === 1 ? "exact" : "stale",
        source: receipt.tier === 1
          ? `Your receipt · ${receipt.last_seen}`
          : `Your older receipt · ${receipt.last_seen}`,
      });
      continue;
    }

    // (d) No explicit price and no parseable quantity ("a pinch", "for
    // garnish", "sufficient for frying") → the small flat pantry tax.
    if (qty == null || unit == null) {
      pantryHits += 1;
      breakdown.push({
        raw, name, qty, unit, measure, cost: 0, tier: "pantry", source: "Pantry tax",
      });
      continue;
    }

    const weight = unit === "pc" ? qty * 50 : qty; // rough weight proxy for pc
    totalRecipeWeight += weight;

    // (d) Seed reference price (currency-specific table).
    const seed = lookupSeed(name, unit, currency);
    if (seed) {
      const cost = seed.price * qty;
      totalCost += cost;
      totalKnownWeight += weight;
      breakdown.push({
        raw, name, qty, unit, measure, cost, tier: "default", source: "Default price",
      });
      continue;
    }
    // (e) Missing — well-formed line we just have no price for yet.
    breakdown.push({
      raw, name, qty, unit, measure, cost: 0, tier: "missing", source: "No price yet",
    });
  }

  // Pantry tax — currency-specific cap; proportional to pantry hits.
  const taxCap = PANTRY_TAX[currency] ?? PANTRY_TAX.INR;
  const taxPerHit = taxCap / 3;
  const pantryTax = pantryHits > 0 ? Math.min(taxCap, pantryHits * taxPerHit) : 0;
  totalCost += pantryTax;

  const servings = Math.max(1, Number(recipeServings) || 1);
  const costPerServing = Number.isFinite(totalCost / servings) ? totalCost / servings : 0;
  // The exact ratio is judged over the lines we could actually weigh AND price
  // (exact/stale/seed = totalKnownWeight), NOT the full recipe weight. Pantry-tax
  // lines carry no weight, and unpriced "missing" lines must not drag this ratio
  // down — a chutney/masala whose every real ingredient came from a recent
  // receipt should read "exact" even though it's mostly spices. Missing prices
  // are still surfaced separately via knownPct → "partial" below. Using
  // totalKnownWeight here changes only the confidence tier, never the cost.
  const exactWeightPct = totalKnownWeight > 0 ? exactWeight / totalKnownWeight : 0;
  const knownPct = totalRecipeWeight > 0 ? totalKnownWeight / totalRecipeWeight : 1;

  let confidence: MealCost["confidence"] = "exact";
  if (exactWeightPct < 0.7) confidence = "estimate";
  if (knownPct < 0.7) confidence = "partial";

  return {
    costPerServing: Math.round(costPerServing * 100) / 100,
    currency,
    confidence,
    exactWeightPct,
    breakdown,
    pantryTax,
  };
}

