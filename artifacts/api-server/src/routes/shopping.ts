import { Router, type IRouter, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { requireAdmin } from "../middlewares/requireAdmin";
import { supabaseAdmin } from "../lib/supabase";
import {
  computePackOffers,
  CATALOG_SIZE,
  CATALOG_UPDATED_AT,
} from "../lib/packCatalog";
import {
  loadPartnerPriceMap,
  refreshPartnerPrices,
  getPartnerPriceStatus,
} from "../lib/partnerPrices";
import { standardizeProduct, normalizeUnit } from "../lib/productNormalize";
import { resolveCanonical } from "../lib/productCanonical";

const router: IRouter = Router();

const TABLE_NOT_FOUND = "PGRST205";
function isTableMissing(error: { code?: string } | null): boolean {
  return error?.code === TABLE_NOT_FOUND;
}

// India: instamart, blinkit. UAE: noon, instashop + the user's preferred
// providers (talabat, carrefour, …). Pack pricing in packCatalog is INR only,
// so the UAE stores never appear in pack_offers — their buttons are search
// links. Every id here must stay in sync with the affiliate_clicks.store CHECK
// constraint (supabase/affiliate_clicks_stores_migration.sql) and with the
// frontend UAEProvider union, or clicks for that store get rejected.
type Store =
  | "instamart"
  | "blinkit"
  | "noon"
  | "instashop"
  | "talabat"
  | "amazonae"
  | "carrefour"
  | "careem"
  | "kibsons"
  | "lulu"
  | "nrtc"
  | "elgrocer";
const VALID_STORES: readonly Store[] = [
  "instamart",
  "blinkit",
  "noon",
  "instashop",
  "talabat",
  "amazonae",
  "carrefour",
  "careem",
  "kibsons",
  "lulu",
  "nrtc",
  "elgrocer",
];
const isStore = (v: unknown): v is Store =>
  typeof v === "string" && (VALID_STORES as readonly string[]).includes(v);

function buildDeepLink(store: Store, itemName: string): string {
  const q = encodeURIComponent(itemName.trim());
  const utm = `utm_source=nestnutrin&utm_medium=app&utm_campaign=smart_shopping`;
  if (store === "instamart") {
    const aff = process.env.INSTAMART_AFFILIATE_ID
      ? `&aff_id=${encodeURIComponent(process.env.INSTAMART_AFFILIATE_ID)}`
      : "";
    return `https://www.swiggy.com/instamart/search?custom_back=true&query=${q}&${utm}${aff}`;
  }
  if (store === "blinkit") {
    const aff = process.env.BLINKIT_AFFILIATE_ID
      ? `&aff_id=${encodeURIComponent(process.env.BLINKIT_AFFILIATE_ID)}`
      : "";
    return `https://blinkit.com/s/?q=${q}&${utm}${aff}`;
  }
  if (store === "noon") {
    // Noon Minutes — Noon's 15-minute grocery delivery vertical lives on
    // its own subdomain (minutes.noon.com), separate from the general Noon
    // marketplace. UAE English locale.
    return `https://minutes.noon.com/uae-en/search?q=${q}&${utm}`;
  }
  if (store === "instashop") {
    return `https://www.instashop.com/en-ae/search?q=${q}&${utm}`;
  }
  // Other UAE preferred providers (talabat, carrefour, careem, …): the client
  // owns the exact deep link (uaeProviders.ts, several are GPS-gated landing
  // pages), so we only record the click here and store no server-built URL.
  return "";
}

interface ReceiptItemRow {
  name: string;
  quantity: number | null;
  unit: string | null;
  is_provision: boolean;
  category: string | null;
}

interface KitchenItemRow {
  name: string;
  qty: number | null;
  unit: string | null;
}

// ─── GET /api/shopping/suggestions ─────────────────────────────────────────────
router.get(
  "/shopping/suggestions",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    const { data: scans, error } = await supabaseAdmin
      .from("receipt_scans")
      .select("id, scanned_at, receipt_items(name, quantity, unit, is_provision, category)")
      .eq("user_id", userId)
      .gte("scanned_at", since);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const receiptCount = (scans ?? []).length;

    // Aggregate provision items across receipts into ONE clean row per product.
    // Two things collapse the duplicates the user sees:
    //   1. name variants (brand/spelling/language) → one canonical Standard_Name
    //   2. unit variants → one canonical unit per product (eggs counted in pcs,
    //      milk/oils in l, most groceries in kg). Quantities are converted to
    //      that unit and summed, so "500 g" + "1 kg" become "1.5 kg" on one row.
    // Receipt entries recorded in the wrong dimension for a product (e.g. eggs
    // scanned as "kg") are ignored for quantity but still count as a purchase,
    // so the product surfaces without polluting the displayed amount.
    // Key includes the canonical dimension so unrecognised/fallback products
    // (whose unit is inferred per-line) can never merge mixed dimensions —
    // weight and count lines of an unknown item stay on separate rows rather
    // than summing under one misleading unit. Recognised products have a fixed
    // canonical unit, so this is always a single dimension for them.
    const aggKey = (name: string, dim: string) => `${name.toLowerCase()}|${dim}`;

    // ── Gemini canonicalisation (Feature D) ────────────────────────────────
    // The rule-based standardiser still leaves the same product under different
    // names ("Indian Onion" vs "Egypt Onion", "Mandarin" vs "Orange"). Resolve
    // every standardised name to ONE shared canonical product name (cached, so
    // the AI is hit at most once per never-seen name) and aggregate by that, so
    // the variants collapse into a single row with the combined quantity.
    const canonMap = new Map<string, string>();
    const canonOf = (name: string) => canonMap.get(name.toLowerCase()) ?? name;
    {
      const names = new Set<string>();
      for (const s of scans ?? []) {
        for (const it of (s.receipt_items ?? []) as ReceiptItemRow[]) {
          if (!it.is_provision || !it.name?.trim()) continue;
          names.add(standardizeProduct(it.name, it.category, it.unit).standardName);
        }
      }
      const resolved = await resolveCanonical([...names]);
      for (const [k, v] of resolved) canonMap.set(k, v);
    }

    const agg = new Map<
      string,
      { name: string; unit: string; dim: string; category: string | null; total_qty: number; purchases: number }
    >();
    for (const s of scans ?? []) {
      const items = (s.receipt_items ?? []) as ReceiptItemRow[];
      for (const it of items) {
        if (!it.is_provision || !it.name?.trim()) continue;
        const std = standardizeProduct(it.name, it.category, it.unit);
        const canonName = canonOf(std.standardName);
        const target = normalizeUnit(std.unit); // canonical unit + dimension
        const nu = normalizeUnit(it.unit);
        const qty = Number(it.quantity ?? 1) || 1;
        // Convert the line quantity into the product's canonical unit. Only
        // same-dimension quantities convert cleanly (kg↔g, l↔ml, dozen↔pcs).
        const addQty =
          nu.dim === target.dim ? (qty * nu.toBase) / target.toBase : 0;
        const key = aggKey(canonName, target.dim);
        const existing = agg.get(key);
        if (existing) {
          existing.total_qty += addQty;
          existing.purchases += 1;
          if (!existing.category && std.category) existing.category = std.category;
        } else {
          agg.set(key, {
            name: canonName,
            unit: std.unit,
            dim: target.dim,
            category: std.category,
            total_qty: addQty,
            purchases: 1,
          });
        }
      }
    }

    // Look up current kitchen on-hand qty, standardised + unit-converted to the
    // same canonical name/unit so stock subtracts correctly from each row.
    const { data: kitchen, error: kitchenErr } = await supabaseAdmin
      .from("kitchen_items")
      .select("name, qty, unit")
      .eq("user_id", userId);
    if (kitchenErr && !isTableMissing(kitchenErr)) {
      res.status(500).json({ error: `Failed to read kitchen stock: ${kitchenErr.message}` });
      return;
    }
    // Resolve kitchen names to the same canonical space so stock subtracts from
    // the merged row (cheap — overlapping names are already cached above).
    {
      const kNames = new Set<string>();
      for (const k of (kitchen ?? []) as KitchenItemRow[]) {
        if (!k.name?.trim()) continue;
        kNames.add(standardizeProduct(k.name, null, k.unit ?? null).standardName);
      }
      const pending = [...kNames].filter((n) => !canonMap.has(n.toLowerCase()));
      if (pending.length > 0) {
        const resolved = await resolveCanonical(pending);
        for (const [kk, vv] of resolved) canonMap.set(kk, vv);
      }
    }
    const onHand = new Map<string, number>();
    for (const k of (kitchen ?? []) as KitchenItemRow[]) {
      if (!k.name?.trim()) continue;
      const std = standardizeProduct(k.name, null, k.unit ?? null);
      const canonName = canonOf(std.standardName);
      const target = normalizeUnit(std.unit);
      const nu = normalizeUnit(k.unit ?? std.unit);
      const qty = Number(k.qty ?? 0) || 0;
      // Only subtract stock measured in the product's dimension; a mismatched
      // unit isn't comparable, so ignore it rather than subtract a raw number
      // (mirrors how cross-dimension receipt lines are zeroed above).
      if (nu.dim !== target.dim) continue;
      const have = (qty * nu.toBase) / target.toBase;
      const key = aggKey(canonName, target.dim);
      onHand.set(key, (onHand.get(key) ?? 0) + have);
    }

    // Load DB-backed partner-price overrides once per request so suggestions
    // reflect today's actual prices instead of the curated defaults baked
    // into packCatalog. Falls back to an empty map (curated only) when the
    // partner_prices table is missing or empty.
    const { map: priceOverrides } = await loadPartnerPriceMap(supabaseAdmin);

    // Canonicalisation merges names within a dimension, but the same product can
    // still occupy two rows when its receipt lines were recorded in different
    // dimensions (e.g. yogurt scanned once by weight and once by count). The
    // user wants ONE row per product, so collapse same-canonical-name rows to a
    // single primary — the dimension with the largest quantity — folding the
    // other dimensions' purchase counts in. Quantities across dimensions can't
    // be summed (kg + pcs is meaningless), so only the primary dimension's qty
    // is shown, but the product now appears exactly once.
    type AggRow = { name: string; unit: string; dim: string; category: string | null; total_qty: number; purchases: number };
    const byName = new Map<string, AggRow>();
    for (const row of agg.values()) {
      const nameKey = row.name.toLowerCase();
      const primary = byName.get(nameKey);
      if (!primary) {
        byName.set(nameKey, { ...row });
      } else if (row.total_qty > primary.total_qty) {
        // This dimension dominates → it becomes primary, keep folded purchases.
        byName.set(nameKey, {
          ...row,
          purchases: primary.purchases + row.purchases,
          category: primary.category ?? row.category,
        });
      } else {
        primary.purchases += row.purchases;
        if (!primary.category && row.category) primary.category = row.category;
      }
    }

    const suggestions = Array.from(byName.values())
      .map((row) => {
        const monthly_qty = Math.round(row.total_qty * 100) / 100;
        const have = onHand.get(aggKey(row.name, row.dim)) ?? 0;
        const suggested = Math.max(0, Math.round((monthly_qty - have) * 100) / 100);
        const pack_offers = computePackOffers(row.name, row.unit, suggested, priceOverrides);
        return {
          name: row.name,
          category: row.category,
          unit: row.unit,
          monthly_qty,
          on_hand_qty: Math.round(have * 100) / 100,
          suggested_qty: suggested,
          purchase_count: row.purchases,
          pack_offers,
          instamart_url: buildDeepLink("instamart", row.name),
          blinkit_url: buildDeepLink("blinkit", row.name),
          noon_url: buildDeepLink("noon", row.name),
        };
      })
      // Show items that need restocking first, then by frequency
      .sort((a, b) => {
        if ((b.suggested_qty > 0 ? 1 : 0) !== (a.suggested_qty > 0 ? 1 : 0)) {
          return (b.suggested_qty > 0 ? 1 : 0) - (a.suggested_qty > 0 ? 1 : 0);
        }
        return b.purchase_count - a.purchase_count;
      });

    res.json({
      receipt_count: receiptCount,
      window_days: 30,
      suggestions,
    });
  },
);

// ─── POST /api/shopping/deep-link ──────────────────────────────────────────────
// Returns the deep link for a given item without recording a click.
// Useful for grocery-list buttons that need the URL on demand.
router.post(
  "/shopping/deep-link",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const { store, item_name } = req.body as { store?: string; item_name?: string };
    if (!isStore(store)) {
      res.status(400).json({ error: "store is not a supported partner" });
      return;
    }
    if (!item_name?.trim()) {
      res.status(400).json({ error: "item_name is required" });
      return;
    }
    res.json({ url: buildDeepLink(store, item_name) });
  },
);

// ─── POST /api/shopping/pack-offers ───────────────────────────────────────────
// Returns whole-pack offers (per partner: pack_qty, packs_needed, unit_price,
// line_total) for an arbitrary list of items. Used by the meal-planner grocery
// list to render the same pack chips + basket totals as the Smart Shopping
// page without having to duplicate the catalogue or rounding logic on the
// client.
router.post(
  "/shopping/pack-offers",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const body = req.body as { items?: Array<{ name?: string; unit?: string; qty?: number }> };
    if (!Array.isArray(body?.items)) {
      res.status(400).json({ error: "items must be an array" });
      return;
    }
    // Hard cap to keep this endpoint cheap and resistant to abuse.
    const MAX_ITEMS = 200;
    if (body.items.length > MAX_ITEMS) {
      res.status(400).json({ error: `items must contain at most ${MAX_ITEMS} entries` });
      return;
    }
    const { map: priceOverrides } = await loadPartnerPriceMap(supabaseAdmin);
    const offers = body.items.map((it) => {
      const name = String(it?.name ?? "").trim();
      const unit = (String(it?.unit ?? "pcs").trim() || "pcs").toLowerCase();
      const qty = Number(it?.qty ?? 0) || 0;
      return {
        name,
        unit,
        pack_offers: name ? computePackOffers(name, unit, qty, priceOverrides) : [],
      };
    });
    res.json({ offers });
  },
);

// ─── POST /api/shopping/clicks ────────────────────────────────────────────────
router.post(
  "/shopping/clicks",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const { store, item_name, source = "shopping" } = req.body as {
      store?: string;
      item_name?: string;
      source?: string;
    };

    if (!isStore(store)) {
      res.status(400).json({ error: "store is not a supported partner" });
      return;
    }
    if (!item_name?.trim()) {
      res.status(400).json({ error: "item_name is required" });
      return;
    }
    const src =
      source === "grocery_list" ? "grocery_list"
      : source === "bulk_basket" ? "bulk_basket"
      : "shopping";
    const url = buildDeepLink(store, item_name);

    const { error } = await supabaseAdmin.from("affiliate_clicks").insert({
      user_id: userId,
      store,
      item_name: item_name.trim(),
      source: src,
      deep_link_url: url || null,
    });

    if (error) {
      if (isTableMissing(error)) {
        // Table not yet created — return URL so the redirect still works
        res.status(200).json({ url, recorded: false, reason: "affiliate_clicks table missing" });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    res.status(201).json({ url, recorded: true });
  },
);

// ─── GET /api/admin/affiliate-stats ───────────────────────────────────────────
router.get(
  "/admin/affiliate-stats",
  requireAuth,
  requireAdmin,
  async (_req, res: Response): Promise<void> => {
    const now = Date.now();
    const since7 = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();
    const since30 = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();

    const { data, error } = await supabaseAdmin
      .from("affiliate_clicks")
      .select("store, item_name, clicked_at, source");

    if (error) {
      if (isTableMissing(error)) {
        res.json({
          lifetime: 0,
          last_30_days: 0,
          last_7_days: 0,
          by_store: { instamart: 0, blinkit: 0, noon: 0, instashop: 0, talabat: 0 },
          by_source: { shopping: 0, grocery_list: 0, bulk_basket: 0 },
          top_items: [],
          table_missing: true,
          catalog_size: CATALOG_SIZE,
          catalog_updated_at: CATALOG_UPDATED_AT,
          partner_prices: await getPartnerPriceStatus(supabaseAdmin),
        });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    const priceStatus = await getPartnerPriceStatus(supabaseAdmin);
    const rows = (data ?? []) as Array<{ store: string; item_name: string; clicked_at: string; source: string | null }>;

    let lifetime = rows.length;
    let last7 = 0;
    let last30 = 0;
    const byStore: Record<string, number> = { instamart: 0, blinkit: 0, noon: 0, instashop: 0, talabat: 0 };
    const bySource: Record<string, number> = { shopping: 0, grocery_list: 0, bulk_basket: 0 };
    const itemMap = new Map<string, { name: string; clicks: number; instamart: number; blinkit: number; noon: number }>();

    for (const r of rows) {
      if (r.clicked_at >= since7) last7++;
      if (r.clicked_at >= since30) last30++;
      byStore[r.store] = (byStore[r.store] ?? 0) + 1;
      bySource[r.source ?? "shopping"] = (bySource[r.source ?? "shopping"] ?? 0) + 1;
      const key = r.item_name.toLowerCase().trim();
      const existing = itemMap.get(key) ?? { name: r.item_name.trim(), clicks: 0, instamart: 0, blinkit: 0, noon: 0 };
      existing.clicks += 1;
      if (r.store === "instamart") existing.instamart += 1;
      if (r.store === "blinkit") existing.blinkit += 1;
      if (r.store === "noon") existing.noon += 1;
      itemMap.set(key, existing);
    }

    const topItems = Array.from(itemMap.values())
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, 10);

    res.json({
      lifetime,
      last_30_days: last30,
      last_7_days: last7,
      by_store: byStore,
      by_source: bySource,
      top_items: topItems,
      table_missing: false,
      catalog_size: CATALOG_SIZE,
      catalog_updated_at: CATALOG_UPDATED_AT,
      partner_prices: priceStatus,
    });
  },
);

// ─── GET /api/admin/partner-prices/status ─────────────────────────────────────
// Returns row count, freshness and source breakdown for the partner_prices
// table. Used by the admin "Pack catalog" card to show "last refreshed
// 2 hours ago" alongside the curated catalog size.
router.get(
  "/admin/partner-prices/status",
  requireAuth,
  requireAdmin,
  async (_req, res: Response): Promise<void> => {
    try {
      const status = await getPartnerPriceStatus(supabaseAdmin);
      res.json({
        ...status,
        catalog_size: CATALOG_SIZE,
        catalog_updated_at: CATALOG_UPDATED_AT,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to load price status" });
    }
  },
);

// ─── POST /api/admin/partner-prices/refresh ──────────────────────────────────
// Re-seeds the curated rows, overlays any configured live feed, and grows
// the catalog from real receipt items so suggestions reflect today's
// actual partner prices instead of the static curated defaults.
router.post(
  "/admin/partner-prices/refresh",
  requireAuth,
  requireAdmin,
  async (_req, res: Response): Promise<void> => {
    try {
      const summary = await refreshPartnerPrices(supabaseAdmin);
      res.json(summary);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Refresh failed" });
    }
  },
);

export default router;
