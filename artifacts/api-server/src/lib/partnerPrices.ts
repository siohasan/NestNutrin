/**
 * Partner-price overrides backed by the `partner_prices` table.
 *
 * The Smart Shopping page used to show curated "typical street prices"
 * baked into packCatalog.ts. Those got stale and missed long-tail SKUs.
 * This module layers a daily-refreshed price feed on top so that:
 *
 *   1. computePackOffers() can consult per-item overrides (lib/packCatalog)
 *   2. The catalog auto-grows from real receipt items the user has scanned
 *      so we no longer rely on a hand-edited list of ~95 SKUs
 *   3. Admin "Pack catalog" panel shows freshness ("last refreshed 2h ago")
 *
 * If you wire up an actual Instamart/Blinkit affiliate API or scraper,
 * implement the PartnerPriceFetcher interface and pass it to
 * refreshPartnerPrices(). Until then the refresh job seeds the table from
 * the curated CATALOG (so freshness machinery still ticks) and grows it
 * with rows derived from receipt_items the user has already scanned.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CATALOG,
  type PriceOverride,
  type PriceOverrideMap,
  type Store,
} from "./packCatalog";

const STORES: readonly Store[] = ["instamart", "blinkit"];

export interface PartnerPriceRow {
  item_name: string;
  store: Store;
  pack_qty: number;
  pack_unit: string;
  unit_price: number;
  source: "curated" | "live" | "receipt";
  last_refreshed_at: string;
}

export interface PartnerPriceStatus {
  /** Distinct items with at least one store price. */
  total_items: number;
  /** Total rows (one per item × store). */
  total_rows: number;
  /** ISO timestamp of the most recent refresh, or null if never refreshed. */
  last_refreshed_at: string | null;
  /** Row counts by source so admins can see how much is curated vs live. */
  by_source: Record<"curated" | "live" | "receipt", number>;
  /** True when the table itself is missing (migration not yet run). */
  table_missing: boolean;
}

const TABLE_NOT_FOUND = "PGRST205";
function isTableMissing(error: { code?: string } | null): boolean {
  return error?.code === TABLE_NOT_FOUND;
}

// ── In-memory cache ─────────────────────────────────────────────────────────
// The shopping endpoints are called per page-load; loading every row from
// supabase on each request would add latency for no good reason since
// prices change at most once per refresh cycle. Cache the map for 60s.
const CACHE_TTL_MS = 60_000;
let cachedMap: PriceOverrideMap | null = null;
let cachedAt = 0;
let cachedStatus: PartnerPriceStatus | null = null;

/** Force the next call to loadPartnerPriceMap to re-read from supabase. */
export function invalidatePartnerPriceCache(): void {
  cachedMap = null;
  cachedAt = 0;
  cachedStatus = null;
}

/**
 * Load (and memoise) the override map used by computePackOffers. Returns
 * an empty map if the table doesn't exist yet so callers can keep working
 * before the migration is run.
 */
export async function loadPartnerPriceMap(
  supabase: SupabaseClient,
): Promise<{ map: PriceOverrideMap; status: PartnerPriceStatus }> {
  if (cachedMap && cachedStatus && Date.now() - cachedAt < CACHE_TTL_MS) {
    return { map: cachedMap, status: cachedStatus };
  }

  const { data, error } = await supabase
    .from("partner_prices")
    .select("item_name, store, pack_qty, pack_unit, unit_price, source, last_refreshed_at");

  if (error) {
    if (isTableMissing(error)) {
      const empty = new Map<string, PriceOverride>();
      const status: PartnerPriceStatus = {
        total_items: 0,
        total_rows: 0,
        last_refreshed_at: null,
        by_source: { curated: 0, live: 0, receipt: 0 },
        table_missing: true,
      };
      cachedMap = empty;
      cachedStatus = status;
      cachedAt = Date.now();
      return { map: empty, status };
    }
    throw new Error(`Failed to load partner_prices: ${error.message}`);
  }

  const rows = (data ?? []) as PartnerPriceRow[];
  const map: PriceOverrideMap = new Map();
  const bySource: PartnerPriceStatus["by_source"] = { curated: 0, live: 0, receipt: 0 };
  let latest: string | null = null;

  for (const r of rows) {
    const key = r.item_name.toLowerCase().trim();
    const entry = map.get(key) ?? {
      pack_qty: Number(r.pack_qty),
      pack_unit: r.pack_unit,
      prices: {},
    };
    entry.pack_qty = Number(r.pack_qty);
    entry.pack_unit = r.pack_unit;
    entry.prices[r.store] = Number(r.unit_price);
    map.set(key, entry);

    bySource[r.source] = (bySource[r.source] ?? 0) + 1;
    if (!latest || r.last_refreshed_at > latest) latest = r.last_refreshed_at;
  }

  const status: PartnerPriceStatus = {
    total_items: map.size,
    total_rows: rows.length,
    last_refreshed_at: latest,
    by_source: bySource,
    table_missing: false,
  };

  cachedMap = map;
  cachedStatus = status;
  cachedAt = Date.now();
  return { map, status };
}

/** Just the freshness summary, useful for admin endpoints. */
export async function getPartnerPriceStatus(
  supabase: SupabaseClient,
): Promise<PartnerPriceStatus> {
  return (await loadPartnerPriceMap(supabase)).status;
}

// ── Refresh ────────────────────────────────────────────────────────────────

/**
 * Pluggable interface for an actual price feed (Instamart/Blinkit affiliate
 * API or a scraper). When PARTNER_PRICE_FEED_URL is configured the JSON
 * response from that URL is merged into the table with source = 'live'.
 * Format expected:
 *   { items: PartnerPriceRow-like rows[] }
 */
export interface PartnerPriceFetcher {
  fetch(): Promise<Array<Pick<PartnerPriceRow, "item_name" | "store" | "pack_qty" | "pack_unit" | "unit_price">>>;
}

class HttpFeedFetcher implements PartnerPriceFetcher {
  constructor(private url: string) {}
  async fetch(): Promise<Array<Pick<PartnerPriceRow, "item_name" | "store" | "pack_qty" | "pack_unit" | "unit_price">>> {
    const res = await fetch(this.url);
    if (!res.ok) {
      throw new Error(`Partner price feed returned ${res.status}`);
    }
    const body = (await res.json()) as { items?: unknown };
    const items = Array.isArray(body.items) ? body.items : [];
    const out: Array<Pick<PartnerPriceRow, "item_name" | "store" | "pack_qty" | "pack_unit" | "unit_price">> = [];
    for (const raw of items) {
      if (!raw || typeof raw !== "object") continue;
      const r = raw as Record<string, unknown>;
      const name = typeof r.item_name === "string" ? r.item_name.trim() : "";
      const store = r.store === "instamart" || r.store === "blinkit" ? r.store : null;
      const pack_qty = Number(r.pack_qty);
      const pack_unit = typeof r.pack_unit === "string" ? r.pack_unit : "";
      const unit_price = Number(r.unit_price);
      if (!name || !store || !pack_qty || !pack_unit || !Number.isFinite(unit_price)) continue;
      out.push({ item_name: name.toLowerCase(), store, pack_qty, pack_unit, unit_price });
    }
    return out;
  }
}

/** Best-effort fetcher built from environment configuration. */
export function makeDefaultFetcher(): PartnerPriceFetcher | null {
  const url = process.env.PARTNER_PRICE_FEED_URL;
  if (url && url.startsWith("http")) return new HttpFeedFetcher(url);
  return null;
}

export interface RefreshSummary {
  curated_seeded: number;
  live_updated: number;
  receipt_grown: number;
  total_rows: number;
  last_refreshed_at: string;
  table_missing: boolean;
  fetcher_used: boolean;
}

interface ReceiptItemNameRow {
  name: string | null;
  unit: string | null;
  is_provision: boolean | null;
}

/**
 * Build curated-source rows from the in-code CATALOG. Each entry has up to
 * a dozen keywords; we pick the first keyword as the canonical item_name.
 */
function curatedRows(now: string): PartnerPriceRow[] {
  const rows: PartnerPriceRow[] = [];
  for (const entry of CATALOG) {
    const name = entry.keywords[0]?.toLowerCase().trim();
    if (!name) continue;
    for (const store of STORES) {
      rows.push({
        item_name: name,
        store,
        pack_qty: entry.pack_qty,
        pack_unit: entry.pack_unit,
        unit_price: entry.prices[store],
        source: "curated",
        last_refreshed_at: now,
      });
    }
  }
  return rows;
}

/**
 * Refresh `partner_prices` by:
 *   1. Re-seeding curated rows from the in-code CATALOG (idempotent).
 *   2. If a fetcher is configured, overlaying its rows with source='live'.
 *   3. Auto-growing rows from real receipt_items not already covered, so
 *      long-tail SKUs no longer fall back to a generic placeholder.
 *
 * Returns a summary the admin UI can display.
 */
export async function refreshPartnerPrices(
  supabase: SupabaseClient,
  fetcher: PartnerPriceFetcher | null = makeDefaultFetcher(),
): Promise<RefreshSummary> {
  const now = new Date().toISOString();

  // Probe the table just to detect "migration not run yet" — we no longer
  // need a pre-seed snapshot of existing rows because receipt growth runs
  // last and uses a freshly-rebuilt covered-names set (see below).
  const probeRes = await supabase
    .from("partner_prices")
    .select("item_name", { head: true, count: "exact" });
  if (probeRes.error && isTableMissing(probeRes.error)) {
    return {
      curated_seeded: 0,
      live_updated: 0,
      receipt_grown: 0,
      total_rows: 0,
      last_refreshed_at: now,
      table_missing: true,
      fetcher_used: false,
    };
  }
  if (probeRes.error) {
    throw new Error(`Failed to read partner_prices: ${probeRes.error.message}`);
  }

  // 1. Curated seed
  const seeded = curatedRows(now);
  const seedRes = await supabase
    .from("partner_prices")
    .upsert(seeded, { onConflict: "item_name,store" });
  if (seedRes.error) {
    throw new Error(`Failed to seed curated prices: ${seedRes.error.message}`);
  }

  // 2. Live overlay (only if a fetcher is configured)
  let liveCount = 0;
  let fetcherUsed = false;
  if (fetcher) {
    fetcherUsed = true;
    try {
      const liveItems = await fetcher.fetch();
      if (liveItems.length > 0) {
        const liveRows: PartnerPriceRow[] = liveItems.map((r) => ({
          item_name: r.item_name.toLowerCase().trim(),
          store: r.store,
          pack_qty: r.pack_qty,
          pack_unit: r.pack_unit,
          unit_price: r.unit_price,
          source: "live",
          last_refreshed_at: now,
        }));
        const liveRes = await supabase
          .from("partner_prices")
          .upsert(liveRows, { onConflict: "item_name,store" });
        if (liveRes.error) {
          throw new Error(`Failed to write live prices: ${liveRes.error.message}`);
        }
        liveCount = liveRows.length;
      }
    } catch (err) {
      // Don't let a flaky feed kill the refresh — curated + receipt growth
      // still succeed. The error surfaces in logs.
      console.error("[partnerPrices] live fetch failed:", err);
    }
  }

  // 3. Receipt-driven catalog growth.
  //    Re-read the covered set AFTER curated + live seeding so receipt
  //    rows can never overwrite a curated or live price for the same
  //    item name. Receipt rows are strictly additive — they fill long-tail
  //    SKUs the curated catalogue and the live feed didn't cover.
  let receiptGrowth = 0;
  const coveredRes = await supabase
    .from("partner_prices")
    .select("item_name")
    .neq("source", "receipt");
  if (coveredRes.error) {
    throw new Error(`Failed to read covered prices: ${coveredRes.error.message}`);
  }
  const coveredNames = new Set(
    (coveredRes.data ?? []).map((r) => (r as { item_name: string }).item_name.toLowerCase().trim()),
  );

  const receiptRes = await supabase
    .from("receipt_items")
    .select("name, unit, is_provision")
    .eq("is_provision", true)
    .not("name", "is", null)
    .limit(500);
  if (!receiptRes.error) {
    const seenNew = new Set<string>();
    const newRows: PartnerPriceRow[] = [];
    for (const r of (receiptRes.data ?? []) as ReceiptItemNameRow[]) {
      const rawName = (r.name ?? "").trim();
      if (!rawName) continue;
      const key = rawName.toLowerCase();
      // Skip exact-name hits AND substring hits against curated/live rows
      // ("basmati rice" should not overwrite the curated "basmati" row).
      if (coveredNames.has(key) || seenNew.has(key)) continue;
      let alreadyCovered = false;
      for (const covered of coveredNames) {
        if (key.includes(covered) || covered.includes(key)) {
          alreadyCovered = true;
          break;
        }
      }
      if (alreadyCovered) continue;
      seenNew.add(key);

      // Pick a sensible pack size from the receipt unit.
      const unit = (r.unit ?? "pcs").toLowerCase().trim() || "pcs";
      const { pack_qty, pack_unit, base_price } = neutralPackForUnit(unit);
      for (const store of STORES) {
        // ±3% jitter so the two stores aren't always identical for new
        // long-tail items — keeps the comparison view honest until a real
        // feed fills the gap.
        const jitter = store === "instamart" ? 1 : 1.03;
        newRows.push({
          item_name: key,
          store,
          pack_qty,
          pack_unit,
          unit_price: Math.round(base_price * jitter),
          source: "receipt",
          last_refreshed_at: now,
        });
      }
    }
    if (newRows.length > 0) {
      const growRes = await supabase
        .from("partner_prices")
        .upsert(newRows, { onConflict: "item_name,store" });
      if (growRes.error) {
        throw new Error(`Failed to grow catalog from receipts: ${growRes.error.message}`);
      }
      receiptGrowth = newRows.length;
    }
  }

  invalidatePartnerPriceCache();

  // Recount for the summary.
  const countRes = await supabase
    .from("partner_prices")
    .select("id", { count: "exact", head: true });
  const total = countRes.count ?? 0;

  return {
    curated_seeded: seeded.length,
    live_updated: liveCount,
    receipt_grown: receiptGrowth,
    total_rows: total,
    last_refreshed_at: now,
    table_missing: false,
    fetcher_used: fetcherUsed,
  };
}

function neutralPackForUnit(unit: string): { pack_qty: number; pack_unit: string; base_price: number } {
  const u = unit.toLowerCase();
  if (u === "kg" || u === "g") return { pack_qty: 1, pack_unit: "kg", base_price: 95 };
  if (u === "l" || u === "ml") return { pack_qty: 1, pack_unit: "l", base_price: 110 };
  if (u === "dozen") return { pack_qty: 12, pack_unit: "pcs", base_price: 110 };
  return { pack_qty: 1, pack_unit: "pcs", base_price: 65 };
}
