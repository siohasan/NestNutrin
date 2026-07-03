// Real food photography for tiles, cards and heroes.
//
// A curated library of ultra-realistic food photos (Pexels, free license) is
// bundled at public/images/food/*.webp. Recipes in the DB have no image
// column, so every recipe is mapped to a fitting photo DETERMINISTICALLY:
// dish-keyword match on the name first, then course fallback, then a stable
// name-hash pick — the same recipe always shows the same photo, offline, with
// zero network calls.

const P = '/images/food';

/* ── category tiles (Recipes page course grid) ─────────────────────────── */
const COURSE_IMG: Record<string, string> = {
  'All': `${P}/course-all.webp`,
  'Breakfast': `${P}/course-breakfast.webp`,
  'Indian Breakfast': `${P}/course-indian-breakfast.webp`,
  'South Indian Breakfast': `${P}/course-south-indian.webp`,
  'North Indian Breakfast': `${P}/course-north-indian.webp`,
  'World Breakfast': `${P}/course-world-breakfast.webp`,
  'Brunch': `${P}/course-brunch.webp`,
  'Lunch': `${P}/course-lunch.webp`,
  'Main Course': `${P}/course-main-course.webp`,
  'One Pot Dish': `${P}/course-one-pot.webp`,
  'Dinner': `${P}/course-dinner.webp`,
  'Side Dish': `${P}/course-side-dish.webp`,
  'Appetizer': `${P}/course-appetizer.webp`,
  'Snack': `${P}/course-snack.webp`,
  'Dessert': `${P}/course-dessert.webp`,
};

/* ── diet tiles ─────────────────────────────────────────────────────────── */
const DIET_IMG: Record<string, string> = {
  'All': `${P}/diet-all.webp`,
  'Vegetarian': `${P}/diet-veg.webp`,
  'Non Vegeterian': `${P}/diet-nonveg.webp`,
  'Vegan': `${P}/diet-vegan.webp`,
  'Eggetarian': `${P}/diet-eggetarian.webp`,
  'Gluten Free': `${P}/diet-glutenfree.webp`,
  'High Protein Vegetarian': `${P}/diet-hiproveg.webp`,
  'High Protein Non Vegetarian': `${P}/diet-hipronv.webp`,
  'Diabetic Friendly': `${P}/diet-diabetic.webp`,
  'No Onion No Garlic (Sattvic)': `${P}/diet-sattvic.webp`,
};

/* ── community tag chips ────────────────────────────────────────────────── */
const TAG_IMG: Record<string, string> = {
  'Breakfast': `${P}/tag-breakfast.webp`,
  'Mains': `${P}/tag-mains.webp`,
  'Snacks': `${P}/tag-snacks.webp`,
  'Accompaniments': `${P}/tag-accompaniments.webp`,
  'Sweets': `${P}/tag-sweets.webp`,
  'Beverages': `${P}/tag-beverages.webp`,
  'Kitchen Staples': `${P}/tag-staples.webp`,
};

export function courseImage(key: string): string {
  return COURSE_IMG[key] ?? COURSE_IMG['All'];
}
export function dietImage(key: string): string {
  return DIET_IMG[key] ?? DIET_IMG['All'];
}
export function communityTagImage(label: string): string {
  return TAG_IMG[label] ?? `${P}/course-all.webp`;
}

/* ── per-recipe photo (keyword → pool) ──────────────────────────────────── */

// Ordered: first match wins, so put more specific dishes before generic words.
const DISH_RULES: Array<[RegExp, string]> = [
  [/biryani|pulao|pilaf/i, 'pool-biryani'],
  [/dosa|uttapam|crepe/i, 'pool-dosa'],
  [/idli|idly|dhokla|steamed cake/i, 'pool-idli'],
  [/kheer|payasam|halwa|burfi|barfi|ladoo|laddu|jamun|rasgulla|kulfi|sheera|kesari/i, 'pool-sweet'],
  [/cake|brownie|muffin|cookie|pastry/i, 'pool-cake'],
  [/smoothie|juice|lassi|shake|sharbat|mocktail/i, 'pool-smoothie'],
  [/tea|chai|coffee|kaapi/i, 'pool-tea'],
  [/pancake|cheela|chilla|appam|malpua/i, 'pool-pancake'],
  [/samosa|kachori|vada|pakora|pakoda|bhajji|bhaji|bonda|cutlet|tikki|murukku|chakli|mixture|chivda|namkeen/i, 'pool-snack'],
  [/kebab|kabab|tikka|tandoori|seekh/i, 'pool-kebab'],
  [/paneer|chenna|cottage cheese/i, 'pool-paneer'],
  [/chicken|murgh|murg/i, 'pool-chicken'],
  [/fish|prawn|shrimp|meen|pomfret|surmai|crab|seafood/i, 'pool-fish'],
  [/egg|omelette|omelet|anda/i, 'pool-eggs'],
  [/dal|dhal|sambar|sambhar|rasam|kadhi|lentil|chana|rajma|chole|kootu/i, 'pool-dal'],
  [/chutney|thogayal|thuvayal|raita|dip/i, 'pool-chutney'],
  [/pickle|achar|thokku|murabba/i, 'pool-pickle'],
  [/roti|chapati|paratha|naan|thepla|puri|poori|bhakri|kulcha|flatbread/i, 'pool-roti'],
  [/pasta|spaghetti|penne|macaroni|lasagna/i, 'pool-pasta'],
  [/pizza/i, 'pool-pizza'],
  [/noodle|hakka|chowmein|chow mein|maggi|ramen/i, 'pool-noodles'],
  [/soup|shorba|broth/i, 'pool-soup'],
  [/salad|kosambari|slaw/i, 'pool-salad'],
  [/sandwich|toast|burger|wrap|roll/i, 'pool-sandwich'],
  [/stir.?fry|poriyal|thoran|sabzi|subzi|bhindi|gobi|aloo|fry\b/i, 'pool-stirfry'],
  [/rice|jeera|lemon rice|curd rice|khichdi|pongal/i, 'pool-rice'],
  [/curry|masala|gravy|gassi|korma|kurma/i, 'pool-curry'],
];

// Rotation pool for recipes nothing matched — hashed by name so it's stable.
const GENERIC_POOL = ['pool-thali', 'pool-curry', 'pool-stirfry', 'pool-rice'];

const COURSE_POOL: Record<string, string> = {
  'Dessert': 'pool-sweet',
  'Snack': 'pool-snack',
  'Appetizer': 'pool-kebab',
  'Side Dish': 'pool-stirfry',
  'One Pot Dish': 'pool-biryani',
};

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Deterministic real-photo path for a recipe. */
export function recipeImage(name: string, course?: string | null): string {
  const n = name || '';
  for (const [re, key] of DISH_RULES) {
    if (re.test(n)) return `${P}/${key}.webp`;
  }
  if (course && COURSE_POOL[course]) return `${P}/${COURSE_POOL[course]}.webp`;
  return `${P}/${GENERIC_POOL[hashStr(n) % GENERIC_POOL.length]}.webp`;
}
