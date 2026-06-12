import { Router, type IRouter, type Request, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { supabaseAdmin } from "../lib/supabase";

const router: IRouter = Router();

const VALID_PRESET_UNITS = new Set([
  "kg", "g", "l", "ml", "piece", "bunch", "box", "tray", "packet", "dozen", "pack",
]);
// Custom units like "25 kg", "500g pack", "1L bottle". Keep short and printable.
const CUSTOM_UNIT_RE = /^[a-z0-9][a-z0-9 .\-\/]{0,29}$/i;
function isValidUnit(u: string): boolean {
  const v = u.toLowerCase().trim();
  return VALID_PRESET_UNITS.has(v) || CUSTOM_UNIT_RE.test(v);
}

function key(name: string): string {
  return name.toLowerCase().trim();
}

interface PriceBookRow {
  id: string;
  user_id: string | null;
  ingredient_name: string;
  ingredient_key: string;
  price: number;
  unit: string;
  currency: string;
}

// Fetch the user's effective price book: global seeds + the user's own rows,
// with per-user rows overriding seeds of the same ingredient key.
async function loadMergedPricebook(userId: string): Promise<PriceBookRow[]> {
  const { data, error } = await supabaseAdmin
    .from("price_book")
    .select("*")
    .or(`user_id.is.null,user_id.eq.${userId}`)
    .order("ingredient_name", { ascending: true });
  if (error) throw new Error(error.message);
  const seen = new Set<string>();
  const userKeys = new Set(
    (data ?? []).filter((r) => r.user_id === userId).map((r) => r.ingredient_key),
  );
  return (data ?? []).filter((r) => {
    if (r.user_id == null && userKeys.has(r.ingredient_key)) return false;
    const dedupe = `${r.user_id ?? "global"}:${r.ingredient_key}`;
    if (seen.has(dedupe)) return false;
    seen.add(dedupe);
    return true;
  }) as PriceBookRow[];
}

router.get("/pricebook", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  try {
    res.json(await loadMergedPricebook(userId));
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "Failed to load price book" });
  }
});

router.post("/pricebook", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const body = req.body as { ingredient_name?: string; price?: number; unit?: string; currency?: string };
  const name = (body.ingredient_name ?? "").trim();
  const price = Number(body.price);
  const unit = (body.unit ?? "kg").trim();
  const currency = (body.currency ?? "INR").trim().toUpperCase();
  if (!name) {
    res.status(400).json({ error: "ingredient_name is required" });
    return;
  }
  if (!Number.isFinite(price) || price < 0) {
    res.status(400).json({ error: "price must be a non-negative number" });
    return;
  }
  if (!isValidUnit(unit)) {
    res.status(400).json({ error: `invalid unit "${unit}"` });
    return;
  }

  const { data, error } = await supabaseAdmin
    .from("price_book")
    .upsert(
      {
        user_id: userId,
        ingredient_name: name,
        ingredient_key: key(name),
        price,
        unit,
        currency,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,ingredient_key" },
    )
    .select()
    .single();
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  res.json(data);
});

router.put("/pricebook/:id", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { id } = req.params;
  const body = req.body as { price?: number; unit?: string; currency?: string };
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.price !== undefined) {
    const p = Number(body.price);
    if (!Number.isFinite(p) || p < 0) {
      res.status(400).json({ error: "price must be a non-negative number" });
      return;
    }
    patch["price"] = p;
  }
  if (body.unit !== undefined) {
    if (!isValidUnit(body.unit)) {
      res.status(400).json({ error: "invalid unit" });
      return;
    }
    patch["unit"] = body.unit;
  }
  if (body.currency !== undefined) patch["currency"] = String(body.currency).toUpperCase();

  // Look up the row first. If it's a global seed (user_id=null) we cannot edit it
  // directly — clone it as a user-specific override instead.
  const { data: existing } = await supabaseAdmin.from("price_book").select("*").eq("id", id).single();
  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  if (existing.user_id == null) {
    const { data, error } = await supabaseAdmin
      .from("price_book")
      .upsert(
        {
          user_id: userId,
          ingredient_name: existing.ingredient_name,
          ingredient_key: existing.ingredient_key,
          price: patch["price"] ?? existing.price,
          unit: patch["unit"] ?? existing.unit,
          currency: patch["currency"] ?? existing.currency,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,ingredient_key" },
      )
      .select()
      .single();
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json(data);
    return;
  }
  if (existing.user_id !== userId) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const { data, error } = await supabaseAdmin
    .from("price_book")
    .update(patch)
    .eq("id", id)
    .select()
    .single();
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  res.json(data);
});

router.delete("/pricebook/:id", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { id } = req.params;
  const { data: existing } = await supabaseAdmin.from("price_book").select("user_id").eq("id", id).single();
  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  if (existing.user_id == null || existing.user_id !== userId) {
    res.status(403).json({ error: "Cannot delete a seed row" });
    return;
  }
  const { error } = await supabaseAdmin.from("price_book").delete().eq("id", id);
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  res.json({ ok: true });
});

// Bulk replace the user's price book from an uploaded spreadsheet. The uploaded
// list becomes the source of truth: each valid row is upserted as a user-owned
// entry and any of the user's previous rows not present in the upload are removed.
router.post("/pricebook/import", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const body = req.body as {
    items?: Array<{ ingredient_name?: string; price?: number | string; unit?: string; currency?: string }>;
  };
  if (!Array.isArray(body.items)) {
    res.status(400).json({ error: "items must be an array" });
    return;
  }

  const now = new Date().toISOString();
  const errors: Array<{ row: number; message: string }> = [];
  // Dedupe by ingredient key — last occurrence wins.
  const valid = new Map<string, {
    user_id: string; ingredient_name: string; ingredient_key: string;
    price: number; unit: string; currency: string; updated_at: string;
  }>();

  body.items.forEach((it, idx) => {
    const rowNum = idx + 1;
    const name = String(it?.ingredient_name ?? "").trim();
    if (!name) {
      // Skip fully-blank rows silently; flag rows that have data but no name.
      const hasOther = String(it?.price ?? "").trim() !== "" || String(it?.unit ?? "").trim() !== "";
      if (hasOther) errors.push({ row: rowNum, message: "missing ingredient name" });
      return;
    }
    // Blank price (Number("") === 0) is allowed and means "needs price".
    const price = Number(it?.price ?? 0);
    if (!Number.isFinite(price) || price < 0) {
      errors.push({ row: rowNum, message: `"${name}": price must be a non-negative number` });
      return;
    }
    const unit = String(it?.unit ?? "kg").trim() || "kg";
    if (!isValidUnit(unit)) {
      errors.push({ row: rowNum, message: `"${name}": invalid unit "${unit}"` });
      return;
    }
    const currency = (String(it?.currency ?? "INR").trim() || "INR").toUpperCase();
    valid.set(key(name), {
      user_id: userId,
      ingredient_name: name,
      ingredient_key: key(name),
      price,
      unit,
      currency,
      updated_at: now,
    });
  });

  if (valid.size === 0) {
    res.status(400).json({ error: "No valid rows to import", errors });
    return;
  }

  // Snapshot the user's existing rows so we can prune ones missing from the upload.
  const { data: existingUser, error: exErr } = await supabaseAdmin
    .from("price_book")
    .select("id, ingredient_key")
    .eq("user_id", userId);
  if (exErr) {
    res.status(500).json({ error: exErr.message });
    return;
  }

  // Upsert first (no empty window where the user has no prices).
  const upsertRows = [...valid.values()];
  const { error: upErr } = await supabaseAdmin
    .from("price_book")
    .upsert(upsertRows, { onConflict: "user_id,ingredient_key" });
  if (upErr) {
    res.status(500).json({ error: upErr.message });
    return;
  }

  // Remove the user's previous rows that aren't in the uploaded set.
  const staleIds = (existingUser ?? [])
    .filter((r) => !valid.has(r.ingredient_key))
    .map((r) => r.id);
  if (staleIds.length > 0) {
    const { error: delErr } = await supabaseAdmin.from("price_book").delete().in("id", staleIds);
    if (delErr) {
      res.status(500).json({ error: delErr.message });
      return;
    }
  }

  try {
    const rows = await loadMergedPricebook(userId);
    res.json({ imported: upsertRows.length, errors, rows });
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "Failed to reload price book" });
  }
});

export default router;
