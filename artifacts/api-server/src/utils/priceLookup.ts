import { supabaseAdmin } from "../lib/supabase";

export type PriceSource = "receipt" | "manual" | "seed";

export interface PriceRow {
  ingredient_name: string;
  ingredient_key: string;
  price: number;
  unit: "kg" | "g" | "l" | "ml" | "piece" | "bunch";
  currency: string;
  // Where the price came from: a real scanned receipt, the user's manual Price
  // Book edit, or the global reference seed. Lets callers prefer real prices.
  source?: PriceSource;
}

export interface IngredientCost {
  cost: number | null;
  matched: boolean;
  source?: PriceSource;
}

function key(name: string): string {
  return name.toLowerCase().trim();
}

// Stored recipe costs are normalized to a single base currency (INR) so the
// per-recipe `currency` label is meaningful and the UI can convert once to the
// user's display currency. Price-book rows can be in different currencies (the
// INR seed, AED/USD manual overrides, scanned-receipt prices), so each row's
// price must be converted to INR before we sum — otherwise an AED row (e.g.
// fish at 10 AED/kg) gets added raw to INR rows and the total is nonsense.
// Rates: 1 USD = 93 INR, 1 USD = 3.67 AED (=> 1 AED ≈ 25.34 INR). Keep this in
// sync with the frontend FX tables (pricebook.tsx FX_TO_INR, home/planner) so a
// row saved in any supported currency normalizes the same way on both sides.
const INR_PER: Record<string, number> = { INR: 1, AED: 25.34, USD: 93, EUR: 89, GBP: 104 };
function toInr(amount: number, currency: string | null | undefined): number {
  const rate = INR_PER[(currency || "INR").toUpperCase()] ?? 1;
  return amount * rate;
}

/**
 * Build the user's effective price book using a 3-layer waterfall:
 *   1. The user's own scanned receipts (most accurate, real prices paid)
 *   2. The user's manual price-book overrides
 *   3. The global seed (₹ defaults)
 * Layers later in the list win, so receipts beat seed but manual overrides
 * beat receipts (the user's explicit edit is gospel).
 */
export async function getPriceBookMap(userId: string): Promise<Map<string, PriceRow>> {
  const map = new Map<string, PriceRow>();

  // ── Layer 0: Seed + manual overrides from price_book ──────────────────────
  const { data: pb } = await supabaseAdmin
    .from("price_book")
    .select("ingredient_name,ingredient_key,price,unit,currency,user_id")
    .or(`user_id.is.null,user_id.eq.${userId}`);
  const sortedPb = [...(pb ?? [])].sort(
    (a, b) => (a.user_id == null ? 0 : 2) - (b.user_id == null ? 0 : 2),
  );
  for (const row of sortedPb) {
    map.set(row.ingredient_key, {
      ingredient_name: row.ingredient_name,
      ingredient_key: row.ingredient_key,
      price: Number(row.price),
      unit: row.unit,
      currency: row.currency,
      // user_id null = global seed reference; otherwise the user's own edit.
      source: row.user_id == null ? "seed" : "manual",
    });
  }

  // ── Layer 1: Recent receipt items (insert BEFORE manual user overrides) ──
  // We compute a median unit price per item-key from the user's last 50 receipts
  // so a single anomalous price can't poison the book.
  const { data: scans } = await supabaseAdmin
    .from("receipt_scans")
    .select("id,currency,scanned_at")
    .eq("user_id", userId)
    .order("scanned_at", { ascending: false })
    .limit(50);
  const scanIds = (scans ?? []).map((s) => s.id);
  const currencyByScan = new Map<string, string>();
  for (const s of scans ?? []) currencyByScan.set(s.id, s.currency ?? "INR");

  if (scanIds.length > 0) {
    const { data: items } = await supabaseAdmin
      .from("receipt_items")
      .select("name,quantity,unit,unit_price,total_price,receipt_id")
      .in("receipt_id", scanIds);

    interface Sample { price: number; unit: PriceRow["unit"]; currency: string; name: string }
    const buckets = new Map<string, Sample[]>();
    for (const it of items ?? []) {
      const sample = receiptItemToSample(it as ReceiptItem, currencyByScan.get(it.receipt_id) ?? "INR");
      if (!sample) continue;
      const k = key(sample.name);
      const arr = buckets.get(k) ?? [];
      arr.push(sample);
      buckets.set(k, arr);
    }
    for (const [k, samples] of buckets) {
      // Group by unit so we don't average a kg price with a piece price.
      const byUnit = new Map<string, Sample[]>();
      for (const s of samples) {
        const arr = byUnit.get(s.unit) ?? [];
        arr.push(s);
        byUnit.set(s.unit, arr);
      }
      // Pick the unit with the most samples; median across that bucket.
      const best = [...byUnit.entries()].sort((a, b) => b[1].length - a[1].length)[0];
      if (!best) continue;
      const [, group] = best;
      const sortedPrices = group.map((s) => s.price).sort((a, b) => a - b);
      const median = sortedPrices[Math.floor(sortedPrices.length / 2)] ?? 0;
      // Only insert if there isn't a manual override already (user_id !== null seed).
      const existingPb = sortedPb.find((r) => r.ingredient_key === k && r.user_id != null);
      if (existingPb) continue;
      map.set(k, {
        ingredient_name: group[0]!.name,
        ingredient_key: k,
        price: median,
        unit: group[0]!.unit,
        currency: group[0]!.currency,
        source: "receipt", // real price the user actually paid
      });
    }
  }

  return map;
}

interface ReceiptItem {
  name: string;
  quantity: number | null;
  unit: string | null;
  unit_price: number | null;
  total_price: number | null;
  receipt_id: string;
}

// Convert a receipt line into a normalized price-book sample, or null if we
// can't make sense of it (no usable price/unit).
function receiptItemToSample(
  it: ReceiptItem,
  currency: string,
): { price: number; unit: PriceRow["unit"]; currency: string; name: string } | null {
  const name = (it.name ?? "").trim();
  if (!name) return null;
  const qty = Number(it.quantity ?? 0);
  const unitPrice = Number(it.unit_price ?? 0);
  const totalPrice = Number(it.total_price ?? 0);
  const rawUnit = (it.unit ?? "").toLowerCase().trim();

  // Map a free-form unit string to one of our supported units.
  let unit: PriceRow["unit"] | null = null;
  if (["kg", "kilo", "kilogram", "kilograms"].includes(rawUnit)) unit = "kg";
  else if (["g", "gm", "gram", "grams"].includes(rawUnit)) unit = "g";
  else if (["l", "lt", "litre", "liter", "litres", "liters"].includes(rawUnit)) unit = "l";
  else if (["ml", "millilitre", "milliliter"].includes(rawUnit)) unit = "ml";
  else if (["pc", "pcs", "piece", "pieces", "no", "nos", "ea", "each", "ct", "count", ""].includes(rawUnit)) unit = "piece";
  else if (["bunch", "bn"].includes(rawUnit)) unit = "bunch";
  if (!unit) return null;

  // Prefer the unit_price the receipt printed. Otherwise derive from total / qty.
  let price = unitPrice;
  if (!Number.isFinite(price) || price <= 0) {
    if (qty > 0 && totalPrice > 0) price = totalPrice / qty;
  }
  if (!Number.isFinite(price) || price <= 0) return null;

  return { price, unit, currency, name };
}

// Cooking water (in any form) is tap water — never a grocery purchase, so it
// must cost nothing. Without this guard the loose substring match below prices
// "water" against rows like "watermelon"/"coconut water", and since recipes use
// large water volumes that wrongly inflates the total. Mirrors the WATER regex
// in routes/provision.ts and the client's PANTRY_KEYWORDS (lib/mealCost.ts).
const FREE_WATER_RE =
  /^(hot |cold |warm |boiling |boiled |lukewarm |luke warm |ice |iced |chilled |room temperature |normal |drinking |filtered |plain |tap )?water$/;
// True only for cooking water — including qualified forms like "water for
// soaking" or "boiled water (for dough)". Strips parentheticals and trailing
// "for…/as…" qualifiers first, then matches the temperature-prefixed pattern.
// Deliberately conservative so real purchasable items survive: "coconut water"
// and "rose water" lack a temperature prefix, and "water chestnut" has no
// for/as qualifier so it is never reduced to bare "water".
export function isFreeCookingWater(k: string): boolean {
  const stripped = k
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(for|as)\b.*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return FREE_WATER_RE.test(stripped);
}

/**
 * Resolve the price-book row used to cost an ingredient. Tries an EXACT key
 * match first (so a user override saved under the literal ingredient name always
 * wins), then falls back to a loose substring match ("yellow onion" → "onion").
 * Returns null when nothing matches. Cooking water is not handled here — callers
 * that care must check isFreeCookingWater() first.
 */
export function matchPriceRow(
  ingredientName: string,
  book: Map<string, PriceRow>,
): PriceRow | null {
  const k = key(ingredientName);
  if (!k) return null;
  const exact = book.get(k);
  if (exact) return exact;
  for (const [bk, r] of book) {
    if (!bk) continue;
    if (k.includes(bk) || bk.includes(k)) return r;
  }
  return null;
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
  if (!k) return { cost: null, matched: false };
  // Tap/cooking water is free — count it as matched at zero cost so it neither
  // shows a price nor falls through to the substring match.
  if (isFreeCookingWater(k)) return { cost: 0, matched: true };
  const row = matchPriceRow(ingredientName, book);
  if (!row || !Number.isFinite(grams) || grams <= 0) return { cost: null, matched: !!row };

  // Normalize the row's price into the base currency (INR) before costing so
  // costs from differently-priced rows can be summed safely upstream.
  const priceInr = toInr(row.price, row.currency);
  const src = row.source;

  switch (row.unit) {
    case "kg":
      return { cost: (priceInr * grams) / 1000, matched: true, source: src };
    case "g":
      return { cost: priceInr * grams, matched: true, source: src };
    case "l":
      return { cost: (priceInr * grams) / 1000, matched: true, source: src }; // 1g ≈ 1ml
    case "ml":
      return { cost: priceInr * grams, matched: true, source: src };
    case "piece":
      // assume ~50g per piece for grams→pieces conversion
      return { cost: (priceInr * grams) / 50, matched: true, source: src };
    case "bunch":
      // assume ~100g per bunch
      return { cost: (priceInr * grams) / 100, matched: true, source: src };
    default:
      return { cost: null, matched: false };
  }
}
