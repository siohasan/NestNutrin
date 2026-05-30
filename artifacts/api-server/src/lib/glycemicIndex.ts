/**
 * Glycemic-index (GI) lookup + Indian-ingredient canonicalization.
 *
 * Two jobs:
 *  1. `resolveGI(name)` — return an approximate glycemic index (0–100) for an
 *     ingredient so glycemic load can be computed as `carbs × GI / 100` instead
 *     of the old `carbs / 2` heuristic (which silently assumed GI = 50 for
 *     everything). Unknown carb-bearing foods fall back to `DEFAULT_GI`.
 *  2. `aliasQuery(name)` — map common Indian ingredient names (urad dal, idli
 *     batter, paneer, ghee, atta…) to USDA FoodData Central-friendly search
 *     terms so they actually match a Foundation / SR-Legacy entry instead of
 *     returning nothing (which under-counts protein and calories).
 *
 * Both use the same normalize + longest-key-first substring matching so that
 * e.g. "basmati rice" wins over "rice" and "toor dal" wins over "dal".
 */

/** Medium GI used when a carb-bearing ingredient isn't in the table. */
export const DEFAULT_GI = 55;

function norm(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ─── Glycemic-index table ─────────────────────────────────────────────────────
// Values are typical published GI figures (glucose = 100 scale). Low-carb foods
// (meat, fish, eggs, oils, most spices, leafy veg) are given low GI values, but
// it barely matters because their carb contribution is ~0 and GL = carbs×GI/100.
const GI: Record<string, number> = {
  // Rice & rice-based
  "white rice": 73,
  "basmati rice": 58,
  "brown rice": 68,
  "red rice": 55,
  "idli rice": 70,
  "idli batter": 69,
  "dosa batter": 69,
  idli: 69,
  dosa: 69,
  rice: 73,
  "rice flour": 80,
  "rice flakes": 70,
  poha: 70,
  "puffed rice": 80,

  // Wheat & other flours / breads
  "whole wheat": 54,
  "wheat flour": 54,
  atta: 54,
  maida: 71,
  "all purpose flour": 71,
  flour: 60,
  bread: 75,
  naan: 71,
  bhature: 70,
  luchi: 70,
  puri: 70,
  paratha: 56,
  thepla: 56,
  chapati: 52,
  chapathi: 52,
  roti: 62,
  pasta: 50,
  noodles: 50,
  vermicelli: 58,
  semolina: 66,
  rava: 66,
  sooji: 66,
  upma: 66,
  oats: 55,
  barley: 28,
  quinoa: 53,

  // Millets
  ragi: 71,
  "finger millet": 71,
  bajra: 54,
  jowar: 62,
  millet: 67,

  // Pulses & legumes (mostly low GI)
  "toor dal": 29,
  "tur dal": 29,
  "arhar dal": 29,
  "moong dal": 38,
  "mung dal": 38,
  "masoor dal": 26,
  "chana dal": 8,
  "urad dal": 43,
  "black gram": 43,
  besan: 10,
  "gram flour": 10,
  lentils: 29,
  chickpeas: 28,
  "kabuli chana": 28,
  rajma: 24,
  "kidney beans": 24,
  dal: 30,

  // Tubers & starchy veg
  potato: 78,
  "sweet potato": 63,
  pumpkin: 75,
  beetroot: 64,
  carrot: 39,
  "green peas": 22,
  corn: 52,

  // Sugars & sweeteners
  glucose: 100,
  sugar: 65,
  jaggery: 65,
  honey: 61,

  // Dairy & fruit
  milk: 39,
  curd: 35,
  dahi: 35,
  yogurt: 35,
  banana: 51,
  apple: 36,
  mango: 51,
  grapes: 53,
  dates: 42,

  // Low-carb / negligible (kept low so GL stays ~0)
  chicken: 0,
  mutton: 0,
  fish: 0,
  egg: 0,
  paneer: 27,
  cheese: 0,
  ghee: 0,
  butter: 0,
  oil: 0,
  coconut: 45,
  "coconut milk": 40,
  onion: 15,
  tomato: 15,
};

const GI_KEYS = Object.keys(GI).sort((a, b) => b.length - a.length);

/**
 * Approximate glycemic index for an ingredient name. Returns `DEFAULT_GI`
 * (medium) when unknown so glycemic load is never null/zero for a carb-bearing
 * food. Direct match first, then longest-key-first substring match.
 */
export function resolveGI(name: string): number {
  const k = norm(name);
  if (!k) return DEFAULT_GI;
  if (GI[k] !== undefined) return GI[k];
  for (const gk of GI_KEYS) {
    if (k.includes(gk)) return GI[gk];
  }
  return DEFAULT_GI;
}

// ─── Indian ingredient → USDA query aliases ──────────────────────────────────
// Maps regional/colloquial names to descriptive terms that match a real USDA
// FoodData Central entry. Without this, names like "idli batter" or "toor dal"
// return nothing from USDA and the ingredient is dropped from the macro totals.
const ALIASES: Record<string, string> = {
  // Rice / batters
  "idli batter": "rice white cooked",
  "dosa batter": "rice white cooked",
  "idli rice": "rice white raw",
  idli: "rice white cooked",
  dosa: "rice white cooked",
  poha: "rice white raw",
  "rice flakes": "rice white raw",

  // Dals / legumes
  "toor dal": "pigeon peas mature seeds raw",
  "tur dal": "pigeon peas mature seeds raw",
  "arhar dal": "pigeon peas mature seeds raw",
  "moong dal": "mung beans mature seeds raw",
  "mung dal": "mung beans mature seeds raw",
  "masoor dal": "lentils raw",
  "chana dal": "chickpeas mature seeds raw",
  "kabuli chana": "chickpeas mature seeds raw",
  "urad dal": "black gram mature seeds raw",
  "black gram": "black gram mature seeds raw",
  rajma: "kidney beans mature seeds raw",
  besan: "chickpea flour besan",
  "gram flour": "chickpea flour besan",

  // Flours / grains
  atta: "wheat flour whole grain",
  maida: "wheat flour white all purpose",
  rava: "semolina",
  sooji: "semolina",
  ragi: "millet raw",
  bajra: "millet raw",
  jowar: "sorghum grain",

  // Dairy / fats
  paneer: "cheese queso fresco",
  ghee: "butter oil anhydrous",
  curd: "yogurt plain whole milk",
  dahi: "yogurt plain whole milk",

  // Produce / aromatics
  "green chilli": "peppers hot chili green raw",
  "green chillies": "peppers hot chili green raw",
  "curry leaves": "curry leaves",
  "grated coconut": "coconut meat raw",
  "coconut milk": "coconut milk raw",
  tamarind: "tamarinds raw",
  methi: "fenugreek leaves",
  "fenugreek leaves": "fenugreek leaves",

  // Spice blends — small quantities, map to a generic spice so they still match
  "sambar powder": "spices",
  "rasam powder": "spices",
  "garam masala": "spices",
  "biryani masala": "spices",
  "chole masala": "spices",
  "rajma masala": "spices",
};

const ALIAS_KEYS = Object.keys(ALIASES).sort((a, b) => b.length - a.length);

/**
 * USDA-friendly search query for an Indian ingredient name, or `null` when no
 * alias applies (caller should fall back to the normalized name). Direct match
 * first, then longest-key-first substring match.
 */
export function aliasQuery(name: string): string | null {
  const k = norm(name);
  if (!k) return null;
  if (ALIASES[k] !== undefined) return ALIASES[k];
  for (const ak of ALIAS_KEYS) {
    if (k.includes(ak)) return ALIASES[ak];
  }
  return null;
}
