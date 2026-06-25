import { Router, type IRouter, type Request, type Response } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { requireAdmin } from "../middlewares/requireAdmin";
import { computeRecipeNutrition, estimateRecipeNutritionByName } from "../lib/nutritionCompute";
import { resolveGI } from "../lib/glycemicIndex";

const router: IRouter = Router();

/** Parse a simple CSV string into row objects (supports quoted fields). */
function parseCsv(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return [];

  function splitRow(line: string): string[] {
    const fields: string[] = [];
    let i = 0;
    while (i < line.length) {
      if (line[i] === '"') {
        let field = "";
        i++;
        while (i < line.length) {
          if (line[i] === '"' && line[i + 1] === '"') { field += '"'; i += 2; }
          else if (line[i] === '"') { i++; break; }
          else { field += line[i++]; }
        }
        fields.push(field);
        if (line[i] === ",") i++;
      } else {
        const end = line.indexOf(",", i);
        if (end === -1) { fields.push(line.slice(i)); break; }
        fields.push(line.slice(i, end));
        i = end + 1;
      }
    }
    return fields;
  }

  const headers = splitRow(lines[0]);
  return lines.slice(1).map(line => {
    const values = splitRow(line);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => { row[h.trim()] = (values[idx] ?? "").trim(); });
    return row;
  });
}

router.get(
  "/admin/stats",
  requireAuth,
  requireAdmin,
  async (_req, res): Promise<void> => {
    const [productsRes, recipesRes, usersRes] = await Promise.all([
      supabaseAdmin
        .from("products")
        .select("id", { count: "exact", head: true })
        .eq("is_active", true),
      supabaseAdmin
        .from("recipes")
        .select("id", { count: "exact", head: true })
        .eq("is_active", true),
      supabaseAdmin
        .from("profiles")
        .select("id", { count: "exact", head: true }),
    ]);

    res.json({
      total_products: productsRes.count ?? 0,
      total_recipes: recipesRes.count ?? 0,
      active_users: usersRes.count ?? 0,
    });
  },
);

router.post(
  "/admin/recipes",
  requireAuth,
  requireAdmin,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const {
      name,
      cuisine,
      course,
      diet_types,
      emoji,
      prep_time,
      servings,
      nutrition,
      ingredients,
      instructions,
      youtube_link,
      channel,
      subscribers,
      cost,
    } = req.body;

    if (!name) {
      res.status(400).json({ error: "name is required" });
      return;
    }

    const { data, error } = await supabaseAdmin
      .from("recipes")
      .insert({
        name,
        cuisine,
        course,
        diet_types,
        emoji,
        prep_time,
        servings,
        nutrition,
        ingredients,
        instructions,
        youtube_link,
        channel,
        subscribers,
        cost: cost == null ? null : Number(cost),
        is_active: true,
      })
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.status(201).json(data);
  },
);

router.put(
  "/admin/recipes/:id",
  requireAuth,
  requireAdmin,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const updates = req.body;

    const { data, error } = await supabaseAdmin
      .from("recipes")
      .update(updates)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(data);
  },
);

router.delete(
  "/admin/recipes/:id",
  requireAuth,
  requireAdmin,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    const { error } = await supabaseAdmin
      .from("recipes")
      .update({ is_active: false })
      .eq("id", id);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ success: true, message: "Recipe deactivated" });
  },
);

router.get(
  "/admin/recipes/export",
  requireAuth,
  requireAdmin,
  async (_req, res): Promise<void> => {
    const { data, error } = await supabaseAdmin
      .from("recipes")
      .select("id,name,cuisine,course,diet_types,prep_time,servings,cost,is_active")
      .order("name");

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const header = "id,name,cuisine,course,diet_types,prep_time,servings,cost,is_active";
    const rows = (data ?? []).map(r =>
      [
        r.id,
        `"${String(r.name ?? "").replace(/"/g, '""')}"`,
        `"${String(r.cuisine ?? "").replace(/"/g, '""')}"`,
        `"${String(r.course ?? "").replace(/"/g, '""')}"`,
        `"${(Array.isArray(r.diet_types) ? r.diet_types : []).join(";")}"`,
        r.prep_time ?? "",
        r.servings ?? "",
        r.cost ?? "",
        r.is_active ? "true" : "false",
      ].join(",")
    );

    const csv = [header, ...rows].join("\n");
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", 'attachment; filename="recipes.csv"');
    res.send(csv);
  }
);

router.post(
  "/admin/recipes/import",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { csv } = req.body as { csv?: string };
    if (!csv || typeof csv !== "string") {
      res.status(400).json({ error: "csv field (string) is required" });
      return;
    }

    const rows = parseCsv(csv);
    if (rows.length === 0) {
      res.status(400).json({ error: "No data rows found in CSV" });
      return;
    }

    const records = rows.map(r => ({
      name: r.name,
      cuisine: r.cuisine || null,
      course: r.course || null,
      diet_types: r.diet_types ? r.diet_types.split(";").map(s => s.trim()) : null,
      prep_time: r.prep_time ? parseInt(r.prep_time) : null,
      servings: r.servings ? parseInt(r.servings) : null,
      cost: r.cost && r.cost.trim() !== "" ? Number(r.cost) : null,
      is_active: r.is_active !== "false",
    })).filter(r => r.name);

    // Fetch existing names to determine insert vs update split
    const names = records.map(r => r.name);
    const { data: existing } = await supabaseAdmin
      .from("recipes")
      .select("id,name")
      .in("name", names);
    const existingNames = new Set((existing ?? []).map(e => e.name));

    const toInsert = records.filter(r => !existingNames.has(r.name));
    const toUpdate = records.filter(r => existingNames.has(r.name));

    const inserted: { id: string; name: string }[] = [];
    const updated: { id: string; name: string }[] = [];

    if (toInsert.length > 0) {
      const { data: insertData, error: insertErr } = await supabaseAdmin
        .from("recipes")
        .insert(toInsert)
        .select("id,name");
      if (insertErr) {
        res.status(500).json({ error: insertErr.message });
        return;
      }
      inserted.push(...(insertData ?? []));
    }

    for (const rec of toUpdate) {
      const existingRow = (existing ?? []).find(e => e.name === rec.name);
      if (!existingRow) continue;
      const { data: upd } = await supabaseAdmin
        .from("recipes")
        .update(rec)
        .eq("id", existingRow.id)
        .select("id,name")
        .single();
      if (upd) updated.push(upd);
    }

    res.json({ imported: inserted.length + updated.length, inserted: inserted.length, updated: updated.length });
  }
);

interface RecipeJsonRow {
  name?: string;
  cuisine?: string;
  course?: string;
  diet_types?: string | string[];
  prep_time?: number | null;
  servings?: number | null;
  ingredients?: string | string[];
  instructions?: string | string[];
  emoji?: string;
  youtube_link?: string;
  channel?: string;
  subscribers?: string;
  cost?: number | string | null;
  is_active?: boolean;
}

router.post(
  "/admin/recipes/import-json",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { rows } = req.body as { rows?: RecipeJsonRow[] };
    if (!rows || !Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: "rows array is required" });
      return;
    }

    const toArray = (v: string | string[] | undefined): string[] | null => {
      if (!v) return null;
      if (Array.isArray(v)) return v.filter(Boolean);
      return v.split(/\n|;|,/).map(s => s.trim()).filter(Boolean);
    };

    const records = rows
      .filter(r => r.name)
      .map(r => ({
        name: String(r.name!).trim(),
        cuisine: r.cuisine || null,
        course: r.course || null,
        diet_types: toArray(r.diet_types),
        prep_time: r.prep_time ? Number(r.prep_time) || null : null,
        servings: r.servings ? Number(r.servings) || null : null,
        ingredients: toArray(r.ingredients),
        instructions: toArray(r.instructions),
        emoji: r.emoji || null,
        youtube_link: r.youtube_link || null,
        channel: r.channel || null,
        subscribers: r.subscribers || null,
        cost: r.cost == null || r.cost === "" ? null : Number(r.cost),
        is_active: r.is_active !== false,
      }));

    if (records.length === 0) {
      res.status(400).json({ error: "No valid rows with a 'Recipie' or 'name' column found. Check your column headers." });
      return;
    }

    // Deduplicate within batch by lowercased name (last occurrence wins).
    // Postgres ON CONFLICT cannot handle duplicate keys in a single statement.
    const seen = new Map<string, typeof records[number]>();
    for (const r of records) {
      seen.set(r.name.toLowerCase(), r);
    }
    const deduped = Array.from(seen.values());
    const skippedDupes = records.length - deduped.length;

    // name has a UNIQUE constraint — upsert handles insert + update in one call
    const { data: upserted, error: upsertErr } = await supabaseAdmin
      .from("recipes")
      .upsert(deduped, { onConflict: "name", ignoreDuplicates: false })
      .select("id,name");

    if (upsertErr) {
      console.error("[recipes/import-json] upsert error:", upsertErr);
      console.error("[recipes/import-json] sample row:", JSON.stringify(deduped[0]));
      res.status(500).json({
        error: upsertErr.message,
        details: upsertErr.details ?? null,
        hint: upsertErr.hint ?? null,
        code: upsertErr.code ?? null,
      });
      return;
    }

    res.json({
      imported: (upserted ?? []).length,
      inserted: (upserted ?? []).length,
      updated: 0,
      skippedDuplicates: skippedDupes,
    });
  },
);

interface ProductJsonRow {
  name?: string;
  category?: string;
  unit?: string;
  brand?: string;
}

router.post(
  "/admin/products/import-json",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { rows } = req.body as { rows?: ProductJsonRow[] };
    if (!rows || !Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: "rows array is required" });
      return;
    }

    const records = rows
      .filter(r => r.name)
      .map(r => ({
        name: String(r.name!).trim(),
        category: r.category || "Other",
        unit: r.unit || "pcs",
        brand: r.brand || null,
        is_active: true,
      }));

    if (records.length === 0) {
      res.status(400).json({ error: "No valid rows with a name found" });
      return;
    }

    const seen = new Map<string, typeof records[number]>();
    for (const r of records) seen.set(r.name.toLowerCase(), r);
    const deduped = Array.from(seen.values());
    const skippedDupes = records.length - deduped.length;

    const { data: upserted, error: upsertErr } = await supabaseAdmin
      .from("products")
      .upsert(deduped, { onConflict: "name", ignoreDuplicates: false })
      .select("id,name");

    if (upsertErr) {
      console.error("[products/import-json] upsert error:", upsertErr);
      res.status(500).json({
        error: upsertErr.message,
        details: upsertErr.details ?? null,
        hint: upsertErr.hint ?? null,
        code: upsertErr.code ?? null,
      });
      return;
    }

    res.json({
      imported: (upserted ?? []).length,
      inserted: (upserted ?? []).length,
      updated: 0,
      skippedDuplicates: skippedDupes,
    });
  },
);

router.get(
  "/admin/products/export",
  requireAuth,
  requireAdmin,
  async (_req, res): Promise<void> => {
    const { data, error } = await supabaseAdmin
      .from("products")
      .select("id,name,category,unit,is_active")
      .order("name");

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const header = "id,name,category,unit,is_active";
    const rows = (data ?? []).map(r =>
      [
        r.id,
        `"${String(r.name ?? "").replace(/"/g, '""')}"`,
        `"${String(r.category ?? "").replace(/"/g, '""')}"`,
        `"${String(r.unit ?? "").replace(/"/g, '""')}"`,
        r.is_active ? "true" : "false",
      ].join(",")
    );

    const csv = [header, ...rows].join("\n");
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", 'attachment; filename="products.csv"');
    res.send(csv);
  }
);

router.post(
  "/admin/products/import",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { csv } = req.body as { csv?: string };
    if (!csv || typeof csv !== "string") {
      res.status(400).json({ error: "csv field (string) is required" });
      return;
    }

    const rows = parseCsv(csv);
    if (rows.length === 0) {
      res.status(400).json({ error: "No data rows found in CSV" });
      return;
    }

    const records = rows.map(r => ({
      name: r.name,
      category: r.category || "Other",
      unit: r.unit || "pcs",
      is_active: r.is_active !== "false",
    })).filter(r => r.name);

    // Fetch existing names to determine insert vs update split
    const names = records.map(r => r.name);
    const { data: existing } = await supabaseAdmin
      .from("products")
      .select("id,name")
      .in("name", names);
    const existingNames = new Set((existing ?? []).map(e => e.name));

    const toInsert = records.filter(r => !existingNames.has(r.name));
    const toUpdate = records.filter(r => existingNames.has(r.name));

    const inserted: { id: string; name: string }[] = [];
    const updated: { id: string; name: string }[] = [];

    if (toInsert.length > 0) {
      const { data: insertData, error: insertErr } = await supabaseAdmin
        .from("products")
        .insert(toInsert)
        .select("id,name");
      if (insertErr) {
        res.status(500).json({ error: insertErr.message });
        return;
      }
      inserted.push(...(insertData ?? []));
    }

    for (const rec of toUpdate) {
      const existingRow = (existing ?? []).find(e => e.name === rec.name);
      if (!existingRow) continue;
      const { data: upd } = await supabaseAdmin
        .from("products")
        .update(rec)
        .eq("id", existingRow.id)
        .select("id,name")
        .single();
      if (upd) updated.push(upd);
    }

    res.json({ imported: inserted.length + updated.length, inserted: inserted.length, updated: updated.length });
  }
);

/**
 * Compute & store nutrition for recipes via USDA FoodData Central.
 * Body: { onlyMissing?: boolean, limit?: number, recipeId?: string }
 * - onlyMissing (default true): skip recipes that already have nutrition.cal > 0
 * - limit (default 100): max recipes to process per call (USDA rate limits)
 * - recipeId: process a single recipe by id (overrides onlyMissing/limit)
 */
router.post(
  "/admin/recipes/compute-nutrition",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { onlyMissing = true, limit = 100, offset, recipeId } = (req.body ?? {}) as {
      onlyMissing?: boolean;
      limit?: number;
      offset?: number;
      recipeId?: string;
    };

    let query = supabaseAdmin
      .from("recipes")
      .select("id,name,ingredients,servings,nutrition,cuisine,course")
      .eq("is_active", true)
      .order("id", { ascending: true });

    if (recipeId) {
      query = query.eq("id", recipeId);
    } else {
      const lim = Math.min(Math.max(1, limit), 500);
      // CRITICAL: when onlyMissing=true we MUST push the "needs work"
      // filter into SQL. Otherwise every batch fetches the same first N
      // recipes by id, in-memory filtering drops them all once they have
      // nutrition, and the loop breaks at processed=0 — leaving every
      // recipe past the first page permanently unprocessed (the "stuck
      // at 24%" bug). With the SQL filter, each batch is guaranteed to
      // be `limit` recipes that actually need computing.
      if (onlyMissing) {
        query = query
          .or("nutrition.is.null,nutrition->cal.is.null,nutrition->cal.eq.0")
          .limit(lim);
      } else {
        const off = Math.max(0, offset ?? 0);
        query = query.range(off, off + lim - 1);
      }
    }

    const { data: recipes, error } = await query;
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    // Process every recipe. Those with ingredients are computed from them;
    // recipes whose ingredients can't be matched (matched=0 / cal=0) OR have no
    // ingredient list fall back to a Gemini estimate from the dish name — so no
    // recipe is left showing 0 nutrition.
    const candidates = recipes ?? [];

    let processed = 0;
    let updated = 0;
    let failed = 0;
    const errors: { name: string; error: string }[] = [];

    // Time budget so we return BEFORE the serverless function limit (60s) instead
    // of 504-ing. Whatever we don't finish this request, the client loop resumes.
    const deadline = Date.now() + 40_000;

    for (const r of candidates) {
      if (Date.now() > deadline) break;
      processed++;
      try {
        const ings = Array.isArray(r.ingredients) ? (r.ingredients as string[]) : [];
        let nutrition =
          ings.length > 0
            ? await computeRecipeNutrition(ings, (r.servings as number | null) ?? null)
            : null;
        // Fall back to an AI estimate when ingredient matching produced nothing.
        if (!nutrition || nutrition.cal === 0 || nutrition.matched === 0) {
          const ctx = [r.cuisine, r.course].filter(Boolean).join(" ").trim();
          const est = await estimateRecipeNutritionByName(r.name as string, ctx || undefined);
          if (est) nutrition = est;
        }
        if (!nutrition) {
          failed++;
          errors.push({ name: r.name as string, error: "no ingredients and AI estimate unavailable" });
          continue;
        }
        const { error: updErr } = await supabaseAdmin
          .from("recipes")
          .update({ nutrition })
          .eq("id", r.id);
        if (updErr) {
          failed++;
          errors.push({ name: r.name as string, error: updErr.message });
        } else {
          updated++;
        }
      } catch (err) {
        failed++;
        errors.push({
          name: r.name as string,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    res.json({
      processed,
      updated,
      failed,
      remaining: recipeId ? 0 : Math.max(0, candidates.length - processed),
      errors: errors.slice(0, 10),
    });
  },
);

/** Quick stats: how many recipes have nutrition data. */
router.get(
  "/admin/recipes/nutrition-stats",
  requireAuth,
  requireAdmin,
  async (_req, res): Promise<void> => {
    const { count: total } = await supabaseAdmin
      .from("recipes")
      .select("id", { count: "exact", head: true })
      .eq("is_active", true);
    const { count: withNutrition } = await supabaseAdmin
      .from("recipes")
      .select("id", { count: "exact", head: true })
      .eq("is_active", true)
      .not("nutrition", "is", null)
      .gt("nutrition->cal", 0);
    res.json({
      total: total ?? 0,
      withNutrition: withNutrition ?? 0,
      missing: (total ?? 0) - (withNutrition ?? 0),
    });
  },
);

/**
 * One-off, idempotent backfill: recompute stored nutrition (corrected
 * protein/calories via canonicalised lookups + real GL) for COMMUNITY recipes.
 *
 * community_recipes.ingredients is TEXT[], so we reuse the same compute path the
 * catalog uses (computeRecipeNutrition, which now applies USDA aliasing + a real
 * GI-weighted glycemic load). That returns per-serving figures; community_recipes
 * stores whole-recipe totals, so we multiply back up by servings. The optional
 * `gl` column is written best-effort so a not-yet-migrated DB
 * (glycemic_load_migration.sql) never fails the totals update.
 *
 * Body: { limit?: number (default 100, max 500), offset?: number }
 */
router.post(
  "/admin/community/recompute-nutrition",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { limit = 100, offset = 0 } = (req.body ?? {}) as { limit?: number; offset?: number };
    const lim = Math.min(Math.max(1, limit), 500);
    const off = Math.max(0, offset);

    const { data: rows, error } = await supabaseAdmin
      .from("community_recipes")
      .select("id,title,ingredients,servings")
      .order("id", { ascending: true })
      .range(off, off + lim - 1);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const scanned = (rows ?? []).length;
    const candidates = (rows ?? []).filter(
      (r) => Array.isArray(r.ingredients) && r.ingredients.length > 0,
    );

    let processed = 0;
    let updated = 0;
    let failed = 0;
    const errors: { name: string; error: string }[] = [];

    for (const r of candidates) {
      processed++;
      try {
        const servings = Math.max(1, Number(r.servings) || 1);
        const n = await computeRecipeNutrition(r.ingredients as string[], servings);
        // computeRecipeNutrition is per-serving; community totals are whole-recipe.
        const totals = {
          total_calories: Math.round(n.cal * servings),
          total_protein: Math.round(n.protein * servings * 10) / 10,
          total_carbs: Math.round(n.carbs * servings * 10) / 10,
          total_fat: Math.round(n.fat * servings * 10) / 10,
          total_fiber: Math.round(n.fiber * servings * 10) / 10,
          total_sodium: Math.round(n.sodium * servings),
          total_grams: Math.round(n.total_grams * servings),
        };
        const { error: updErr } = await supabaseAdmin
          .from("community_recipes")
          .update(totals)
          .eq("id", r.id);
        if (updErr) {
          failed++;
          errors.push({ name: r.title as string, error: updErr.message });
          continue;
        }
        updated++;
        // Best-effort GL (optional column). Whole-recipe GL = per-serving × servings.
        const gl = Math.round(n.gl * servings * 100) / 100;
        const { error: glErr } = await supabaseAdmin
          .from("community_recipes")
          .update({ gl })
          .eq("id", r.id);
        if (glErr) console.warn("[admin] community gl backfill skipped:", glErr.message);
      } catch (err) {
        failed++;
        errors.push({
          name: r.title as string,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    res.json({
      // `scanned` is the number of rows fetched this page (before the
      // empty-ingredient filter). The client advances `offset` by `scanned`
      // and stops only when a partial page (scanned < lim) is returned, so
      // recipes without ingredients never short-circuit the loop.
      scanned,
      processed,
      updated,
      failed,
      remaining: scanned < lim ? 0 : lim,
      errors: errors.slice(0, 10),
    });
  },
);

/**
 * One-off, idempotent backfill: recompute the stored glycemic load for IMPORTED
 * recipes from their already-enriched ingredient rows (carbs_per_100g × grams ×
 * GI/100). Self-contained — no USDA/AI calls — so it's fast and safe to re-run.
 * Writes the optional `gl` column best-effort.
 *
 * Body: { limit?: number (default 200, max 500), offset?: number }
 */
router.post(
  "/admin/imports/recompute-gl",
  requireAuth,
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const { limit = 200, offset = 0 } = (req.body ?? {}) as { limit?: number; offset?: number };
    const lim = Math.min(Math.max(1, limit), 500);
    const off = Math.max(0, offset);

    const { data: heads, error } = await supabaseAdmin
      .from("imported_recipes")
      .select("id,name")
      .order("id", { ascending: true })
      .range(off, off + lim - 1);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    let processed = 0;
    let updated = 0;
    let failed = 0;
    const errors: { name: string; error: string }[] = [];

    for (const h of heads ?? []) {
      processed++;
      try {
        const { data: ings, error: ingErr } = await supabaseAdmin
          .from("imported_recipe_ingredients")
          .select("name,grams,carbs_per_100g")
          .eq("recipe_id", h.id);
        if (ingErr) {
          // Never write GL=0 on a read failure — that would silently corrupt
          // a recipe's stored glycemic load. Count it as failed and move on.
          failed++;
          errors.push({ name: h.name as string, error: ingErr.message });
          continue;
        }
        let gl = 0;
        for (const ing of ings ?? []) {
          const carbsG = ((Number(ing.carbs_per_100g) || 0) * (Number(ing.grams) || 0)) / 100;
          gl += carbsG * (resolveGI(ing.name as string) / 100);
        }
        gl = Math.round(gl * 100) / 100;
        const { error: updErr } = await supabaseAdmin
          .from("imported_recipes")
          .update({ gl })
          .eq("id", h.id);
        if (updErr) {
          failed++;
          errors.push({ name: h.name as string, error: updErr.message });
        } else {
          updated++;
        }
      } catch (err) {
        failed++;
        errors.push({
          name: h.name as string,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const scanned = (heads ?? []).length;
    res.json({
      scanned,
      processed,
      updated,
      failed,
      remaining: scanned < lim ? 0 : lim,
      errors: errors.slice(0, 10),
    });
  },
);

/** Harris-Benedict BMR → TDEE daily calorie estimate. Returns null if data incomplete. */
function calcDailyCalories(m: {
  age: number | null;
  gender: string | null;
  weight_kg: number | null;
  height_cm: number | null;
  health_goal: string | null;
}): number | null {
  if (!m.age || !m.weight_kg || !m.height_cm) return null;
  const isMale = m.gender === "male";
  const bmr = isMale
    ? 88.362 + 13.397 * m.weight_kg + 4.799 * m.height_cm - 5.677 * m.age
    : 447.593 + 9.247 * m.weight_kg + 3.098 * m.height_cm - 4.33 * m.age;
  const multiplier: Record<string, number> = {
    "Weight Loss": 1.2,
    Maintenance: 1.55,
    "Weight Gain": 1.725,
    "Muscle Gain": 1.725,
  };
  return Math.round(bmr * (multiplier[m.health_goal ?? ""] ?? 1.55));
}

router.get(
  "/admin/users",
  requireAuth,
  requireAdmin,
  async (_req, res): Promise<void> => {
    const { data: profiles, error: profilesError } = await supabaseAdmin
      .from("profiles")
      .select("id, name, email, food_culture, created_at")
      .order("created_at", { ascending: false });

    if (profilesError) {
      res.status(500).json({ error: profilesError.message });
      return;
    }

    const userIds = (profiles ?? []).map((p) => p.id);

    const [kitchenRes, membersRes] = await Promise.all([
      supabaseAdmin
        .from("kitchen_items")
        .select("user_id, name, category")
        .in("user_id", userIds),
      supabaseAdmin
        .from("household_members")
        .select("user_id, name, age, gender, weight_kg, height_cm, health_goal")
        .in("user_id", userIds),
    ]);

    const kitchenItems = kitchenRes.data ?? [];
    const members = membersRes.data ?? [];

    const users = (profiles ?? []).map((profile) => {
      const uk = kitchenItems.filter((k) => k.user_id === profile.id);
      const um = members.filter((m) => m.user_id === profile.id);

      const categories = [
        ...new Set(uk.map((k) => k.category).filter(Boolean)),
      ] as string[];

      const householdMembers = um.map((m) => ({
        name: m.name,
        age: m.age as number | null,
        gender: m.gender as string | null,
        weight_kg: m.weight_kg as number | null,
        height_cm: m.height_cm as number | null,
        health_goal: m.health_goal as string | null,
        daily_calories: calcDailyCalories({
          age: m.age as number | null,
          gender: m.gender as string | null,
          weight_kg: m.weight_kg as number | null,
          height_cm: m.height_cm as number | null,
          health_goal: m.health_goal as string | null,
        }),
      }));

      return {
        id: profile.id as string,
        name: profile.name as string | null,
        email: profile.email as string | null,
        food_culture: profile.food_culture as string | null,
        created_at: profile.created_at as string | null,
        kitchen_items_count: uk.length,
        kitchen_categories: categories,
        household_members: householdMembers,
        total_household_calories: householdMembers.reduce(
          (s, m) => s + (m.daily_calories ?? 0),
          0,
        ),
      };
    });

    res.json(users);
  },
);

router.get(
  "/admin/config-status",
  requireAuth,
  requireAdmin,
  (_req: Request, res: Response) => {
    res.json({
      google_vision_key: !!process.env.GOOGLE_API_KEY,
      gemini_key: !!process.env.AI_INTEGRATIONS_GEMINI_API_KEY,
    });
  },
);

export default router;
