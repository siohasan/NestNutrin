// ─── Product name standardisation ──────────────────────────────────────────────
// Smart Shopping suggestions are built from scanned receipt items, whose names
// are messy: brand prefixes, pack sizes, spelling/casing variants and language
// mixes mean the *same* product shows up as several rows ("Amul Taza Milk 1L",
// "milk", "Fresh Milk 500ml"). This module collapses those into a single
// canonical Standard_Name + a coarse category so the recommendation list shows
// one clean row per product.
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

export interface StandardProduct {
  standardName: string;
  category: ProductCategory | null;
}

interface Rule {
  keywords: string[];
  standard: string;
  category: ProductCategory;
}

// Descriptors that carry no product identity — brands are not enumerable, but
// these generic adjectives / packaging words are, and stripping them lets the
// keyword pass focus on the actual product noun.
const NOISE_WORDS = new Set<string>([
  // quality / marketing adjectives
  "fresh", "organic", "premium", "value", "economy", "combo", "imported",
  "local", "branded", "brand", "natural", "pure", "farm", "desi", "country",
  "frozen", "chilled", "raw", "whole", "half", "cut", "cuts", "boneless",
  "bone", "large", "small", "medium", "big", "xl", "jumbo", "family", "saver",
  "mega", "new", "special", "classic", "original", "regular", "extra",
  "double", "light", "lite", "diet", "assorted", "mixed", "select", "choice",
  // packaging / containers
  "pack", "packet", "packets", "pkt", "tub", "bottle", "bottles", "can",
  "cans", "tin", "tins", "box", "boxes", "bag", "bags", "pouch", "carton",
  "jar", "sachet", "refill", "combo",
  // units / counts (digit-bearing tokens are dropped separately)
  "kg", "kgs", "g", "gm", "gms", "gram", "grams", "ltr", "l", "ml", "litre",
  "liter", "liters", "litres", "pcs", "pc", "piece", "pieces", "dozen",
  "dozens", "nos", "no", "unit", "units", "approx", "per", "of", "the", "and",
]);

// Order matters: first match wins. Compounds first, generics last.
const RULES: Rule[] = [
  // ── Specific compounds that would otherwise be swallowed by a generic word ──
  { keywords: ["coconut oil"], standard: "Coconut Oil", category: "Cooking Ingredients" },
  { keywords: ["coconut water"], standard: "Coconut Water", category: "Beverages" },
  { keywords: ["coconut milk"], standard: "Coconut Milk", category: "Dairy" },
  { keywords: ["coconut powder", "desiccated coconut", "scraped coconut", "grated coconut"], standard: "Coconut", category: "Cooking Ingredients" },
  { keywords: ["buttermilk", "butter milk", "chaas", "chaach", "chaaj"], standard: "Buttermilk", category: "Dairy" },
  { keywords: ["condensed milk"], standard: "Condensed Milk", category: "Dairy" },
  { keywords: ["milk powder", "milkpowder"], standard: "Milk Powder", category: "Dairy" },
  { keywords: ["face cream", "body cream", "hand cream", "cold cream", "lotion", "moisturizer", "moisturiser"], standard: "Skin Cream / Lotion", category: "Personal Care" },
  { keywords: ["coriander powder", "dhania powder"], standard: "Coriander Powder", category: "Cooking Ingredients" },
  { keywords: ["chilli powder", "chili powder", "red chilli", "lal mirch", "mirchi powder"], standard: "Chilli Powder", category: "Cooking Ingredients" },
  { keywords: ["green chilli", "green chili", "hari mirch"], standard: "Green Chilli", category: "Vegetables" },
  { keywords: ["bell pepper", "capsicum", "shimla mirch", "shimla"], standard: "Capsicum", category: "Vegetables" },
  { keywords: ["instant noodles", "cup noodles", "maggi", "ramen"], standard: "Instant Noodles", category: "Ready-to-Eat / Snacks" },

  // ── Protein ──
  { keywords: ["chicken", "murgh", "broiler"], standard: "Chicken", category: "Protein" },
  { keywords: ["mutton", "lamb", "goat", "gosht"], standard: "Mutton", category: "Protein" },
  { keywords: ["beef"], standard: "Beef", category: "Protein" },
  { keywords: ["prawn", "prawns", "shrimp", "shrimps"], standard: "Prawns", category: "Protein" },
  { keywords: ["fish", "fillet", "tilapia", "salmon", "tuna", "mackerel", "sardine", "pomfret", "seer", "basa", "hamour", "king fish", "kingfish"], standard: "Fish", category: "Protein" },
  { keywords: ["egg", "eggs", "anda", "ande"], standard: "Eggs", category: "Protein" },

  // ── Dairy ──
  { keywords: ["milk", "doodh"], standard: "Milk", category: "Dairy" },
  { keywords: ["curd", "yogurt", "yoghurt", "dahi"], standard: "Curd", category: "Dairy" },
  { keywords: ["paneer", "cottage cheese"], standard: "Paneer", category: "Dairy" },
  { keywords: ["cheese"], standard: "Cheese", category: "Dairy" },
  { keywords: ["butter"], standard: "Butter", category: "Dairy" },
  { keywords: ["ghee"], standard: "Ghee", category: "Dairy" },
  { keywords: ["cream", "malai"], standard: "Cream", category: "Dairy" },

  // ── Cooking Ingredients (oils, spices, condiments) ──
  { keywords: ["olive oil"], standard: "Olive Oil", category: "Cooking Ingredients" },
  { keywords: ["mustard oil", "sarson oil"], standard: "Mustard Oil", category: "Cooking Ingredients" },
  { keywords: ["sunflower oil", "vegetable oil", "cooking oil", "refined oil", "oil"], standard: "Cooking Oil", category: "Cooking Ingredients" },
  { keywords: ["turmeric", "haldi"], standard: "Turmeric", category: "Cooking Ingredients" },
  { keywords: ["cumin", "jeera"], standard: "Cumin", category: "Cooking Ingredients" },
  { keywords: ["garam masala"], standard: "Garam Masala", category: "Cooking Ingredients" },
  { keywords: ["black pepper", "pepper", "kali mirch"], standard: "Pepper", category: "Cooking Ingredients" },
  { keywords: ["mustard", "rai", "sarson"], standard: "Mustard", category: "Cooking Ingredients" },
  { keywords: ["masala", "spice", "spices"], standard: "Masala", category: "Cooking Ingredients" },
  { keywords: ["salt", "namak"], standard: "Salt", category: "Cooking Ingredients" },
  { keywords: ["vinegar"], standard: "Vinegar", category: "Cooking Ingredients" },
  { keywords: ["ketchup", "tomato sauce", "sauce"], standard: "Sauce / Ketchup", category: "Cooking Ingredients" },
  { keywords: ["honey", "shahad"], standard: "Honey", category: "Cooking Ingredients" },

  // ── Staples ──
  { keywords: ["basmati", "rice", "chawal"], standard: "Rice", category: "Staples" },
  { keywords: ["atta", "whole wheat flour", "wheat flour", "wheat"], standard: "Atta", category: "Staples" },
  { keywords: ["maida", "all purpose flour", "refined flour"], standard: "Maida", category: "Staples" },
  { keywords: ["besan", "gram flour"], standard: "Besan", category: "Staples" },
  { keywords: ["sooji", "rava", "semolina"], standard: "Sooji", category: "Staples" },
  { keywords: ["flour"], standard: "Flour", category: "Staples" },
  { keywords: ["sugar", "cheeni", "shakkar"], standard: "Sugar", category: "Staples" },
  { keywords: ["jaggery", "gur"], standard: "Jaggery", category: "Staples" },
  { keywords: ["toor dal", "tur dal", "arhar"], standard: "Toor Dal", category: "Staples" },
  { keywords: ["moong dal", "green gram"], standard: "Moong Dal", category: "Staples" },
  { keywords: ["masoor dal", "red lentil", "red lentils"], standard: "Masoor Dal", category: "Staples" },
  { keywords: ["urad dal", "black gram"], standard: "Urad Dal", category: "Staples" },
  { keywords: ["chana dal", "bengal gram"], standard: "Chana Dal", category: "Staples" },
  { keywords: ["chickpea", "chickpeas", "kabuli chana", "garbanzo", "chana"], standard: "Chickpea", category: "Staples" },
  { keywords: ["rajma", "kidney bean", "kidney beans"], standard: "Rajma", category: "Staples" },
  { keywords: ["dal", "lentil", "lentils"], standard: "Dal", category: "Staples" },
  { keywords: ["batter", "dosa batter", "idli batter"], standard: "Batter Mix", category: "Staples" },
  { keywords: ["oats", "oat"], standard: "Oats", category: "Staples" },
  { keywords: ["poha"], standard: "Poha", category: "Staples" },
  { keywords: ["pasta", "macaroni", "noodles", "vermicelli", "sevai"], standard: "Pasta / Noodles", category: "Staples" },
  { keywords: ["bread", "pav", "bun", "buns"], standard: "Bread", category: "Staples" },

  // ── Vegetables ──
  { keywords: ["onion", "pyaz", "pyaaz", "shallot", "shallots"], standard: "Onion", category: "Vegetables" },
  { keywords: ["tomato", "tomatoes", "tamatar"], standard: "Tomato", category: "Vegetables" },
  { keywords: ["potato", "potatoes", "aloo", "aalu"], standard: "Potato", category: "Vegetables" },
  { keywords: ["garlic", "lehsun", "lasun"], standard: "Garlic", category: "Vegetables" },
  { keywords: ["ginger", "adrak"], standard: "Ginger", category: "Vegetables" },
  { keywords: ["carrot", "carrots", "gajar"], standard: "Carrot", category: "Vegetables" },
  { keywords: ["cabbage", "patta gobi"], standard: "Cabbage", category: "Vegetables" },
  { keywords: ["cauliflower", "gobi", "phool gobi"], standard: "Cauliflower", category: "Vegetables" },
  { keywords: ["spinach", "palak"], standard: "Spinach", category: "Vegetables" },
  { keywords: ["coriander", "cilantro", "dhania", "kothmir"], standard: "Coriander Leaves", category: "Vegetables" },
  { keywords: ["curry leaves", "kadi patta", "kari patta"], standard: "Curry Leaves", category: "Vegetables" },
  { keywords: ["mint", "pudina"], standard: "Mint", category: "Vegetables" },
  { keywords: ["beans", "french beans"], standard: "Beans", category: "Vegetables" },
  { keywords: ["peas", "matar", "mutter"], standard: "Peas", category: "Vegetables" },
  { keywords: ["brinjal", "eggplant", "aubergine", "baingan", "baigan"], standard: "Brinjal", category: "Vegetables" },
  { keywords: ["okra", "lady finger", "ladies finger", "bhindi"], standard: "Okra", category: "Vegetables" },
  { keywords: ["cucumber", "kheera", "khira"], standard: "Cucumber", category: "Vegetables" },
  { keywords: ["bottle gourd", "lauki", "dudhi"], standard: "Bottle Gourd", category: "Vegetables" },
  { keywords: ["pumpkin", "kaddu"], standard: "Pumpkin", category: "Vegetables" },
  { keywords: ["mushroom", "mushrooms"], standard: "Mushroom", category: "Vegetables" },
  { keywords: ["beetroot", "beet"], standard: "Beetroot", category: "Vegetables" },
  { keywords: ["radish", "mooli"], standard: "Radish", category: "Vegetables" },
  { keywords: ["drumstick"], standard: "Drumstick", category: "Vegetables" },
  { keywords: ["chilli", "chili", "mirch"], standard: "Chilli", category: "Vegetables" },

  // ── Fruits ──
  { keywords: ["banana", "kela"], standard: "Banana", category: "Fruits" },
  { keywords: ["apple", "apples", "seb"], standard: "Apple", category: "Fruits" },
  { keywords: ["orange", "oranges", "santra"], standard: "Orange", category: "Fruits" },
  { keywords: ["mango", "mangoes", "aam"], standard: "Mango", category: "Fruits" },
  { keywords: ["grapes", "angoor"], standard: "Grapes", category: "Fruits" },
  { keywords: ["watermelon", "tarbooz"], standard: "Watermelon", category: "Fruits" },
  { keywords: ["papaya", "papita"], standard: "Papaya", category: "Fruits" },
  { keywords: ["pomegranate", "anar"], standard: "Pomegranate", category: "Fruits" },
  { keywords: ["pineapple"], standard: "Pineapple", category: "Fruits" },
  { keywords: ["guava", "amrood"], standard: "Guava", category: "Fruits" },
  { keywords: ["strawberry", "strawberries"], standard: "Strawberry", category: "Fruits" },
  { keywords: ["kiwi"], standard: "Kiwi", category: "Fruits" },
  { keywords: ["dates", "khajoor"], standard: "Dates", category: "Fruits" },
  { keywords: ["lemon", "lime", "nimbu"], standard: "Lemon", category: "Fruits" },

  // ── Beverages ──
  { keywords: ["green tea", "tea", "chai", "tea bag", "tea bags"], standard: "Tea", category: "Beverages" },
  { keywords: ["coffee"], standard: "Coffee", category: "Beverages" },
  { keywords: ["juice"], standard: "Juice", category: "Beverages" },
  { keywords: ["soft drink", "cola", "pepsi", "coke", "sprite", "fanta", "soda", "mirinda"], standard: "Soft Drink", category: "Beverages" },
  { keywords: ["energy drink", "red bull", "redbull"], standard: "Energy Drink", category: "Beverages" },
  { keywords: ["mineral water", "drinking water", "water"], standard: "Water", category: "Beverages" },

  // ── Ready-to-Eat / Snacks ──
  { keywords: ["biscuit", "biscuits", "cookie", "cookies"], standard: "Biscuits", category: "Ready-to-Eat / Snacks" },
  { keywords: ["chips", "wafers", "kurkure", "lays"], standard: "Chips", category: "Ready-to-Eat / Snacks" },
  { keywords: ["chocolate", "choco"], standard: "Chocolate", category: "Ready-to-Eat / Snacks" },
  { keywords: ["namkeen", "mixture", "sev", "bhujia"], standard: "Namkeen", category: "Ready-to-Eat / Snacks" },
  { keywords: ["cornflakes", "cereal", "muesli"], standard: "Cereal", category: "Ready-to-Eat / Snacks" },
  { keywords: ["ice cream", "icecream"], standard: "Ice Cream", category: "Ready-to-Eat / Snacks" },
  { keywords: ["popcorn"], standard: "Popcorn", category: "Ready-to-Eat / Snacks" },
  { keywords: ["rusk"], standard: "Rusk", category: "Ready-to-Eat / Snacks" },
  { keywords: ["snack", "snacks"], standard: "Snacks", category: "Ready-to-Eat / Snacks" },

  // ── Cleaning & Household ──
  { keywords: ["detergent", "washing powder", "surf", "ariel", "tide", "washing liquid"], standard: "Detergent", category: "Cleaning & Household" },
  { keywords: ["dishwash", "dish wash", "dish soap", "vim"], standard: "Dishwash", category: "Cleaning & Household" },
  { keywords: ["toilet cleaner", "harpic"], standard: "Toilet Cleaner", category: "Cleaning & Household" },
  { keywords: ["floor cleaner", "lizol", "phenyl", "cleaner"], standard: "Floor Cleaner", category: "Cleaning & Household" },
  { keywords: ["tissue", "tissues", "napkin", "napkins", "paper towel", "toilet paper", "tissue paper"], standard: "Tissue", category: "Cleaning & Household" },
  { keywords: ["garbage bag", "trash bag", "bin bag", "garbage bags"], standard: "Garbage Bags", category: "Cleaning & Household" },
  { keywords: ["mosquito", "repellent", "all out", "good knight", "mortein"], standard: "Mosquito Repellent", category: "Cleaning & Household" },
  { keywords: ["aluminium foil", "aluminum foil", "foil", "cling film", "cling wrap"], standard: "Foil / Cling Wrap", category: "Cleaning & Household" },
  { keywords: ["fabric softener", "comfort"], standard: "Fabric Softener", category: "Cleaning & Household" },

  // ── Personal Care ──
  { keywords: ["shampoo"], standard: "Shampoo", category: "Personal Care" },
  { keywords: ["conditioner"], standard: "Conditioner", category: "Personal Care" },
  { keywords: ["hand wash", "handwash", "body wash", "bath soap", "soap"], standard: "Soap / Body Wash", category: "Personal Care" },
  { keywords: ["toothpaste", "colgate"], standard: "Toothpaste", category: "Personal Care" },
  { keywords: ["toothbrush"], standard: "Toothbrush", category: "Personal Care" },
  { keywords: ["sanitary", "sanitary pad", "whisper", "stayfree"], standard: "Sanitary Pads", category: "Personal Care" },
  { keywords: ["razor", "shaving", "gillette"], standard: "Razor / Shaving", category: "Personal Care" },
  { keywords: ["deodorant", "deo", "perfume"], standard: "Deodorant / Perfume", category: "Personal Care" },
  { keywords: ["diaper", "diapers", "pampers"], standard: "Diapers", category: "Personal Care" },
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
 * Map a raw receipt/product name to a canonical Standard_Name + category.
 * Uses keyword matching, not exact matching, so brand/pack/spelling variants of
 * the same product collapse to one name. Falls back to a cleaned title-cased
 * version of the name (and the caller-provided category) when no rule matches.
 */
export function standardizeProduct(
  rawName: string,
  fallbackCategory: string | null = null,
): StandardProduct {
  const norm = normalize(rawName);
  if (!norm) {
    return { standardName: rawName.trim() || "Item", category: coerceCategory(fallbackCategory) };
  }
  for (const rule of RULES) {
    if (rule.keywords.some((kw) => phraseMatch(norm, kw))) {
      return { standardName: rule.standard, category: rule.category };
    }
  }
  return { standardName: titleCase(norm), category: coerceCategory(fallbackCategory) };
}

const VALID_CATEGORIES: ReadonlySet<string> = new Set<ProductCategory>([
  "Protein", "Vegetables", "Fruits", "Dairy", "Staples", "Cooking Ingredients",
  "Ready-to-Eat / Snacks", "Beverages", "Cleaning & Household", "Personal Care",
]);

function coerceCategory(c: string | null): ProductCategory | null {
  if (c && VALID_CATEGORIES.has(c)) return c as ProductCategory;
  return null;
}
