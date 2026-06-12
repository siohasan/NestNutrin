// ─── Product name + unit standardisation ───────────────────────────────────────
// Smart Shopping suggestions are built from scanned receipt items, whose names
// AND units are messy: brand prefixes, pack sizes, spelling/casing/language
// variants, and the same product recorded in different units ("Milk 500 ml" vs
// "milk 1 L", "eggs 0.7 kg" vs "egg 12 pcs"). Left alone, every variant becomes
// its own recommendation row. This module collapses them into a single canonical
// Standard_Name, a coarse category, and ONE canonical unit per product so the
// list shows one clean, decision-ready row per product.
//
// Matching is keyword-based (intelligent), not exact: we normalise the raw name
// (drop brand/pack/quantity noise) then look for product keywords. RULES are
// evaluated in order, so more specific/compound entries (e.g. "coconut milk",
// "coriander powder", "face cream") MUST come before their generic counterparts
// ("milk", "coriander", "cream").

export type ProductCategory =
  | "Protein"
  | "Vegetables"
  | "Fruits"
  | "Dairy"
  | "Staples"
  | "Cooking Ingredients"
  | "Ready-to-Eat / Snacks"
  | "Beverages"
  | "Cleaning & Household"
  | "Personal Care";

// Canonical unit token a product should be measured in. We only ever display
// base units (kg / l / pcs); the token here just fixes the *dimension* so all
// variants of a product converge (eggs always counted, milk always volume).
export type CanonicalUnit = "kg" | "l" | "pcs";

export interface StandardProduct {
  standardName: string;
  category: ProductCategory | null;
  unit: CanonicalUnit;
}

interface Rule {
  keywords: string[];
  standard: string;
  category: ProductCategory;
  unit: CanonicalUnit;
}

// Descriptors that carry no product identity — brands are not enumerable, but
// these generic adjectives / packaging words are, and stripping them lets the
// keyword pass focus on the actual product noun.
const NOISE_WORDS = new Set<string>([
  "fresh", "organic", "premium", "value", "economy", "combo", "imported",
  "local", "branded", "brand", "natural", "pure", "farm", "desi", "country",
  "frozen", "chilled", "raw", "whole", "half", "cut", "cuts", "boneless",
  "bone", "large", "small", "medium", "big", "xl", "jumbo", "family", "saver",
  "mega", "new", "special", "classic", "original", "regular", "extra",
  "double", "light", "lite", "diet", "assorted", "mixed", "select", "choice",
  "pack", "packet", "packets", "pkt", "tub", "bottle", "bottles", "can",
  "cans", "tin", "tins", "box", "boxes", "bag", "bags", "pouch", "carton",
  "jar", "sachet", "refill",
  "kg", "kgs", "g", "gm", "gms", "gram", "grams", "ltr", "l", "ml", "litre",
  "liter", "liters", "litres", "pcs", "pc", "piece", "pieces", "dozen",
  "dozens", "nos", "no", "unit", "units", "approx", "per", "of", "the", "and",
]);

// Order matters: first match wins. Compounds first, generics last.
const RULES: Rule[] = [
  // ── Specific compounds that would otherwise be swallowed by a generic word ──
  { keywords: ["coconut oil"], standard: "Coconut Oil", category: "Cooking Ingredients", unit: "l" },
  { keywords: ["coconut water"], standard: "Coconut Water", category: "Beverages", unit: "l" },
  { keywords: ["coconut milk"], standard: "Coconut Milk", category: "Dairy", unit: "l" },
  { keywords: ["coconut powder", "desiccated coconut", "scraped coconut", "grated coconut"], standard: "Coconut", category: "Cooking Ingredients", unit: "kg" },
  { keywords: ["buttermilk", "butter milk", "chaas", "chaach", "chaaj"], standard: "Buttermilk", category: "Dairy", unit: "l" },
  { keywords: ["condensed milk"], standard: "Condensed Milk", category: "Dairy", unit: "kg" },
  { keywords: ["milk powder", "milkpowder"], standard: "Milk Powder", category: "Dairy", unit: "kg" },
  { keywords: ["face cream", "body cream", "hand cream", "cold cream", "lotion", "moisturizer", "moisturiser"], standard: "Skin Cream / Lotion", category: "Personal Care", unit: "pcs" },
  { keywords: ["coriander powder", "dhania powder"], standard: "Coriander Powder", category: "Cooking Ingredients", unit: "kg" },
  { keywords: ["chilli powder", "chili powder", "red chilli", "lal mirch", "mirchi powder"], standard: "Chilli Powder", category: "Cooking Ingredients", unit: "kg" },
  { keywords: ["green chilli", "green chili", "hari mirch"], standard: "Green Chilli", category: "Vegetables", unit: "kg" },
  { keywords: ["bell pepper", "capsicum", "shimla mirch", "shimla"], standard: "Capsicum", category: "Vegetables", unit: "kg" },
  { keywords: ["instant noodles", "cup noodles", "maggi", "ramen"], standard: "Instant Noodles", category: "Ready-to-Eat / Snacks", unit: "pcs" },

  // ── Protein ──
  { keywords: ["chicken", "murgh", "broiler"], standard: "Chicken", category: "Protein", unit: "kg" },
  { keywords: ["mutton", "lamb", "goat", "gosht"], standard: "Mutton", category: "Protein", unit: "kg" },
  { keywords: ["beef"], standard: "Beef", category: "Protein", unit: "kg" },
  { keywords: ["prawn", "prawns", "shrimp", "shrimps"], standard: "Prawns", category: "Protein", unit: "kg" },
  { keywords: ["fish", "fillet", "tilapia", "salmon", "tuna", "mackerel", "sardine", "pomfret", "seer", "basa", "hamour", "king fish", "kingfish"], standard: "Fish", category: "Protein", unit: "kg" },
  { keywords: ["egg", "eggs", "anda", "ande"], standard: "Eggs", category: "Protein", unit: "pcs" },

  // ── Dairy ──
  { keywords: ["milk", "doodh"], standard: "Milk", category: "Dairy", unit: "l" },
  { keywords: ["curd", "yogurt", "yoghurt", "dahi", "greek yogurt"], standard: "Curd", category: "Dairy", unit: "kg" },
  { keywords: ["paneer", "cottage cheese"], standard: "Paneer", category: "Dairy", unit: "kg" },
  { keywords: ["cheese"], standard: "Cheese", category: "Dairy", unit: "kg" },
  { keywords: ["butter"], standard: "Butter", category: "Dairy", unit: "kg" },
  { keywords: ["ghee"], standard: "Ghee", category: "Dairy", unit: "kg" },
  { keywords: ["cream", "malai"], standard: "Cream", category: "Dairy", unit: "l" },

  // ── Cooking Ingredients (oils, spices, condiments) ──
  { keywords: ["olive oil"], standard: "Olive Oil", category: "Cooking Ingredients", unit: "l" },
  { keywords: ["mustard oil", "sarson oil"], standard: "Mustard Oil", category: "Cooking Ingredients", unit: "l" },
  { keywords: ["sunflower oil", "vegetable oil", "cooking oil", "refined oil", "oil"], standard: "Cooking Oil", category: "Cooking Ingredients", unit: "l" },
  { keywords: ["turmeric", "haldi"], standard: "Turmeric", category: "Cooking Ingredients", unit: "kg" },
  { keywords: ["cumin", "jeera"], standard: "Cumin", category: "Cooking Ingredients", unit: "kg" },
  { keywords: ["garam masala"], standard: "Garam Masala", category: "Cooking Ingredients", unit: "kg" },
  { keywords: ["black pepper", "pepper", "kali mirch"], standard: "Pepper", category: "Cooking Ingredients", unit: "kg" },
  { keywords: ["mustard", "rai", "sarson"], standard: "Mustard", category: "Cooking Ingredients", unit: "kg" },
  { keywords: ["masala", "spice", "spices"], standard: "Masala", category: "Cooking Ingredients", unit: "kg" },
  { keywords: ["salt", "namak"], standard: "Salt", category: "Cooking Ingredients", unit: "kg" },
  { keywords: ["vinegar"], standard: "Vinegar", category: "Cooking Ingredients", unit: "l" },
  { keywords: ["ketchup", "tomato sauce", "sauce"], standard: "Sauce / Ketchup", category: "Cooking Ingredients", unit: "kg" },
  { keywords: ["honey", "shahad"], standard: "Honey", category: "Cooking Ingredients", unit: "kg" },

  // ── Staples ──
  { keywords: ["basmati", "rice", "chawal"], standard: "Rice", category: "Staples", unit: "kg" },
  { keywords: ["atta", "whole wheat flour", "wheat flour", "wheat"], standard: "Atta", category: "Staples", unit: "kg" },
  { keywords: ["maida", "all purpose flour", "refined flour"], standard: "Maida", category: "Staples", unit: "kg" },
  { keywords: ["besan", "gram flour"], standard: "Besan", category: "Staples", unit: "kg" },
  { keywords: ["sooji", "rava", "semolina"], standard: "Sooji", category: "Staples", unit: "kg" },
  { keywords: ["flour"], standard: "Flour", category: "Staples", unit: "kg" },
  { keywords: ["sugar", "cheeni", "shakkar"], standard: "Sugar", category: "Staples", unit: "kg" },
  { keywords: ["jaggery", "gur"], standard: "Jaggery", category: "Staples", unit: "kg" },
  { keywords: ["toor dal", "tur dal", "arhar"], standard: "Toor Dal", category: "Staples", unit: "kg" },
  { keywords: ["moong dal", "green gram"], standard: "Moong Dal", category: "Staples", unit: "kg" },
  { keywords: ["masoor dal", "red lentil", "red lentils"], standard: "Masoor Dal", category: "Staples", unit: "kg" },
  { keywords: ["urad dal", "black gram"], standard: "Urad Dal", category: "Staples", unit: "kg" },
  { keywords: ["chana dal", "bengal gram"], standard: "Chana Dal", category: "Staples", unit: "kg" },
  { keywords: ["chickpea", "chickpeas", "kabuli chana", "garbanzo", "chana"], standard: "Chickpea", category: "Staples", unit: "kg" },
  { keywords: ["rajma", "kidney bean", "kidney beans"], standard: "Rajma", category: "Staples", unit: "kg" },
  { keywords: ["dal", "lentil", "lentils"], standard: "Dal", category: "Staples", unit: "kg" },
  { keywords: ["batter", "dosa batter", "idli batter"], standard: "Batter Mix", category: "Staples", unit: "kg" },
  { keywords: ["oats", "oat"], standard: "Oats", category: "Staples", unit: "kg" },
  { keywords: ["poha"], standard: "Poha", category: "Staples", unit: "kg" },
  { keywords: ["pasta", "macaroni", "noodles", "vermicelli", "sevai"], standard: "Pasta / Noodles", category: "Staples", unit: "kg" },
  { keywords: ["bread", "pav", "bun", "buns"], standard: "Bread", category: "Staples", unit: "pcs" },

  // ── Vegetables ──
  { keywords: ["onion", "pyaz", "pyaaz", "shallot", "shallots"], standard: "Onion", category: "Vegetables", unit: "kg" },
  { keywords: ["tomato", "tomatoes", "tamatar"], standard: "Tomato", category: "Vegetables", unit: "kg" },
  { keywords: ["potato", "potatoes", "aloo", "aalu"], standard: "Potato", category: "Vegetables", unit: "kg" },
  { keywords: ["garlic", "lehsun", "lasun"], standard: "Garlic", category: "Vegetables", unit: "kg" },
  { keywords: ["ginger", "adrak"], standard: "Ginger", category: "Vegetables", unit: "kg" },
  { keywords: ["carrot", "carrots", "gajar"], standard: "Carrot", category: "Vegetables", unit: "kg" },
  { keywords: ["cabbage", "patta gobi"], standard: "Cabbage", category: "Vegetables", unit: "kg" },
  { keywords: ["cauliflower", "gobi", "phool gobi"], standard: "Cauliflower", category: "Vegetables", unit: "kg" },
  { keywords: ["spinach", "palak"], standard: "Spinach", category: "Vegetables", unit: "kg" },
  { keywords: ["coriander", "cilantro", "dhania", "kothmir"], standard: "Coriander Leaves", category: "Vegetables", unit: "pcs" },
  { keywords: ["curry leaves", "kadi patta", "kari patta"], standard: "Curry Leaves", category: "Vegetables", unit: "pcs" },
  { keywords: ["mint", "pudina"], standard: "Mint", category: "Vegetables", unit: "pcs" },
  { keywords: ["beans", "french beans"], standard: "Beans", category: "Vegetables", unit: "kg" },
  { keywords: ["peas", "matar", "mutter"], standard: "Peas", category: "Vegetables", unit: "kg" },
  { keywords: ["brinjal", "eggplant", "aubergine", "baingan", "baigan"], standard: "Brinjal", category: "Vegetables", unit: "kg" },
  { keywords: ["okra", "lady finger", "ladies finger", "bhindi"], standard: "Okra", category: "Vegetables", unit: "kg" },
  { keywords: ["cucumber", "kheera", "khira"], standard: "Cucumber", category: "Vegetables", unit: "kg" },
  { keywords: ["bottle gourd", "lauki", "dudhi"], standard: "Bottle Gourd", category: "Vegetables", unit: "kg" },
  { keywords: ["pumpkin", "kaddu"], standard: "Pumpkin", category: "Vegetables", unit: "kg" },
  { keywords: ["mushroom", "mushrooms"], standard: "Mushroom", category: "Vegetables", unit: "kg" },
  { keywords: ["beetroot", "beet"], standard: "Beetroot", category: "Vegetables", unit: "kg" },
  { keywords: ["radish", "mooli"], standard: "Radish", category: "Vegetables", unit: "kg" },
  { keywords: ["drumstick"], standard: "Drumstick", category: "Vegetables", unit: "kg" },
  { keywords: ["chilli", "chili", "mirch"], standard: "Chilli", category: "Vegetables", unit: "kg" },

  // ── Fruits ──
  { keywords: ["banana", "kela"], standard: "Banana", category: "Fruits", unit: "pcs" },
  { keywords: ["apple", "apples", "seb"], standard: "Apple", category: "Fruits", unit: "kg" },
  { keywords: ["mandarin", "mandarine", "tangerine", "clementine", "kinnow"], standard: "Orange", category: "Fruits", unit: "kg" },
  { keywords: ["orange", "oranges", "santra"], standard: "Orange", category: "Fruits", unit: "kg" },
  { keywords: ["mango", "mangoes", "aam"], standard: "Mango", category: "Fruits", unit: "kg" },
  { keywords: ["grapes", "angoor"], standard: "Grapes", category: "Fruits", unit: "kg" },
  { keywords: ["watermelon", "tarbooz"], standard: "Watermelon", category: "Fruits", unit: "pcs" },
  { keywords: ["papaya", "papita"], standard: "Papaya", category: "Fruits", unit: "kg" },
  { keywords: ["pomegranate", "anar"], standard: "Pomegranate", category: "Fruits", unit: "kg" },
  { keywords: ["pineapple"], standard: "Pineapple", category: "Fruits", unit: "pcs" },
  { keywords: ["guava", "amrood"], standard: "Guava", category: "Fruits", unit: "kg" },
  { keywords: ["strawberry", "strawberries"], standard: "Strawberry", category: "Fruits", unit: "kg" },
  { keywords: ["kiwi"], standard: "Kiwi", category: "Fruits", unit: "pcs" },
  { keywords: ["dates", "khajoor"], standard: "Dates", category: "Fruits", unit: "kg" },
  { keywords: ["lemon", "lime", "nimbu"], standard: "Lemon", category: "Fruits", unit: "pcs" },

  // ── Beverages ──
  { keywords: ["green tea", "tea", "chai", "tea bag", "tea bags"], standard: "Tea", category: "Beverages", unit: "kg" },
  { keywords: ["coffee"], standard: "Coffee", category: "Beverages", unit: "kg" },
  { keywords: ["juice"], standard: "Juice", category: "Beverages", unit: "l" },
  { keywords: ["soft drink", "cola", "pepsi", "coke", "sprite", "fanta", "soda", "mirinda"], standard: "Soft Drink", category: "Beverages", unit: "l" },
  { keywords: ["energy drink", "red bull", "redbull"], standard: "Energy Drink", category: "Beverages", unit: "l" },
  { keywords: ["mineral water", "drinking water", "water"], standard: "Water", category: "Beverages", unit: "l" },

  // ── Ready-to-Eat / Snacks ──
  { keywords: ["biscuit", "biscuits", "cookie", "cookies"], standard: "Biscuits", category: "Ready-to-Eat / Snacks", unit: "pcs" },
  { keywords: ["chips", "wafers", "kurkure", "lays"], standard: "Chips", category: "Ready-to-Eat / Snacks", unit: "pcs" },
  { keywords: ["chocolate", "choco"], standard: "Chocolate", category: "Ready-to-Eat / Snacks", unit: "pcs" },
  { keywords: ["namkeen", "mixture", "sev", "bhujia"], standard: "Namkeen", category: "Ready-to-Eat / Snacks", unit: "kg" },
  { keywords: ["cornflakes", "cereal", "muesli"], standard: "Cereal", category: "Ready-to-Eat / Snacks", unit: "kg" },
  { keywords: ["ice cream", "icecream"], standard: "Ice Cream", category: "Ready-to-Eat / Snacks", unit: "l" },
  { keywords: ["popcorn"], standard: "Popcorn", category: "Ready-to-Eat / Snacks", unit: "kg" },
  { keywords: ["rusk"], standard: "Rusk", category: "Ready-to-Eat / Snacks", unit: "kg" },
  { keywords: ["snack", "snacks"], standard: "Snacks", category: "Ready-to-Eat / Snacks", unit: "pcs" },

  // ── Cleaning & Household ──
  { keywords: ["detergent", "washing powder", "surf", "ariel", "tide", "washing liquid"], standard: "Detergent", category: "Cleaning & Household", unit: "kg" },
  { keywords: ["dishwash", "dish wash", "dish soap", "vim"], standard: "Dishwash", category: "Cleaning & Household", unit: "pcs" },
  { keywords: ["toilet cleaner", "harpic"], standard: "Toilet Cleaner", category: "Cleaning & Household", unit: "l" },
  { keywords: ["floor cleaner", "lizol", "phenyl", "cleaner"], standard: "Floor Cleaner", category: "Cleaning & Household", unit: "l" },
  { keywords: ["tissue", "tissues", "napkin", "napkins", "paper towel", "toilet paper", "tissue paper"], standard: "Tissue", category: "Cleaning & Household", unit: "pcs" },
  { keywords: ["garbage bag", "trash bag", "bin bag", "garbage bags"], standard: "Garbage Bags", category: "Cleaning & Household", unit: "pcs" },
  { keywords: ["mosquito", "repellent", "all out", "good knight", "mortein"], standard: "Mosquito Repellent", category: "Cleaning & Household", unit: "pcs" },
  { keywords: ["aluminium foil", "aluminum foil", "foil", "cling film", "cling wrap"], standard: "Foil / Cling Wrap", category: "Cleaning & Household", unit: "pcs" },
  { keywords: ["fabric softener", "comfort"], standard: "Fabric Softener", category: "Cleaning & Household", unit: "l" },

  // ── Personal Care ──
  { keywords: ["shampoo"], standard: "Shampoo", category: "Personal Care", unit: "pcs" },
  { keywords: ["conditioner"], standard: "Conditioner", category: "Personal Care", unit: "pcs" },
  { keywords: ["hand wash", "handwash", "body wash", "bath soap", "soap"], standard: "Soap / Body Wash", category: "Personal Care", unit: "pcs" },
  { keywords: ["toothpaste", "colgate"], standard: "Toothpaste", category: "Personal Care", unit: "pcs" },
  { keywords: ["toothbrush"], standard: "Toothbrush", category: "Personal Care", unit: "pcs" },
  { keywords: ["sanitary", "sanitary pad", "whisper", "stayfree"], standard: "Sanitary Pads", category: "Personal Care", unit: "pcs" },
  { keywords: ["razor", "shaving", "gillette"], standard: "Razor / Shaving", category: "Personal Care", unit: "pcs" },
  { keywords: ["deodorant", "deo", "perfume"], standard: "Deodorant / Perfume", category: "Personal Care", unit: "pcs" },
  { keywords: ["diaper", "diapers", "pampers"], standard: "Diapers", category: "Personal Care", unit: "pcs" },
];

function titleCase(s: string): string {
  return s
    .split(" ")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// Strip accents, punctuation, brand/pack/quantity noise → bag of product words.
function normalize(raw: string): string {
  const base = raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ");
  const tokens = base
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .filter((t) => !/\d/.test(t)) // drops "500g", "1kg", "2", "x2", counts
    .filter((t) => !NOISE_WORDS.has(t));
  return tokens.join(" ");
}

// Whole-word / whole-phrase containment (so "buttermilk" never matches "milk").
function phraseMatch(norm: string, keyword: string): boolean {
  return ` ${norm} `.includes(` ${keyword} `);
}

/**
 * Map a raw receipt/product name to a canonical Standard_Name + category + unit.
 * Uses keyword matching, not exact matching, so brand/pack/spelling variants of
 * the same product collapse to one name. Falls back to a cleaned title-cased
 * name (with caller category + a best-guess unit) when no rule matches.
 */
export function standardizeProduct(
  rawName: string,
  fallbackCategory: string | null = null,
  fallbackUnit: string | null = null,
): StandardProduct {
  const norm = normalize(rawName);
  if (!norm) {
    return {
      standardName: rawName.trim() || "Item",
      category: coerceCategory(fallbackCategory),
      unit: baseUnitFor(normalizeUnit(fallbackUnit ?? "pcs").dim),
    };
  }
  for (const rule of RULES) {
    if (rule.keywords.some((kw) => phraseMatch(norm, kw))) {
      return { standardName: rule.standard, category: rule.category, unit: rule.unit };
    }
  }
  return {
    standardName: titleCase(norm),
    category: coerceCategory(fallbackCategory),
    unit: baseUnitFor(normalizeUnit(fallbackUnit ?? "pcs").dim),
  };
}

// ─── Unit normalisation ─────────────────────────────────────────────────────────
export type UnitDim = "weight" | "volume" | "count";

export interface NormalizedUnit {
  unit: string; // canonical token: kg | g | l | ml | pcs | dozen
  dim: UnitDim;
  toBase: number; // multiply a quantity in `unit` to get the dimension's base
}

// Bases: weight → kg, volume → l, count → pcs.
const UNIT_TABLE: Record<string, { unit: string; dim: UnitDim; toBase: number }> = {
  kg: { unit: "kg", dim: "weight", toBase: 1 },
  kgs: { unit: "kg", dim: "weight", toBase: 1 },
  kilo: { unit: "kg", dim: "weight", toBase: 1 },
  kilos: { unit: "kg", dim: "weight", toBase: 1 },
  kilogram: { unit: "kg", dim: "weight", toBase: 1 },
  kilograms: { unit: "kg", dim: "weight", toBase: 1 },
  g: { unit: "g", dim: "weight", toBase: 0.001 },
  gm: { unit: "g", dim: "weight", toBase: 0.001 },
  gms: { unit: "g", dim: "weight", toBase: 0.001 },
  gram: { unit: "g", dim: "weight", toBase: 0.001 },
  grams: { unit: "g", dim: "weight", toBase: 0.001 },
  l: { unit: "l", dim: "volume", toBase: 1 },
  ltr: { unit: "l", dim: "volume", toBase: 1 },
  ltrs: { unit: "l", dim: "volume", toBase: 1 },
  litre: { unit: "l", dim: "volume", toBase: 1 },
  litres: { unit: "l", dim: "volume", toBase: 1 },
  liter: { unit: "l", dim: "volume", toBase: 1 },
  liters: { unit: "l", dim: "volume", toBase: 1 },
  ml: { unit: "ml", dim: "volume", toBase: 0.001 },
  milliliter: { unit: "ml", dim: "volume", toBase: 0.001 },
  millilitre: { unit: "ml", dim: "volume", toBase: 0.001 },
  pcs: { unit: "pcs", dim: "count", toBase: 1 },
  pc: { unit: "pcs", dim: "count", toBase: 1 },
  piece: { unit: "pcs", dim: "count", toBase: 1 },
  pieces: { unit: "pcs", dim: "count", toBase: 1 },
  nos: { unit: "pcs", dim: "count", toBase: 1 },
  no: { unit: "pcs", dim: "count", toBase: 1 },
  unit: { unit: "pcs", dim: "count", toBase: 1 },
  units: { unit: "pcs", dim: "count", toBase: 1 },
  ea: { unit: "pcs", dim: "count", toBase: 1 },
  each: { unit: "pcs", dim: "count", toBase: 1 },
  pack: { unit: "pcs", dim: "count", toBase: 1 },
  packet: { unit: "pcs", dim: "count", toBase: 1 },
  pkt: { unit: "pcs", dim: "count", toBase: 1 },
  dozen: { unit: "dozen", dim: "count", toBase: 12 },
  doz: { unit: "dozen", dim: "count", toBase: 12 },
};

/**
 * Normalise a raw unit string to a canonical token, its dimension and the
 * factor to reach that dimension's base unit. Unknown / blank units fall back
 * to count (pcs), which is the safest assumption for an uncounted line item.
 */
export function normalizeUnit(raw: string | null | undefined): NormalizedUnit {
  const key = (raw ?? "").toLowerCase().trim().replace(/[^a-z]/g, "");
  return UNIT_TABLE[key] ?? { unit: "pcs", dim: "count", toBase: 1 };
}

export function baseUnitFor(dim: UnitDim): CanonicalUnit {
  if (dim === "weight") return "kg";
  if (dim === "volume") return "l";
  return "pcs";
}

const VALID_CATEGORIES: ReadonlySet<string> = new Set<ProductCategory>([
  "Protein", "Vegetables", "Fruits", "Dairy", "Staples", "Cooking Ingredients",
  "Ready-to-Eat / Snacks", "Beverages", "Cleaning & Household", "Personal Care",
]);

function coerceCategory(c: string | null): ProductCategory | null {
  if (c && VALID_CATEGORIES.has(c)) return c as ProductCategory;
  return null;
}
