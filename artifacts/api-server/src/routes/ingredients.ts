import { Router, type IRouter, type Request, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { supabaseAdmin } from "../lib/supabase";
import { lookupFallback } from "../utils/nutritionLookup";
import { generateContentWithTimeout } from "../lib/geminiTimeout";

const router: IRouter = Router();

const TABLE_NOT_FOUND = "PGRST205";
function isTableMissing(error: { code?: string } | null): boolean {
  return error?.code === TABLE_NOT_FOUND;
}

// Nutrition stored on every ingredient, normalised to PER 100g.
// sodium is in milligrams; everything else in grams (kcal is energy).
interface NutritionPer100g {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  sodium: number;
}

type IngredientSource = "openfoodfacts" | "fallback" | "gemini-estimate";

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

// ─── Open Food Facts (barcode product endpoint) ─────────────────────────────
interface OffResult {
  name: string;
  brand: string | null;
  image_url: string | null;
  serving_size: string | null;
  category: string | null;
  nutrition: NutritionPer100g;
  nutritionComplete: boolean;
}

async function fetchOffProduct(code: string): Promise<OffResult | null> {
  try {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
      code,
    )}.json`;
    const r = await fetch(url, {
      // OFF can be slow from a datacenter; 5s gave spurious "not found" misses
      // for products that ARE in the DB. 10s trades a little latency for far
      // fewer false negatives on flaky/cellular networks.
      signal: AbortSignal.timeout(10000),
      headers: { "User-Agent": "NestNutrin/1.0 (ingredient-library)" },
    });
    if (!r.ok) return null;
    const data = (await r.json()) as {
      status?: number;
      product?: Record<string, unknown>;
    };
    if (data.status !== 1 || !data.product) return null;
    const p = data.product;
    const name = String(p.product_name || p.product_name_en || "").trim();
    const brand =
      String(p.brands || "")
        .split(",")[0]
        ?.trim() || null;
    if (!name && !brand) return null;

    const n = (p.nutriments as Record<string, unknown>) || {};
    const has = (k: string): boolean =>
      n[k] !== undefined && n[k] !== null && n[k] !== "";
    // Grams per serving — used to convert per-serving values to per 100g when
    // OFF only provides per-serving figures.
    const servingG = num(p.serving_quantity);

    // Prefer the already-normalised *_100g field; otherwise convert the
    // *_serving value using the serving weight. Returns 0 when neither exists.
    const per100 = (key100: string, keyServing: string): number => {
      if (has(key100)) return num(n[key100]);
      if (servingG > 0 && has(keyServing))
        return (num(n[keyServing]) * 100) / servingG;
      return 0;
    };
    // A metric counts as "present" if either its per-100g or (convertible)
    // per-serving value is available — distinguishes a real 0 from missing.
    const present = (base: string): boolean =>
      has(`${base}_100g`) || (servingG > 0 && has(`${base}_serving`));

    let kcal = per100("energy-kcal_100g", "energy-kcal_serving");
    if (kcal <= 0 && has("energy-kcal")) kcal = num(n["energy-kcal"]);

    const sodiumG = per100("sodium_100g", "sodium_serving");
    const saltG = per100("salt_100g", "salt_serving");
    const sodiumMg =
      sodiumG > 0 ? sodiumG * 1000 : saltG > 0 ? (saltG / 2.5) * 1000 : 0;

    const nutrition: NutritionPer100g = {
      kcal,
      protein: per100("proteins_100g", "proteins_serving"),
      carbs: per100("carbohydrates_100g", "carbohydrates_serving"),
      fat: per100("fat_100g", "fat_serving"),
      fiber: per100("fiber_100g", "fiber_serving"),
      sugar: per100("sugars_100g", "sugars_serving"),
      sodium: sodiumMg,
    };

    // Treat OFF data as complete when energy AND the core macros are actually
    // reported — judged by KEY PRESENCE, not value > 0. OFF records a genuine
    // zero (bottled water, diet soda, black coffee) as a present key and omits
    // the key entirely when data is missing, so presence is the correct signal.
    // Using kcal > 0 here wrongly rejected legitimately zero-calorie products,
    // dead-ending them at "no nutrition" (and Gemini can't rescue a bare brand
    // name like "Masafi").
    const energyPresent =
      has("energy-kcal_100g") ||
      has("energy-kcal") ||
      (servingG > 0 && has("energy-kcal_serving"));
    const nutritionComplete =
      energyPresent &&
      present("proteins") &&
      present("carbohydrates") &&
      present("fat");

    const category =
      String(p.categories || "")
        .split(",")
        .pop()
        ?.trim() || null;

    return {
      name: name || brand || "",
      brand,
      image_url: String(p.image_url || p.image_front_url || "") || null,
      serving_size: String(p.serving_size || "").trim() || null,
      category,
      nutrition,
      nutritionComplete,
    };
  } catch {
    return null;
  }
}

// Curated fallback table (utils/nutritionLookup) mapped to the per-100g shape.
function fallbackNutrition(name: string): NutritionPer100g | null {
  const fb = lookupFallback(name);
  if (!fb) return null;
  return {
    kcal: fb.cal_per_100g,
    protein: fb.protein_per_100g,
    carbs: fb.carbs_per_100g,
    fat: fb.fat_per_100g,
    fiber: fb.fiber_per_100g,
    sugar: 0, // curated table has no sugar breakdown
    sodium: fb.sodium_per_100g,
  };
}

// Gemini estimate by name (reuses the existing integration — no new key).
async function geminiEstimate(name: string): Promise<NutritionPer100g | null> {
  try {
    const prompt = `Estimate per-100g nutrition for the food product "${name}". fiber and sugar in grams, sodium in milligrams. Reply ONLY with JSON: {"kcal":number,"protein":number,"carbs":number,"fat":number,"fiber":number,"sugar":number,"sodium":number}. No markdown.`;
    const response = await generateContentWithTimeout({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { maxOutputTokens: 512, responseMimeType: "application/json", thinkingConfig: { thinkingBudget: 0 } },
    });
    const txt = (response.text ?? "").trim().replace(/^```json\s*|```$/g, "");
    const o = JSON.parse(txt) as Record<string, unknown>;
    const kcal = num(o.kcal);
    if (kcal <= 0) return null;
    return {
      kcal,
      protein: num(o.protein),
      carbs: num(o.carbs),
      fat: num(o.fat),
      fiber: Math.max(0, num(o.fiber)),
      sugar: Math.max(0, num(o.sugar)),
      sodium: Math.max(0, num(o.sodium)),
    };
  } catch {
    return null;
  }
}

// Dedup by close (case-insensitive) name: append the barcode to an existing
// row, otherwise insert a new shared ingredient. Shared by the barcode and
// name-resolve routes so the library grows consistently for everyone.
type SaveResult =
  | { ok: true; ingredient: Record<string, unknown>; source: IngredientSource }
  | { ok: false; status: number; error: string };

async function saveResolvedIngredient(opts: {
  name: string;
  nutrition: NutritionPer100g;
  source: IngredientSource;
  code: string | null;
  userId: string;
  aliases?: string[];
  category?: string | null;
  serving_size?: string | null;
  image_url?: string | null;
}): Promise<SaveResult> {
  const { name, nutrition, source, code, userId } = opts;

  const { data: nameMatch } = await supabaseAdmin
    .from("ingredients")
    .select("*")
    .ilike("name", name)
    .limit(1)
    .maybeSingle();

  if (nameMatch) {
    const existingCodes: string[] = nameMatch.barcodes ?? [];
    if (code && !existingCodes.includes(code)) {
      const barcodes = Array.from(new Set([...existingCodes, code]));
      const { data: updated, error: updErr } = await supabaseAdmin
        .from("ingredients")
        .update({ barcodes })
        .eq("id", nameMatch.id)
        .select("*")
        .single();
      if (updErr) return { ok: false, status: 500, error: updErr.message };
      return { ok: true, ingredient: updated, source: updated.source };
    }
    return { ok: true, ingredient: nameMatch, source: nameMatch.source };
  }

  const insertRow = {
    name,
    aliases: opts.aliases ?? [],
    category: opts.category ?? null,
    default_unit: null,
    serving_size: opts.serving_size ?? null,
    nutrition_per_100g: nutrition,
    barcodes: code ? [code] : [],
    image_url: opts.image_url ?? null,
    source,
    created_by: userId,
  };
  const { data: inserted, error: insErr } = await supabaseAdmin
    .from("ingredients")
    .insert(insertRow)
    .select("*")
    .single();
  if (insErr) {
    if (isTableMissing(insErr))
      return {
        ok: false,
        status: 503,
        error: "Ingredient library not set up. Run the migration.",
      };
    return { ok: false, status: 500, error: insErr.message };
  }
  return { ok: true, ingredient: inserted, source };
}

// Resolve nutrition for a product name: curated fallback DB first, then a
// Gemini estimate. Returns null when neither yields usable numbers.
async function resolveNutritionByName(
  name: string,
): Promise<{ nutrition: NutritionPer100g; source: IngredientSource } | null> {
  const fb = fallbackNutrition(name);
  if (fb) return { nutrition: fb, source: "fallback" };
  const est = await geminiEstimate(name);
  if (est) return { nutrition: est, source: "gemini-estimate" };
  return null;
}

/**
 * GET /ingredients/search?q=...
 * Trigram + alias fuzzy search over the shared ingredient library (top ~20).
 */
router.get(
  "/ingredients/search",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const { data, error } = await supabaseAdmin.rpc("search_ingredients", { q });
    if (error) {
      if (isTableMissing(error)) {
        res.json([]);
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }
    res.json(data ?? []);
  },
);

/**
 * GET /barcode/:code
 * Resolve a scanned barcode to a shared ingredient.
 *   A) dedup: return the existing library row if the barcode is already known.
 *   B) Open Food Facts product lookup (normalised to per-100g).
 *   C) curated fallback DB by name.
 *   D) Gemini estimate by name.
 * On a new resolution, insert a new row (or append the barcode to a close
 * name match) so the library grows for everyone. Always returns
 * { found, source?, ingredient?, code }.
 */
router.get(
  "/barcode/:code",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const code = String(req.params.code || "").trim();
    if (!code) {
      res.status(400).json({ error: "Missing barcode" });
      return;
    }

    // Step A — dedup first (instant, offline-friendly, no external call).
    const { data: existing, error: existErr } = await supabaseAdmin
      .from("ingredients")
      .select("*")
      .contains("barcodes", [code])
      .limit(1)
      .maybeSingle();
    if (existErr && !isTableMissing(existErr)) {
      res.status(500).json({ error: existErr.message });
      return;
    }
    if (existing) {
      res.json({ found: true, source: existing.source, ingredient: existing });
      return;
    }

    // Step B — Open Food Facts.
    const off = await fetchOffProduct(code);
    if (!off || !off.name) {
      res.json({ found: false, code });
      return;
    }

    // Steps B/C/D — resolve nutrition with graceful fallback.
    let nutrition: NutritionPer100g | null = off.nutritionComplete
      ? off.nutrition
      : null;
    let source: IngredientSource = "openfoodfacts";
    if (!nutrition) {
      const resolved = await resolveNutritionByName(off.name);
      if (resolved) {
        nutrition = resolved.nutrition;
        source = resolved.source;
      }
    }
    if (!nutrition) {
      // Product identity known, but no nutrition anywhere — let the user enter
      // it manually (the barcode is returned so the client can pre-store it).
      res.json({ found: false, code, name: off.name });
      return;
    }

    const saved = await saveResolvedIngredient({
      name: off.name,
      nutrition,
      source,
      code,
      userId,
      aliases: off.brand ? [off.brand] : [],
      category: off.category,
      serving_size: off.serving_size,
      image_url: off.image_url,
    });
    if (!saved.ok) {
      res.status(saved.status).json({ error: saved.error });
      return;
    }
    res.json({ found: true, source: saved.source, ingredient: saved.ingredient });
  },
);

/**
 * POST /ingredients/resolve  { name, barcode? }
 * Resolve a product the barcode databases don't know: estimate nutrition from
 * the typed name (curated DB → Gemini) and save it to the shared library,
 * attaching the scanned barcode so the next scan resolves instantly.
 */
router.post(
  "/ingredients/resolve",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const name = String(req.body?.name ?? "").trim();
    const code = String(req.body?.barcode ?? "").trim() || null;
    if (!name) {
      res.status(400).json({ error: "Missing name" });
      return;
    }

    const resolved = await resolveNutritionByName(name);
    if (!resolved) {
      res.json({ found: false, name });
      return;
    }

    const saved = await saveResolvedIngredient({
      name,
      nutrition: resolved.nutrition,
      source: resolved.source,
      code,
      userId,
    });
    if (!saved.ok) {
      res.status(saved.status).json({ error: saved.error });
      return;
    }
    res.json({ found: true, source: saved.source, ingredient: saved.ingredient });
  },
);

export default router;
