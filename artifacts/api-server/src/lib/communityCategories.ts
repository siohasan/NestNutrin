// ─── Server mirror of the Community category allow-list ──────────────────────
// Canonical definition lives in the web app at
// artifacts/kitchen-master/src/lib/communityCategories.ts — keep the two in sync.
// Used to sanitize categories + measure_basis on community_recipes and
// imported_recipes ONLY (never the master `recipes` table).

export const COMMUNITY_CATEGORY_GROUPS: { key: string; items: string[] }[] = [
  { key: "breakfast", items: ["Breakfast", "Indian Breakfast", "South Indian Breakfast", "Tiffin", "Brunch", "Eggs"] },
  { key: "mains", items: ["Lunch", "Dinner", "Main Course", "Curry", "Rice & Biryani", "Breads & Rotis", "Dal & Lentils", "One-Pot Meal"] },
  { key: "snacks", items: ["Snacks", "Starters", "Street Food", "Finger Food", "Tea-Time"] },
  { key: "accompaniments", items: ["Sides", "Soups", "Salads", "Chutneys", "Raita", "Pickles"] },
  { key: "sweets", items: ["Desserts", "Indian Sweets", "Cakes & Bakes", "Ice Cream"] },
  { key: "beverages", items: ["Drinks", "Smoothies", "Juices", "Hot Beverages", "Mocktails"] },
  { key: "kitchen_staples", items: ["Spice Mixes", "Masala Powders", "Pastes", "Sauces", "Podis", "Ghee & Fats", "Condiments"] },
];

export const STAPLE_ITEMS: string[] =
  COMMUNITY_CATEGORY_GROUPS.find((g) => g.key === "kitchen_staples")?.items ?? [];

export const ALL_CATEGORY_ITEMS: string[] = COMMUNITY_CATEGORY_GROUPS.flatMap((g) => g.items);

// Dessert / sweet courses must never be auto-planned as a main meal
// (breakfast / lunch / dinner / snack). A dessert can still be added manually
// as an add-on dish, but the planners should never pick it as the slot's main.
// Derived from the "sweets" category group plus the singular "Dessert" course
// value stored on community recipes.
const DESSERT_COURSE_LABELS = new Set(
  [
    "Dessert",
    ...(COMMUNITY_CATEGORY_GROUPS.find((g) => g.key === "sweets")?.items ?? []),
  ].map((s) => s.toLowerCase()),
);

export function isDessertCourse(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return DESSERT_COURSE_LABELS.has(raw.toLowerCase().trim());
}

export const MEASURE_BASIS_OPTIONS = ["per_serving", "per_100g", "per_tbsp"] as const;
export type MeasureBasis = (typeof MEASURE_BASIS_OPTIONS)[number];

export function sanitizeCategories(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const v of input) {
    if (typeof v === "string" && ALL_CATEGORY_ITEMS.includes(v)) seen.add(v);
  }
  return [...seen];
}

export function sanitizeMeasureBasis(input: unknown): MeasureBasis {
  return (MEASURE_BASIS_OPTIONS as readonly string[]).includes(input as string)
    ? (input as MeasureBasis)
    : "per_serving";
}

export function isStapleCategory(categories: string[] | null | undefined): boolean {
  if (!Array.isArray(categories)) return false;
  return categories.some((c) => STAPLE_ITEMS.includes(c));
}
