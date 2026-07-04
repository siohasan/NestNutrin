import { Router, type IRouter, type Request, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { supabaseAdmin, supabaseForUser } from "../lib/supabase";
import { resolveImageDataUrl } from "../utils/imageInput";
import { canonicalize } from "../utils/canonicalize";
import { generateContentWithTimeout } from "../lib/geminiTimeout";

const router: IRouter = Router();

// ─── helpers ──────────────────────────────────────────────────────────────────

function currentMonthStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

// FX rates: how many INR one unit of each currency is worth. MUST stay in sync
// with utils/priceLookup.ts (INR_PER) and the frontend pricebook.tsx FX_TO_INR.
// Receipts in a month can be recorded in different currencies, so we pivot
// through INR before summing into the single display currency.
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

interface ParsedItem {
  name: string;
  quantity: number;
  unit?: string;
  unit_price?: number;
  total_price?: number;
  is_provision: boolean;
  category?: string;
}

// ─── Grocery-list reconciliation ──────────────────────────────────────────────
// After a receipt is saved, anything on the user's grocery list (provision list)
// that they just bought should drop off automatically — no manual ticking.

function normName(s: string): string {
  return (s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

// Does a grocery-list item match anything on the receipt? Receipt names are
// often cryptic/branded ("INDIAN ONION LOOSE", "TOMATO JORDAN KGS"), while the
// list name is clean ("Onion"). A single-word list name must match a whole word
// on the receipt (so "Oil" doesn't match "Boiled"); multi-word names ("Toor
// Dal") match as a substring, which is safe.
function matchesReceipt(groceryNorm: string, receiptNorms: string[]): boolean {
  if (groceryNorm.length < 3) return false;
  const singleWord = !groceryNorm.includes(" ");
  for (const r of receiptNorms) {
    if (singleWord) {
      if (r.split(" ").includes(groceryNorm)) return true;
    } else if (r.includes(groceryNorm) || groceryNorm.includes(r)) {
      return true;
    }
  }
  return false;
}

interface ProvisionListItemRow {
  name?: string;
  qty_to_buy?: number | string | null;
  purchased?: boolean;
  [k: string]: unknown;
}

/**
 * Mark items on the user's most-recent grocery list as purchased when the
 * receipt shows they were bought. Returns the names cleared (for a toast).
 */
async function reconcileGroceryList(
  userId: string,
  receiptItems: ParsedItem[],
): Promise<string[]> {
  const receiptNorms = receiptItems
    .filter((i) => i.is_provision && i.name?.trim())
    .map((i) => normName(i.name));
  if (receiptNorms.length === 0) return [];

  const { data: lists } = await supabaseAdmin
    .from("provision_lists")
    .select("id, items")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1);
  const list = lists?.[0];
  if (!list || !Array.isArray(list.items)) return [];

  const cleared: string[] = [];
  const updated = (list.items as ProvisionListItemRow[]).map((it) => {
    if (it.purchased || !(Number(it.qty_to_buy) > 0) || !it.name) return it;
    if (matchesReceipt(normName(it.name), receiptNorms)) {
      cleared.push(it.name);
      return { ...it, purchased: true };
    }
    return it;
  });

  if (cleared.length > 0) {
    await supabaseAdmin
      .from("provision_lists")
      .update({ items: updated })
      .eq("id", list.id)
      .eq("user_id", userId);
  }
  return cleared;
}

interface ParsedReceipt {
  valid: boolean;
  reason?: string;
  store_name?: string;
  location?: string;
  currency?: string;
  items?: ParsedItem[];
}

// Map receipt categories → kitchen categories + emoji
const RECEIPT_CAT_TO_KITCHEN: Record<string, { category: string; cat_emoji: string }> = {
  "Grains & Cereals":      { category: "Grains & Rice",       cat_emoji: "🌾" },
  "Pulses & Legumes":      { category: "Dals & Pulses",        cat_emoji: "🫘" },
  "Vegetables":            { category: "Fresh Vegetables",     cat_emoji: "🥦" },
  "Fruits":                { category: "Fresh Fruits",         cat_emoji: "🍎" },
  "Dairy & Eggs":          { category: "Dairy & Paneer",       cat_emoji: "🥛" },
  "Meat & Seafood":        { category: "Eggs, Meat & Fish",    cat_emoji: "🍗" },
  "Oils & Fats":           { category: "Oils & Ghee",          cat_emoji: "🫙" },
  "Spices & Condiments":   { category: "Spices & Masalas",     cat_emoji: "🌿" },
  "Beverages":             { category: "Condiments",           cat_emoji: "🧂" },
  "Snacks & Packaged Food":{ category: "Condiments",           cat_emoji: "🧂" },
  "Cleaning & Hygiene":    { category: "Condiments",           cat_emoji: "🧂" },
};

function mapReceiptCategory(receiptCategory?: string): { category: string; cat_emoji: string } {
  if (!receiptCategory) return { category: "Condiments", cat_emoji: "🧂" };
  return RECEIPT_CAT_TO_KITCHEN[receiptCategory] ?? { category: "Condiments", cat_emoji: "🧂" };
}

/**
 * Sync provision items from a list of ParsedItems into kitchen_items for the user.
 * - Items that already exist (by name, case-insensitive) get their qty incremented.
 * - New items are inserted.
 * Returns { added, updated }.
 */
async function syncItemsToPricebook(userId: string, items: ParsedItem[], currency: string): Promise<void> {
  const { upsertPricebookEntries } = await import("../utils/pricebookSync");
  const entries = items
    .filter((i) => i.is_provision && i.name?.trim())
    .map((i) => {
      const qty = Number(i.quantity) || 1;
      const total = Number(i.total_price);
      const unitPrice = Number.isFinite(Number(i.unit_price)) && Number(i.unit_price) > 0
        ? Number(i.unit_price)
        : Number.isFinite(total) && total > 0 && qty > 0
        ? total / qty
        : null;
      return {
        raw_name: i.name,
        price: unitPrice,
        unit: i.unit ?? "piece",
        currency,
      };
    });
  if (entries.length === 0) return;
  await upsertPricebookEntries(userId, entries);
}

async function syncItemsToKitchen(
  userId: string,
  accessToken: string,
  items: ParsedItem[],
): Promise<{ added: number; updated: number }> {
  const provisionItems = items.filter(i => i.is_provision && i.name?.trim());
  if (provisionItems.length === 0) return { added: 0, updated: 0 };

  const db = supabaseForUser(accessToken);

  // Fetch existing kitchen items. Match on the canonical name_key so "Onion",
  // "Onions" and "Organic Onion 1kg" all resolve to one stocked row instead of
  // accumulating duplicates.
  const { data: existing } = await db.from("kitchen_items").select("id, name, name_key, qty");
  const existingMap = new Map<string, { id: string; qty: number }>();
  for (const k of existing ?? []) {
    const key = (k.name_key ?? canonicalize(k.name)) || k.name.toLowerCase().trim();
    existingMap.set(key, { id: k.id, qty: k.qty ?? 0 });
  }

  // Pre-aggregate the incoming items by canonical key so multiple receipt lines
  // that collapse to the same key (e.g. "Onion" + "Onions") become a single
  // quantity to apply, rather than racing multiple updates against one row.
  const incoming = new Map<
    string,
    { name: string; qty: number; unit: string; category: string; cat_emoji: string }
  >();
  for (const item of provisionItems) {
    const key = canonicalize(item.name);
    const qty = item.quantity ?? 1;
    const agg = incoming.get(key);
    if (agg) {
      agg.qty += qty;
    } else {
      const { category, cat_emoji } = mapReceiptCategory(item.category);
      incoming.set(key, {
        name: item.name.trim(),
        qty,
        unit: item.unit ?? "pcs",
        category,
        cat_emoji,
      });
    }
  }

  let added = 0;
  let updated = 0;

  for (const [key, agg] of incoming) {
    const existingRow = existingMap.get(key);
    if (existingRow) {
      // Increment existing quantity
      await db
        .from("kitchen_items")
        .update({ qty: existingRow.qty + agg.qty })
        .eq("id", existingRow.id);
      updated++;
    } else {
      // Insert new item
      await db.from("kitchen_items").insert({
        user_id: userId,
        name: agg.name,
        name_key: key,
        category: agg.category,
        cat_emoji: agg.cat_emoji,
        qty: agg.qty,
        qty_unit: agg.unit,
        unit: agg.unit,
      });
      added++;
    }
  }

  return { added, updated };
}

async function analyzeReceiptWithGemini(imageDataUrl: string): Promise<ParsedReceipt> {
  const base64 = imageDataUrl.replace(/^data:image\/(\w+);base64,/, "");
  const mimeMatch = imageDataUrl.match(/^data:(image\/\w+);base64,/);
  const mimeType = (mimeMatch?.[1] ?? "image/jpeg") as "image/jpeg" | "image/png" | "image/webp";

  const prompt = `You are a receipt analysis assistant.

STEP 1 — VALIDATION: Look at this image. Is it clearly a receipt or invoice (printed or photographed from a shop, store, restaurant, or any vendor)? If it is NOT a receipt, respond with exactly:
{"valid":false,"reason":"<why it is not a receipt>"}

STEP 2 — EXTRACTION (only if valid): Extract all information from the receipt and respond with this JSON:
{
  "valid": true,
  "store_name": "<store or shop name, or null>",
  "location": "<city/area or full address, or null>",
  "currency": "<ISO currency code e.g. INR, USD, EUR — infer from symbols if needed>",
  "items": [
    {
      "name": "<item name>",
      "quantity": <number>,
      "unit": "<kg/g/L/pc/pack etc, or null>",
      "unit_price": <number or null>,
      "total_price": <number or null>,
      "is_provision": <true if food/grocery/household consumable, false otherwise>,
      "category": "<one of: Grains & Cereals, Pulses & Legumes, Vegetables, Fruits, Dairy & Eggs, Meat & Seafood, Oils & Fats, Spices & Condiments, Beverages, Snacks & Packaged Food, Cleaning & Hygiene, Electronics, Clothing, Other>"
    }
  ]
}

Rules:
- is_provision = true for: food, groceries, beverages, cooking ingredients, household consumables
- is_provision = false for: clothing, electronics, furniture, services, fees
- Quantities must be numbers (e.g. 2, 0.5). Default to 1 if not clear.
- Prices must be numbers without currency symbols.
- Respond with ONLY the JSON, no markdown, no explanation.`;

  const response = await generateContentWithTimeout({
    model: "gemini-2.5-flash",
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType, data: base64 } },
          { text: prompt },
        ],
      },
    ],
    config: {
      // Keep a generous output budget (8192) — lowering it risks truncating
      // long receipts and gives no latency benefit. The latency win comes from
      // disabling the model's "thinking" budget, which is also required so the
      // reasoning tokens don't consume the whole allowance and return empty.
      maxOutputTokens: 8192,
      responseMimeType: "application/json",
      thinkingConfig: { thinkingBudget: 0 },
    },
  }, 40_000);

  const text = response.text?.trim() ?? "";
  const cleaned = text.replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();

  try {
    return JSON.parse(cleaned) as ParsedReceipt;
  } catch {
    return { valid: false, reason: "Failed to parse AI response: " + text.slice(0, 200) };
  }
}

// ─── routes ───────────────────────────────────────────────────────────────────

router.post(
  "/receipts/scan",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const image_data_url = resolveImageDataUrl(req.body);
    if (!image_data_url) {
      res.status(400).json({ error: "image_base64 is required" });
      return;
    }

    let parsed: ParsedReceipt;
    try {
      parsed = await analyzeReceiptWithGemini(image_data_url);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      return;
    }

    if (!parsed.valid) {
      res.json({ valid: false, reason: parsed.reason ?? "Not a receipt" });
      return;
    }

    res.json({
      valid: true,
      store_name: parsed.store_name,
      location: parsed.location,
      currency: parsed.currency ?? "INR",
      items: (parsed.items ?? []).map((item) => ({
        id: crypto.randomUUID(),
        receipt_id: "",
        name: item.name,
        quantity: item.quantity ?? 1,
        unit: item.unit,
        unit_price: item.unit_price,
        total_price: item.total_price,
        is_provision: item.is_provision ?? true,
        category: item.category,
      })),
    });
  },
);

router.get(
  "/receipts",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;

    const { data: scans, error } = await supabaseAdmin
      .from("receipt_scans")
      // Never select image_data_url here — it holds the full base64 photo for
      // every receipt and loading them all at once exhausts the server heap.
      .select("id, store_name, location, currency, scanned_at, status, receipt_items(*)")
      .eq("user_id", userId)
      .order("scanned_at", { ascending: false });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const result = (scans ?? []).map((s) => ({
      id: s.id,
      store_name: s.store_name,
      location: s.location,
      currency: s.currency,
      scanned_at: s.scanned_at,
      status: s.status,
      items: (s.receipt_items ?? []) as ParsedItem[],
    }));

    res.json(result);
  },
);

/**
 * POST /api/receipts
 * Save a confirmed receipt and its items, then auto-sync provision items to kitchen.
 */
router.post(
  "/receipts",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const accessToken = authReq.accessToken!;

    const { store_name, location, currency = "INR", items = [] } = req.body as {
      store_name?: string;
      location?: string;
      currency?: string;
      items?: ParsedItem[];
    };
    const image_data_url = resolveImageDataUrl(req.body);

    const { data: scan, error: scanErr } = await supabaseAdmin
      .from("receipt_scans")
      .insert({
        user_id: userId,
        store_name: store_name ?? null,
        location: location ?? null,
        currency,
        image_data_url: image_data_url ?? null,
        status: "confirmed",
      })
      .select("id")
      .single();

    if (scanErr || !scan) {
      res.status(500).json({ error: scanErr?.message ?? "Failed to create receipt" });
      return;
    }

    if (items.length > 0) {
      const rows = items.map((item) => ({
        receipt_id: scan.id,
        name: item.name,
        quantity: item.quantity ?? 1,
        unit: item.unit ?? null,
        unit_price: item.unit_price ?? null,
        total_price: item.total_price ?? null,
        is_provision: item.is_provision ?? true,
        category: item.category ?? null,
      }));

      const { error: itemsErr } = await supabaseAdmin.from("receipt_items").insert(rows);
      if (itemsErr) {
        res.status(500).json({ error: itemsErr.message });
        return;
      }
    }

    // Auto-sync provision items to kitchen stock
    let kitchenSync = { added: 0, updated: 0 };
    try {
      kitchenSync = await syncItemsToKitchen(userId, accessToken, items);
    } catch {
      // Non-fatal — receipt is saved; kitchen sync failure shouldn't block the response
    }

    // Auto-sync prices into the Price Book (de-duped via Gemini canonical names).
    try {
      await syncItemsToPricebook(userId, items, currency);
    } catch {
      // Non-fatal — receipt is saved; price book sync failure shouldn't block the response.
    }

    // Auto-clear items the user just bought from their grocery list. Non-fatal —
    // a reconciliation failure must never block saving the receipt.
    let cartCleared: string[] = [];
    try {
      cartCleared = await reconcileGroceryList(userId, items);
    } catch {
      // ignore
    }

    const { data: full } = await supabaseAdmin
      .from("receipt_scans")
      .select("id, store_name, location, currency, scanned_at, status, receipt_items(*)")
      .eq("id", scan.id)
      .single();

    res.status(201).json({
      id: full!.id,
      store_name: full!.store_name,
      location: full!.location,
      currency: full!.currency,
      scanned_at: full!.scanned_at,
      status: full!.status,
      items: full!.receipt_items ?? [],
      kitchen_sync: kitchenSync,
      cart_cleared: cartCleared,
    });
  },
);

/**
 * POST /api/receipts/:id/sync-kitchen
 * Manually sync provision items from a saved receipt into kitchen stock.
 * Safe to call multiple times — quantities are added each time (not deduplicated).
 */
router.post(
  "/receipts/:id/sync-kitchen",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const accessToken = authReq.accessToken!;
    const { id } = req.params;

    // Fetch receipt + items (verify ownership)
    const { data: scan, error } = await supabaseAdmin
      .from("receipt_scans")
      .select("id, receipt_items(*)")
      .eq("id", id)
      .eq("user_id", userId)
      .single();

    if (error || !scan) {
      res.status(404).json({ error: "Receipt not found" });
      return;
    }

    const items = (scan.receipt_items ?? []) as ParsedItem[];

    try {
      const result = await syncItemsToKitchen(userId, accessToken, items);
      res.json({ ...result, message: `Added ${result.added}, updated ${result.updated} kitchen items.` });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  },
);

router.get(
  "/receipts/summary",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const month = (req.query.month as string) || currentMonthStr();

    const [year, mon] = month.split("-").map(Number);
    const startDate = new Date(year, mon - 1, 1).toISOString();
    const endDate = new Date(year, mon, 1).toISOString();

    const { data: scans, error } = await supabaseAdmin
      .from("receipt_scans")
      .select("id, currency, receipt_items(*)")
      .eq("user_id", userId)
      .gte("scanned_at", startDate)
      .lt("scanned_at", endDate);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const currency = scans?.find((s) => s.currency)?.currency ?? "INR";
    let totalSpent = 0;

    const provisionMap = new Map<string, { total_quantity: number; total_price: number; purchase_count: number; category?: string }>();
    const nonProvisionMap = new Map<string, { total_quantity: number; total_price: number; purchase_count: number; category?: string }>();

    for (const scan of scans ?? []) {
      for (const item of (scan.receipt_items ?? []) as Array<{
        name: string; quantity: number; total_price?: number; unit_price?: number;
        is_provision: boolean; category?: string;
      }>) {
        const rawPrice = item.total_price ?? (item.unit_price ?? 0) * (item.quantity ?? 1);
        // A month's receipts can be in mixed currencies; convert each into the
        // single display currency before summing so the total isn't a raw mix
        // of e.g. AED and INR amounts.
        const price = convertCurrency(rawPrice, scan.currency, currency);
        totalSpent += price;
        const map = item.is_provision ? provisionMap : nonProvisionMap;
        const existing = map.get(item.name);
        if (existing) {
          existing.total_quantity += item.quantity ?? 1;
          existing.total_price += price;
          existing.purchase_count += 1;
        } else {
          map.set(item.name, {
            total_quantity: item.quantity ?? 1,
            total_price: price,
            purchase_count: 1,
            category: item.category,
          });
        }
      }
    }

    const toArr = (map: typeof provisionMap) =>
      Array.from(map.entries())
        .map(([name, v]) => ({ name, ...v }))
        .sort((a, b) => b.total_price - a.total_price);

    res.json({
      month,
      total_spent: Math.round(totalSpent * 100) / 100,
      currency,
      provision_items: toArr(provisionMap),
      non_provision_items: toArr(nonProvisionMap),
    });
  },
);

router.delete(
  "/receipts/:id",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const { id } = req.params;

    const { error } = await supabaseAdmin
      .from("receipt_scans")
      .delete()
      .eq("id", id)
      .eq("user_id", userId);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ success: true });
  },
);

export default router;
