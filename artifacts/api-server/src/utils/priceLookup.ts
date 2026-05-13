import { supabaseAdmin } from "../lib/supabase";

export interface PriceRow {
  ingredient_name: string;
  ingredient_key: string;
  price: number;
  unit: "kg" | "g" | "l" | "ml" | "piece" | "bunch";
  currency: string;
}

export interface IngredientCost {
  cost: number | null;
  matched: boolean;
}

function key(name: string): string {
  return name.toLowerCase().trim();
}

/**
 * Fetch the user's price-book (per-user rows override the global seed).
 * Returns a map from ingredient_key → row.
 */
export async function getPriceBookMap(userId: string): Promise<Map<string, PriceRow>> {
  const { data, error } = await supabaseAdmin
    .from("price_book")
    .select("ingredient_name,ingredient_key,price,unit,currency,user_id")
    .or(`user_id.is.null,user_id.eq.${userId}`);
  if (error || !data) return new Map();
  // Per-user rows override globals. Sort so user rows come last and overwrite.
  const sorted = [...data].sort((a, b) => (a.user_id == null ? 0 : 1) - (b.user_id == null ? 0 : 1));
  const map = new Map<string, PriceRow>();
  for (const row of sorted) {
    map.set(row.ingredient_key, {
      ingredient_name: row.ingredient_name,
      ingredient_key: row.ingredient_key,
      price: Number(row.price),
      unit: row.unit,
      currency: row.currency,
    });
  }
  return map;
}

/**
 * Estimate cost for one ingredient using its grams and a price-book row.
 * Returns null `cost` + matched=false when no row found.
 */
export function costForIngredient(
  ingredientName: string,
  grams: number,
  book: Map<string, PriceRow>,
): IngredientCost {
  const k = key(ingredientName);
  let row = book.get(k);
  if (!row) {
    // Try substring match (e.g. "yellow onion" → "onion").
    for (const [bk, r] of book) {
      if (k.includes(bk) || bk.includes(k)) {
        row = r;
        break;
      }
    }
  }
  if (!row || !Number.isFinite(grams) || grams <= 0) return { cost: null, matched: !!row };

  switch (row.unit) {
    case "kg":
      return { cost: (row.price * grams) / 1000, matched: true };
    case "g":
      return { cost: row.price * grams, matched: true };
    case "l":
      return { cost: (row.price * grams) / 1000, matched: true }; // assume 1g ≈ 1ml
    case "ml":
      return { cost: row.price * grams, matched: true };
    case "piece":
      // assume ~50g per piece for grams→pieces conversion
      return { cost: (row.price * grams) / 50, matched: true };
    case "bunch":
      // assume ~100g per bunch
      return { cost: (row.price * grams) / 100, matched: true };
    default:
      return { cost: null, matched: false };
  }
}
