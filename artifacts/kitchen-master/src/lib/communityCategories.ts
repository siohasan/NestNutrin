// ─── Single source of truth for the Community category system ────────────────
// Used by the Community area ONLY (Community / My Recipes / Favourites tabs, the
// Create form, and the AI Import flow). A recipe can belong to MANY categories,
// so selection is always multi-select and stored as a text[] array on
// community_recipes.categories and imported_recipes.categories.
//
// This NEVER drives the master Recipes tab, its course/diet filters, or the
// Excel / bulk-upload flow — those keep using the master `recipes` table.
//
// The api-server keeps a mirror of the allow-list in
// artifacts/api-server/src/lib/communityCategories.ts — keep the two in sync.

export interface CommunityCategoryGroup {
  /** Stable key used in the DB-independent UI (filter groups). */
  key: string;
  /** Human label shown on the group header / filter chip. */
  label: string;
  emoji: string;
  /** Individual selectable categories within this group. */
  items: string[];
}

// Order here is the display order in pickers and the filter bar.
export const COMMUNITY_CATEGORIES: CommunityCategoryGroup[] = [
  {
    key: 'breakfast',
    label: 'Breakfast',
    emoji: '🍳',
    items: ['Breakfast', 'Indian Breakfast', 'South Indian Breakfast', 'Tiffin', 'Brunch', 'Eggs'],
  },
  {
    key: 'mains',
    label: 'Mains',
    emoji: '🍲',
    items: ['Lunch', 'Dinner', 'Main Course', 'Curry', 'Rice & Biryani', 'Breads & Rotis', 'Dal & Lentils', 'One-Pot Meal'],
  },
  {
    key: 'snacks',
    label: 'Snacks',
    emoji: '🥪',
    items: ['Snacks', 'Starters', 'Street Food', 'Finger Food', 'Tea-Time'],
  },
  {
    key: 'accompaniments',
    label: 'Accompaniments',
    emoji: '🥗',
    items: ['Sides', 'Soups', 'Salads', 'Chutneys', 'Raita', 'Pickles'],
  },
  {
    key: 'sweets',
    label: 'Sweets',
    emoji: '🍰',
    items: ['Desserts', 'Indian Sweets', 'Cakes & Bakes', 'Ice Cream'],
  },
  {
    key: 'beverages',
    label: 'Beverages',
    emoji: '🥤',
    items: ['Drinks', 'Smoothies', 'Juices', 'Hot Beverages', 'Mocktails'],
  },
  {
    key: 'kitchen_staples',
    label: 'Kitchen Staples',
    emoji: '🧂',
    items: ['Spice Mixes', 'Masala Powders', 'Pastes', 'Sauces', 'Podis', 'Ghee & Fats', 'Condiments'],
  },
];

// Staple categories are made/stored in bulk and not eaten "per serving", so when
// any of these is chosen we measure cost & nutrition per 100g / per tbsp instead.
export const STAPLE_GROUP_KEY = 'kitchen_staples';
export const STAPLE_ITEMS: string[] =
  COMMUNITY_CATEGORIES.find(g => g.key === STAPLE_GROUP_KEY)?.items ?? [];

// Flat allow-list of every valid category string.
export const ALL_CATEGORY_ITEMS: string[] = COMMUNITY_CATEGORIES.flatMap(g => g.items);

export const MEASURE_BASIS_OPTIONS = ['per_serving', 'per_100g', 'per_tbsp'] as const;
export type MeasureBasis = (typeof MEASURE_BASIS_OPTIONS)[number];

export const MEASURE_BASIS_LABEL: Record<MeasureBasis, string> = {
  per_serving: 'Per serving',
  per_100g: 'Per 100g',
  per_tbsp: 'Per tbsp',
};

/** Approximate grams in one tablespoon — used to convert per-100g into per-tbsp. */
export const GRAMS_PER_TBSP = 15;

/** True when any of the chosen categories is a kitchen staple. */
export function isStapleCategory(categories: string[] | null | undefined): boolean {
  if (!Array.isArray(categories)) return false;
  return categories.some(c => STAPLE_ITEMS.includes(c));
}

/** Find the group a category belongs to (or undefined). */
export function groupForCategory(category: string): CommunityCategoryGroup | undefined {
  return COMMUNITY_CATEGORIES.find(g => g.items.includes(category));
}

/** Keep only known categories, de-duplicated, preserving order. */
export function sanitizeCategories(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const v of input) {
    if (typeof v === 'string' && ALL_CATEGORY_ITEMS.includes(v)) seen.add(v);
  }
  return [...seen];
}

/** Normalise a measure basis to a known value, falling back to per_serving. */
export function sanitizeMeasureBasis(input: unknown): MeasureBasis {
  return MEASURE_BASIS_OPTIONS.includes(input as MeasureBasis) ? (input as MeasureBasis) : 'per_serving';
}
