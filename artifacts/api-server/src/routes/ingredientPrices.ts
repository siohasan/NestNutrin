// Ingredient price ledger — aggregates prices the user has actually paid
// (from scanned receipts) into a normalized lookup keyed by canonical
// ingredient name. The frontend pairs this with recipe ingredient lines to
// compute exact ₹/meal with a confidence tier.
//
// Endpoint:
//   GET /api/ingredient-prices  →  { prices: PriceEntry[] }
//
// PriceEntry shape (per ingredient):
//   {
//     name: "toor dal",        // lowercased canonical
//     unit: "g" | "ml" | "pc", // base unit
//     unit_price: 0.16,        // ₹ per base unit
//     currency: "INR",
//     source: "receipt",
//     last_seen: "2026-05-08",
//     samples: 3,              // number of receipts used
//     tier: 1 | 2,             // 1 = ≤90 days, 2 = older (stale)
//   }

import { Router, type IRouter, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { supabaseAdmin } from "../lib/supabase";

const router: IRouter = Router();

type RawItem = {
  name: string | null;
  quantity: number | null;
  unit: string | null;
  unit_price: number | null;
  total_price: number | null;
};

type ScanRow = {
  scanned_at: string;
  currency: string | null;
  receipt_items: RawItem[] | null;
};

const STALE_DAYS = 90;

// FX rates: how many INR one unit of each currency is worth. MUST stay in sync
// with utils/priceLookup.ts (INR_PER) and the frontend pricebook.tsx FX_TO_INR.
const FX_TO_INR: Record<string, number> = { INR: 1, AED: 25.34, USD: 93, EUR: 89, GBP: 104 };
function convertCurrency(
  amount: number,
  from: string | null | undefined,
  to: string | null | undefined,
): number {
  const f = (from || "INR").toUpperCase();
  const t = (to || "INR").toUpperCase();
  if (f === t || !amount) return amount;
  const fromRate = FX_TO_INR[f] ?? 1;
  const toRate = FX_TO_INR[t] ?? 1;
  return (amount * fromRate) / toRate;
}

/**
 * Receipt-label → recipe-name aliases. MUST stay in sync with NAME_ALIASES
 * in artifacts/kitchen-master/src/lib/mealCost.ts — the frontend stores
 * recipe ingredients under one key and the backend stores receipt prices
 * under another, so both ends have to agree on the alias mapping.
 */
const NAME_ALIASES: Array<[RegExp, string]> = [
  // "Indian veal" / "ind veal boneless" → beef. In GCC supermarkets veal is
  // essentially young beef and shoppers buy it interchangeably with beef.
  [/\b(?:ind|indian)?\s*veal(?:\s+(?:boneless|with\s+bone|cubes|mince))?\b/, "beef"],
  // Pathiri / pathiri powder / pathiri podi → rice flour. Pathiri is made
  // from finely ground rice; in Kerala kirana shops the product is sold
  // labelled both ways, so the receipt name and the recipe name should
  // resolve to the same lookup key.
  [/\bpath?iri(?:\s+(?:powder|podi|flour))?\b/, "rice flour"],
];

/** Normalize an ingredient name to a stable lookup key. */
function canonicalize(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[®©™]/g, "")
    .replace(/\b(organic|fresh|farm|premium|pack|packet|brand|loose|whole)\b/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [pat, repl] of NAME_ALIASES) {
    if (pat.test(cleaned)) return repl;
  }
  return cleaned;
}

/**
 * Convert a raw (qty, unit, total_price) trio into a normalized
 * (base_unit, unit_price_in_base) pair. Returns null when we can't
 * make sense of the units (skip the row rather than guess).
 */
function normalize(qty: number, unit: string | null, total: number): {
  baseUnit: "g" | "ml" | "pc";
  unitPrice: number;
} | null {
  if (qty <= 0 || total <= 0) return null;
  const u = (unit ?? "").toLowerCase().trim();
  // Weight
  if (u === "kg" || u === "kgs" || u === "kilogram" || u === "kilograms") {
    return { baseUnit: "g", unitPrice: total / (qty * 1000) };
  }
  if (u === "g" || u === "gm" || u === "gms" || u === "gram" || u === "grams") {
    return { baseUnit: "g", unitPrice: total / qty };
  }
  // Volume
  if (u === "l" || u === "ltr" || u === "litre" || u === "liter" || u === "litres" || u === "liters") {
    return { baseUnit: "ml", unitPrice: total / (qty * 1000) };
  }
  if (u === "ml" || u === "millilitre" || u === "milliliter") {
    return { baseUnit: "ml", unitPrice: total / qty };
  }
  // Count
  if (u === "" || u === "pc" || u === "pcs" || u === "piece" || u === "pieces" ||
      u === "no" || u === "nos" || u === "unit" || u === "units" ||
      u === "pack" || u === "packet" || u === "dozen" || u === "bunch") {
    const multiplier = u === "dozen" ? 12 : 1;
    return { baseUnit: "pc", unitPrice: total / (qty * multiplier) };
  }
  return null;
}

router.get(
  "/ingredient-prices",
  requireAuth,
  async (req, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;

    const [scansResp, pricebookResp] = await Promise.all([
      supabaseAdmin
        .from("receipt_scans")
        .select("scanned_at, currency, receipt_items(name, quantity, unit, unit_price, total_price)")
        .eq("user_id", userId)
        .order("scanned_at", { ascending: false })
        .limit(500),
      // User-scoped pricebook rows. These are explicit "Set price" entries
      // the user typed into the planner cost sheet or the price book page,
      // and they must override / supplement the receipt-derived ledger.
      // Without this merge, manual saves disappear on the next page load
      // because GET /ingredient-prices only read receipt_scans.
      supabaseAdmin
        .from("price_book")
        .select("ingredient_name, price, unit, currency, updated_at")
        .eq("user_id", userId),
    ]);
    const scans = scansResp.data;
    const error = scansResp.error;

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    // Per-ingredient bucket: keep all observations, then pick the best.
    type Obs = {
      unitPrice: number;
      baseUnit: "g" | "ml" | "pc";
      currency: string;
      ageDays: number;
    };
    const buckets = new Map<string, Obs[]>();
    const now = Date.now();

    // Seed buckets with the user's manual pricebook rows first so they always
    // contribute at least one fresh observation (tier 1) for each ingredient.
    for (const row of (pricebookResp.data ?? []) as Array<{
      ingredient_name: string; price: number; unit: string; currency: string | null; updated_at: string | null;
    }>) {
      const price = Number(row.price);
      if (!Number.isFinite(price) || price <= 0) continue;
      const norm = normalize(1, row.unit, price);
      if (!norm) continue;
      const key = canonicalize(row.ingredient_name);
      if (!key) continue;
      const ageDays = row.updated_at
        ? Math.max(0, Math.floor((now - new Date(row.updated_at).getTime()) / 86_400_000))
        : 0;
      const arr = buckets.get(key) ?? [];
      arr.push({
        unitPrice: norm.unitPrice,
        baseUnit: norm.baseUnit,
        currency: (row.currency ?? "INR").toUpperCase(),
        ageDays,
      });
      buckets.set(key, arr);
    }
    for (const scan of (scans ?? []) as ScanRow[]) {
      const items = scan.receipt_items ?? [];
      const ageDays = Math.max(
        0,
        Math.floor((now - new Date(scan.scanned_at).getTime()) / 86_400_000),
      );
      const currency = scan.currency ?? "INR";
      for (const it of items) {
        if (!it.name) continue;
        const qty = it.quantity ?? 1;
        const total = it.total_price ?? (it.unit_price != null ? it.unit_price * qty : 0);
        if (!total) continue;
        const norm = normalize(qty, it.unit, total);
        if (!norm) continue;
        const key = canonicalize(it.name);
        if (!key) continue;
        const arr = buckets.get(key) ?? [];
        arr.push({ unitPrice: norm.unitPrice, baseUnit: norm.baseUnit, currency, ageDays });
        buckets.set(key, arr);
      }
    }

    // Reduce each bucket to a single PriceEntry: prefer same-base-unit fresh
    // observations, average them; mark older-only entries as tier 2.
    const prices = Array.from(buckets.entries()).flatMap(([name, observations]) => {
      // Group by baseUnit so g/ml/pc don't cross-pollinate.
      const byUnit = new Map<"g" | "ml" | "pc", Obs[]>();
      for (const o of observations) {
        const arr = byUnit.get(o.baseUnit) ?? [];
        arr.push(o);
        byUnit.set(o.baseUnit, arr);
      }
      return Array.from(byUnit.entries()).map(([baseUnit, obs]) => {
        const fresh = obs.filter(o => o.ageDays <= STALE_DAYS);
        const used = fresh.length > 0 ? fresh : obs;
        // Observations for one ingredient can be in mixed currencies (INR
        // pricebook seed + AED/USD receipts). Averaging raw prices across
        // currencies is meaningless, so normalize each to INR, average there,
        // then express the result in the bucket's dominant currency (the
        // currency with the most observations) so PriceEntry.currency matches
        // the currency unit_price is actually in.
        const avgInr =
          used.reduce((s, o) => s + convertCurrency(o.unitPrice, o.currency, "INR"), 0) /
          used.length;
        const currencyCounts = new Map<string, number>();
        for (const o of used) {
          currencyCounts.set(o.currency, (currencyCounts.get(o.currency) ?? 0) + 1);
        }
        let dominantCurrency = used[0].currency;
        let bestCount = 0;
        for (const [cur, count] of currencyCounts) {
          if (count > bestCount) {
            bestCount = count;
            dominantCurrency = cur;
          }
        }
        const avg = convertCurrency(avgInr, "INR", dominantCurrency);
        const minAge = Math.min(...used.map(o => o.ageDays));
        const lastSeen = new Date(now - minAge * 86_400_000).toISOString().slice(0, 10);
        return {
          name,
          unit: baseUnit,
          unit_price: Math.round(avg * 10000) / 10000,
          currency: dominantCurrency,
          source: "receipt" as const,
          last_seen: lastSeen,
          samples: used.length,
          tier: fresh.length > 0 ? 1 : 2,
        };
      });
    });

    res.json({ prices });
  },
);

export default router;
