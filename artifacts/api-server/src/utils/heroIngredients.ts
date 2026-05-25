// ─── Hero (protein/centerpiece) ingredient detection ────────────────────────
// Shared between /meal-plans/inventory-generate and /meal-plans/generate so
// both endpoints honour the same rule: a dish whose name calls for a hero
// (chicken, mutton, fish, prawn, paneer, …) is only suggested when that
// hero is actually in the kitchen — not just a spice or condiment whose
// label mentions the protein (e.g. "Mutton Masala Powder", "Chicken Stock
// Cube", "Fish Sauce").

export const HERO_INGREDIENTS: Record<string, string[]> = {
  // Proteins
  chicken:  ["chicken", "murgh", "kozhi", "kukkad"],
  mutton:   ["mutton", "lamb", "goat", "kid meat"],
  beef:     ["beef", "steak"],
  pork:     ["pork", "bacon", "ham"],
  fish:     ["fish", "kingfish", "seer", "sardine", "mathi", "mackerel", "ayala", "pomfret", "tilapia", "tuna", "salmon", "anchovy", "netholi", "barracuda"],
  prawn:    ["prawn", "shrimp", "chemmeen"],
  squid:    ["squid", "calamari", "koonthal"],
  crab:     ["crab", "njandu"],
  egg:      ["egg", "eggs", "mutta"],
  paneer:   ["paneer", "cottage cheese"],
  tofu:     ["tofu", "soy curd"],
  mushroom: ["mushroom"],
  // Core vegetables — if the recipe is named after one of these
  // (Carrot Halwa, Bhindi Masala, Brinjal Curry, …) the user must
  // have that vegetable on hand.
  carrot:   ["carrot"],
  beans:    ["beans", "french beans", "long beans"],
  okra:     ["okra", "bhindi", "ladies finger", "lady finger", "vendakka", "vendakkai"],
  brinjal:  ["brinjal", "eggplant", "aubergine", "baingan", "vazhuthananga"],
  potato:   ["potato", "aloo", "urulai", "urulaikizhangu"],
  cauliflower: ["cauliflower", "gobi"],
  cabbage:  ["cabbage", "muttaikose"],
  spinach:  ["spinach", "palak", "cheera"],
  // Staples that anchor a dish.
  rice:     ["rice", "basmati", "sona masoori", "ponni", "jasmine rice"],
  atta:     ["atta", "wheat flour", "chakki atta", "chapati flour"],
  idli_batter: ["idli batter", "dosa batter", "idly batter"],
};

export const PROTEIN_HEROES = new Set([
  "chicken","mutton","beef","pork","fish","prawn","squid","crab","egg","paneer","tofu","mushroom",
]);

// Items whose label merely *mentions* a protein but contain none of the
// actual meat — spice blends, stock cubes, sauces, instant mixes, etc.
const CONDIMENT_RX =
  /\b(masala|powder|spice|spices|seasoning|seasonings|rub|stock|broth|cube|cubes|bouillon|sauce|paste|marinade|pickle|essence|extract|gravy|mix|salt|flavou?r|flavou?ring|soup|noodle|noodles|ramen|maggi|knorr|oxo|sachet|seasoner|tikka|biryani|curry|kebab|tandoori)\b/i;

const PROTEIN_CATEGORY_RX =
  /\b(meat|poultry|chicken|mutton|lamb|goat|beef|pork|fish|seafood|prawn|shrimp|squid|crab|egg|paneer|tofu|protein|dairy)\b/i;

export function detectHeroes(text: string): string[] {
  const t = ` ${text.toLowerCase()} `;
  const hits: string[] = [];
  for (const [hero, synonyms] of Object.entries(HERO_INGREDIENTS)) {
    for (const s of synonyms) {
      if (new RegExp(`(^|[^a-z])${s}([^a-z]|$)`).test(t)) {
        hits.push(hero);
        break;
      }
    }
  }
  return hits;
}

export interface KitchenItemForHero {
  name?: string | null;
  category?: string | null;
}

// Build the set of hero ingredients currently in the kitchen, honouring
// the spice/condiment exclusion and (for proteins only) requiring a
// protein-style category.
export function buildKitchenHeroes(items: KitchenItemForHero[]): Set<string> {
  const heroes = new Set<string>();
  for (const it of items) {
    const name = it.name ?? "";
    const category = it.category ?? "";
    if (CONDIMENT_RX.test(name) || CONDIMENT_RX.test(category)) continue;
    const hits = detectHeroes(`${name} ${category}`);
    for (const h of hits) {
      if (
        PROTEIN_HEROES.has(h) &&
        !PROTEIN_CATEGORY_RX.test(category) &&
        !PROTEIN_CATEGORY_RX.test(name)
      ) {
        continue;
      }
      heroes.add(h);
    }
  }
  return heroes;
}

// Returns true if every hero called out by the recipe's name+ingredients
// is satisfied by kitchenHeroes. Vegetarian/no-protein recipes always pass.
export function recipeSatisfiesHeroes(
  recipeName: string,
  ingredientLines: string[],
  kitchenHeroes: Set<string>,
): boolean {
  const recipeHeroes = new Set<string>();
  for (const h of detectHeroes(recipeName)) recipeHeroes.add(h);
  for (const line of ingredientLines) {
    for (const h of detectHeroes(line)) recipeHeroes.add(h);
  }
  if (recipeHeroes.size === 0) return true;
  for (const h of recipeHeroes) {
    if (!kitchenHeroes.has(h)) return false;
  }
  return true;
}
