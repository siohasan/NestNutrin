import { Router, type IRouter, type Request, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { supabaseAdmin } from "../lib/supabase";
import { resolveImageDataUrl } from "../utils/imageInput";
import {
  extractFromImage,
  extractFromText,
  extractFromUrl,
  extractFromYoutube,
  type ExtractedRecipe,
} from "../utils/recipeExtractor";
import { lookupNutrition, type NutritionPer100g } from "../utils/nutritionLookup";
import {
  getPriceBookMap,
  costForIngredient,
  matchPriceRow,
  isFreeCookingWater,
} from "../utils/priceLookup";
import { resolveGI } from "../lib/glycemicIndex";
import { sanitizeCategories, sanitizeMeasureBasis } from "../lib/communityCategories";
import { computeMoodColumns, EMPTY_MOOD_COLUMNS } from "../lib/moodColumns";

const router: IRouter = Router();

// ── Price-book helpers (shared key + unit rules with routes/pricebook.ts) ──────
function pbKey(name: string): string {
  return name.toLowerCase().trim();
}
// Units the cost engine (costForIngredient) can actually convert grams against.
// The recipe edit UI only offers these, so a saved price is always costable.
const PB_EDITABLE_UNITS = new Set(["kg", "g", "l", "ml", "piece", "bunch"]);
function pbValidUnit(u: string): boolean {
  return PB_EDITABLE_UNITS.has(u.toLowerCase().trim());
}
// Currencies the cost engine (priceLookup INR_PER) can normalize. An unknown
// code would silently fall back to rate 1 and distort costs, so reject it.
const PB_VALID_CURRENCIES = new Set(["INR", "AED", "USD", "EUR", "GBP"]);

interface EnrichedIngredient {
  name: string;
  display_qty: string;
  grams: number;
  cal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  fiber_per_100g: number;
  sodium_per_100g: number;
  nutrition_source: NutritionPer100g["source"];
  cost: number | null;
  cost_unmatched: boolean;
}

interface EnrichedRecipe {
  name: string;
  servings: number;
  time_minutes: number;
  ingredients: EnrichedIngredient[];
  steps: string[];
  totals: {
    total_grams: number;
    total_calories: number;
    cal_per_100g: number;
    total_protein: number;
    total_carbs: number;
    total_fat: number;
    total_fiber: number;
    total_sodium: number;
    total_gl: number;
    total_cost: number | null;
    cost_per_100g: number | null;
    currency: string;
  };
}

async function enrich(extracted: ExtractedRecipe, userId: string): Promise<EnrichedRecipe> {
  const book = await getPriceBookMap(userId);
  // costForIngredient normalizes every ingredient's cost into the base currency
  // (INR), so the recipe total is always in INR. The UI converts this once into
  // the user's display currency. (Previously this grabbed the first price-book
  // row's currency, which mislabeled mixed-currency totals.)
  const currency = "INR";

  const ingredients: EnrichedIngredient[] = await Promise.all(
    extracted.ingredients.map(async (i) => {
      const nut = await lookupNutrition(i.name);
      const c = costForIngredient(i.name, i.grams, book);
      return {
        name: i.name,
        display_qty: i.display_qty,
        grams: i.grams,
        cal_per_100g: nut.cal_per_100g,
        protein_per_100g: nut.protein_per_100g,
        carbs_per_100g: nut.carbs_per_100g,
        fat_per_100g: nut.fat_per_100g,
        fiber_per_100g: nut.fiber_per_100g,
        sodium_per_100g: nut.sodium_per_100g,
        nutrition_source: nut.source,
        cost: c.cost,
        cost_unmatched: !c.matched,
      };
    }),
  );

  let totalGrams = 0;
  let totalCal = 0;
  let totalProt = 0;
  let totalCarbs = 0;
  let totalFat = 0;
  let totalFiber = 0;
  let totalSodium = 0;
  let totalGl = 0;     // Σ carbs(g) × GI/100 across ingredients (whole recipe)
  let totalCost = 0;
  let anyCost = false;
  for (const ing of ingredients) {
    const f = ing.grams / 100;
    totalGrams += ing.grams;
    totalCal += ing.cal_per_100g * f;
    totalProt += ing.protein_per_100g * f;
    totalCarbs += ing.carbs_per_100g * f;
    totalFat += ing.fat_per_100g * f;
    totalFiber += ing.fiber_per_100g * f;
    totalSodium += ing.sodium_per_100g * f;
    totalGl += ing.carbs_per_100g * f * (resolveGI(ing.name) / 100);
    if (ing.cost != null) {
      totalCost += ing.cost;
      anyCost = true;
    }
  }
  const calPer100g = totalGrams > 0 ? totalCal / (totalGrams / 100) : 0;
  const costPer100g = anyCost && totalGrams > 0 ? totalCost / (totalGrams / 100) : null;

  // Salt is usually listed "to taste" with no quantity, so it barely registers.
  // Floor sodium to a realistic per-serving level (~500mg) when salt is listed —
  // mirrors computeRecipeNutrition; otherwise imported savory dishes show ~0
  // sodium and a misleading 10/10 sodium health score.
  const svForFloor = Math.max(1, extracted.servings || 1);
  if (ingredients.some((i) => /\bsalt\b/i.test(i.name || ""))) {
    totalSodium = Math.max(totalSodium, 500 * svForFloor);
  }

  return {
    name: extracted.name,
    servings: extracted.servings,
    time_minutes: extracted.time_minutes,
    ingredients,
    steps: extracted.steps,
    totals: {
      total_grams: round(totalGrams),
      total_calories: round(totalCal),
      cal_per_100g: round(calPer100g),
      total_protein: round(totalProt),
      total_carbs: round(totalCarbs),
      total_fat: round(totalFat),
      total_fiber: round(totalFiber),
      total_sodium: round(totalSodium),
      total_gl: round(totalGl),
      total_cost: anyCost ? round(totalCost) : null,
      cost_per_100g: costPer100g != null ? round(costPer100g) : null,
      currency,
    },
  };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

// Infer veg/non-veg from the recipe title + ingredient names so shared recipes
// aren't all blindly labeled "Vegetarian". Keyword match on common animal
// proteins; anything that mentions one is treated as Non-Veg.
const NON_VEG_RE =
  /\b(fish|chicken|mutton|lamb|goat|beef|pork|bacon|ham|turkey|duck|prawns?|shrimps?|crab|squid|lobster|eggs?|meat|keema|qeema|sardines?|mackerel|tuna|salmon|anchov\w*|seafood)\b/i;
function inferDiet(title: string, ingredientNames: string[]): "Vegetarian" | "Non-Veg" {
  const hay = [title, ...ingredientNames].join(" ");
  return NON_VEG_RE.test(hay) ? "Non-Veg" : "Vegetarian";
}

/**
 * Best-effort: persist the whole-recipe glycemic load onto an imported recipe.
 * Wrapped so a missing `gl` column (glycemic_load_migration.sql not yet run)
 * never breaks the import — the frontend falls back to a carbs/2 estimate.
 */
async function persistImportedGl(recipeId: string, gl: number): Promise<void> {
  try {
    const { error } = await supabaseAdmin
      .from("imported_recipes")
      .update({ gl })
      .eq("id", recipeId);
    if (error) console.warn("[imports] gl persist skipped:", error.message);
  } catch (e) {
    console.warn("[imports] gl persist threw:", (e as Error).message);
  }
}

function handleErr(err: unknown, res: Response): void {
  const msg = err instanceof Error ? err.message : "Import failed";
  // Retryable errors (e.g. a YouTube watch that timed out / was refused this
  // pass) carry a flag so the client can auto-retry instead of giving up.
  const retryable = !!(err as { retryable?: boolean })?.retryable;
  res.status(400).json({ error: msg, retryable });
}

router.post("/imports/photo", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const image = resolveImageDataUrl(req.body);
  if (!image) {
    res.status(400).json({ error: "Provide an image as base64" });
    return;
  }
  try {
    const extracted = await extractFromImage(image, "photo");
    const enriched = await enrich(extracted, userId);
    res.json({ ...enriched, suggested_categories: sanitizeCategories(extracted.categories) });
  } catch (e) {
    handleErr(e, res);
  }
});

router.post("/imports/dish", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const image = resolveImageDataUrl(req.body);
  if (!image) {
    res.status(400).json({ error: "Provide an image as base64" });
    return;
  }
  try {
    const extracted = await extractFromImage(image, "dish");
    const enriched = await enrich(extracted, userId);
    res.json({ ...enriched, suggested_categories: sanitizeCategories(extracted.categories) });
  } catch (e) {
    handleErr(e, res);
  }
});

router.post("/imports/url", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { url } = req.body as { url?: string };
  if (!url || !/^https?:\/\//i.test(url)) {
    res.status(400).json({ error: "Provide a valid http(s) URL" });
    return;
  }
  try {
    const extracted = await extractFromUrl(url);
    const enriched = await enrich(extracted, userId);
    res.json({ ...enriched, suggested_categories: sanitizeCategories(extracted.categories) });
  } catch (e) {
    handleErr(e, res);
  }
});

router.post("/imports/text", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { text } = req.body as { text?: string };
  if (!text || text.trim().length < 10) {
    res.status(400).json({ error: "Paste at least a few sentences of recipe text" });
    return;
  }
  try {
    const extracted = await extractFromText(text);
    const enriched = await enrich(extracted, userId);
    res.json({ ...enriched, suggested_categories: sanitizeCategories(extracted.categories) });
  } catch (e) {
    handleErr(e, res);
  }
});

router.post("/imports/youtube", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { url } = req.body as { url?: string };
  if (!url) {
    res.status(400).json({ error: "Please enter a valid YouTube link" });
    return;
  }
  try {
    const extracted = await extractFromYoutube(url);
    const enriched = await enrich(extracted, userId);
    res.json({ ...enriched, suggested_categories: sanitizeCategories(extracted.categories) });
  } catch (e) {
    handleErr(e, res);
  }
});

// Allowed meal-type / course tags a recipe can be filed under. A recipe may
// belong to several at once (e.g. idli sambar = Breakfast AND Dinner).
const ALLOWED_COURSES = [
  "Breakfast",
  "Indian Breakfast",
  "South Indian Breakfast",
  "Lunch",
  "Main Course",
  "Dinner",
  "Snack",
  "Dessert",
  "Side Dish",
];
function sanitizeCourses(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const v of input) {
    if (typeof v === "string" && ALLOWED_COURSES.includes(v)) seen.add(v);
  }
  return [...seen];
}

router.post("/imports/save", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const body = req.body as {
    source_type?: string;
    source_value?: string | null;
    recipe?: EnrichedRecipe;
    courses?: string[];
    categories?: string[];
    measure_basis?: string;
  };
  const r = body.recipe;
  if (!r || !body.source_type) {
    res.status(400).json({ error: "Missing recipe payload" });
    return;
  }
  if (!["photo", "dish", "url", "text", "youtube"].includes(body.source_type)) {
    res.status(400).json({ error: "Invalid source_type" });
    return;
  }

  // Re-enrich so any ingredients the user added/edited on the preview
  // screen get fresh nutrition + cost, and totals are recomputed.
  // Drop empty-name rows and clamp grams to non-negative so user mistakes
  // can't pollute the price-book substring match or produce negative macros.
  const cleanedIngredients = r.ingredients
    .map((i) => ({
      name: (i.name ?? "").trim(),
      display_qty: (i.display_qty ?? "").trim(),
      grams: Math.max(0, Number(i.grams) || 0),
    }))
    .filter((i) => i.name.length > 0);
  if (cleanedIngredients.length === 0) {
    res.status(400).json({ error: "Recipe needs at least one ingredient" });
    return;
  }
  const re = await enrich(
    {
      name: r.name,
      servings: r.servings,
      time_minutes: r.time_minutes,
      ingredients: cleanedIngredients,
      steps: r.steps,
      categories: [],
    },
    userId,
  );

  // Score the parsed ingredients for the mood columns (per nextjs/api-route-example.ts).
  const mood = computeMoodColumns(
    re.ingredients.map((i) => ({ text: i.name, grams: i.grams })),
    re.servings,
  );

  const { data: head, error: headErr } = await supabaseAdmin
    .from("imported_recipes")
    .insert({
      user_id: userId,
      source_type: body.source_type,
      source_value: body.source_value ?? null,
      courses: sanitizeCourses(body.courses),
      categories: sanitizeCategories(body.categories),
      measure_basis: sanitizeMeasureBasis(body.measure_basis),
      name: re.name,
      servings: re.servings,
      time_minutes: re.time_minutes,
      total_calories: re.totals.total_calories,
      cal_per_100g: re.totals.cal_per_100g,
      total_grams: re.totals.total_grams,
      total_protein: re.totals.total_protein,
      total_carbs: re.totals.total_carbs,
      total_fat: re.totals.total_fat,
      total_fiber: re.totals.total_fiber,
      total_sodium: re.totals.total_sodium,
      total_cost: re.totals.total_cost,
      cost_per_100g: re.totals.cost_per_100g,
      currency: re.totals.currency,
      ...(mood ?? {}),
    })
    .select("id")
    .single();
  if (headErr || !head) {
    res.status(500).json({ error: headErr?.message ?? "Save failed" });
    return;
  }

  // Compensating delete: if any child insert fails, roll back the head row so
  // we never leave a partial recipe behind. The ON DELETE CASCADE on the child
  // tables also takes care of any rows that did land before the failure.
  const rollback = async (msg: string): Promise<void> => {
    await supabaseAdmin.from("imported_recipes").delete().eq("id", head.id);
    res.status(500).json({ error: msg });
  };

  if (re.ingredients.length > 0) {
    const ingRows = re.ingredients.map((ing, idx) => ({
      recipe_id: head.id,
      position: idx,
      name: ing.name,
      display_qty: ing.display_qty,
      grams: ing.grams,
      cal_per_100g: ing.cal_per_100g,
      protein_per_100g: ing.protein_per_100g,
      carbs_per_100g: ing.carbs_per_100g,
      fat_per_100g: ing.fat_per_100g,
      fiber_per_100g: ing.fiber_per_100g,
      sodium_per_100g: ing.sodium_per_100g,
      nutrition_source: ing.nutrition_source,
      cost: ing.cost,
      cost_unmatched: ing.cost_unmatched,
    }));
    const { error: ingErr } = await supabaseAdmin.from("imported_recipe_ingredients").insert(ingRows);
    if (ingErr) {
      await rollback(ingErr.message);
      return;
    }
  }

  if (re.steps.length > 0) {
    const stepRows = re.steps.map((s, idx) => ({ recipe_id: head.id, position: idx, text: s }));
    const { error: stepErr } = await supabaseAdmin.from("imported_recipe_steps").insert(stepRows);
    if (stepErr) {
      await rollback(stepErr.message);
      return;
    }
  }

  await persistImportedGl(head.id, re.totals.total_gl);
  res.json({ id: head.id });
});

router.get("/imports/recipes", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { data, error } = await supabaseAdmin
    .from("imported_recipes")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  const ids = (data ?? []).map((r) => r.id);
  // Attach lightweight ingredients[] (name + grams) to each row so the
  // planner can recompute cost per recipe against the user's live price
  // ledger — without this the planner cost chip uses the stored total_cost
  // captured at import time and diverges from the cost sheet, which DOES
  // recompute from ingredients (e.g. 17 AED chip vs 10.78 AED inside).
  let ingByRecipe = new Map<string, Array<{ name: string; grams: number }>>();
  if (ids.length > 0) {
    const { data: ings } = await supabaseAdmin
      .from("imported_recipe_ingredients")
      .select("recipe_id, name, grams, position")
      .in("recipe_id", ids)
      .order("position");
    for (const row of ings ?? []) {
      const arr = ingByRecipe.get(row.recipe_id) ?? [];
      arr.push({ name: String(row.name ?? ""), grams: Number(row.grams) || 0 });
      ingByRecipe.set(row.recipe_id, arr);
    }
  }
  res.json((data ?? []).map((r) => ({ ...r, ingredients: ingByRecipe.get(r.id) ?? [] })));
});

router.get("/imports/recipes/:id", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { id } = req.params;
  const [head, ings, steps] = await Promise.all([
    supabaseAdmin.from("imported_recipes").select("*").eq("id", id).eq("user_id", userId).single(),
    supabaseAdmin.from("imported_recipe_ingredients").select("*").eq("recipe_id", id).order("position"),
    supabaseAdmin.from("imported_recipe_steps").select("*").eq("recipe_id", id).order("position"),
  ]);
  if (head.error || !head.data) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  // Attach the price-book row currently used to cost each ingredient so the edit
  // screen can prefill an editable per-unit price + unit. Free cooking water has
  // no purchasable row (it's always zero), so we leave it unmatched.
  const book = await getPriceBookMap(userId);
  const ingredients = (ings.data ?? []).map((ing) => {
    const row = isFreeCookingWater(pbKey(String(ing.name ?? "")))
      ? null
      : matchPriceRow(String(ing.name ?? ""), book);
    return {
      ...ing,
      pb_price: row ? Number(row.price) : null,
      pb_unit: row ? row.unit : null,
      pb_currency: row ? row.currency : null,
      pb_matched: !!row,
    };
  });
  res.json({ ...head.data, ingredients, steps: steps.data ?? [] });
});

// Edit a saved recipe: replace name/servings/time + ingredients + steps,
// re-running nutrition + price lookup so totals stay consistent.
router.patch("/imports/recipes/:id", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { id } = req.params;
  const body = req.body as {
    name?: string;
    servings?: number;
    time_minutes?: number;
    ingredients?: {
      name: string;
      display_qty?: string;
      grams: number;
      // Optional per-ingredient price correction. When present, it's saved to
      // the user's Price Book (keyed by the literal ingredient name) BEFORE the
      // recipe is re-costed, so this and every other recipe using the same name
      // pick up the new price via the exact-match-first lookup.
      price?: number;
      unit?: string;
      price_currency?: string;
    }[];
    steps?: string[];
    courses?: string[];
    categories?: string[];
    measure_basis?: string;
  };
  const { data: existing } = await supabaseAdmin
    .from("imported_recipes")
    .select("id, source_type, source_value")
    .eq("id", id)
    .eq("user_id", userId)
    .single();
  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  // Persist any per-ingredient price corrections to the user's Price Book first,
  // so the re-enrich below (which rebuilds the price map) uses them. Last write
  // per ingredient key wins. Invalid units/prices are rejected up front.
  const priceRows = new Map<
    string,
    {
      user_id: string;
      ingredient_name: string;
      ingredient_key: string;
      price: number;
      unit: string;
      currency: string;
      updated_at: string;
    }
  >();
  for (const i of body.ingredients ?? []) {
    const name = (i.name ?? "").trim();
    if (!name || i.price === undefined || i.unit === undefined) continue;
    const price = Number(i.price);
    if (!Number.isFinite(price) || price < 0) {
      res.status(400).json({ error: `"${name}": price must be a non-negative number` });
      return;
    }
    const unit = i.unit.toLowerCase().trim();
    if (!pbValidUnit(unit)) {
      res.status(400).json({ error: `"${name}": invalid unit "${i.unit}"` });
      return;
    }
    const currency = (i.price_currency ?? "INR").toUpperCase();
    if (!PB_VALID_CURRENCIES.has(currency)) {
      res.status(400).json({ error: `"${name}": unsupported currency "${currency}"` });
      return;
    }
    priceRows.set(pbKey(name), {
      user_id: userId,
      ingredient_name: name,
      ingredient_key: pbKey(name),
      price,
      unit,
      currency,
      updated_at: new Date().toISOString(),
    });
  }
  if (priceRows.size > 0) {
    const { error: pbErr } = await supabaseAdmin
      .from("price_book")
      .upsert([...priceRows.values()], { onConflict: "user_id,ingredient_key" });
    if (pbErr) {
      res.status(500).json({ error: pbErr.message });
      return;
    }
  }

  const enriched = await enrich(
    {
      name: body.name?.trim() || "Recipe",
      servings: Number(body.servings) || 1,
      time_minutes: Number(body.time_minutes) || 0,
      ingredients: (body.ingredients ?? []).map((i) => ({
        name: i.name,
        display_qty: i.display_qty ?? "",
        grams: Number(i.grams) || 0,
      })),
      steps: body.steps ?? [],
      categories: [],
    },
    userId,
  );

  // Re-score the edited ingredients. A PATCH always rewrites the ingredient
  // list, so when it resolves empty we null the mood columns rather than leave
  // stale scores from a previous version.
  const mood =
    computeMoodColumns(
      enriched.ingredients.map((i) => ({ text: i.name, grams: i.grams })),
      enriched.servings,
    ) ?? EMPTY_MOOD_COLUMNS;

  const { error: updErr } = await supabaseAdmin
    .from("imported_recipes")
    .update({
      name: enriched.name,
      servings: enriched.servings,
      time_minutes: enriched.time_minutes,
      ...mood,
      // Only touch courses when the client explicitly sends them, so other
      // edits (which omit the field) don't wipe an existing categorization.
      ...(body.courses !== undefined ? { courses: sanitizeCourses(body.courses) } : {}),
      ...(body.categories !== undefined ? { categories: sanitizeCategories(body.categories) } : {}),
      ...(body.measure_basis !== undefined ? { measure_basis: sanitizeMeasureBasis(body.measure_basis) } : {}),
      total_calories: enriched.totals.total_calories,
      cal_per_100g: enriched.totals.cal_per_100g,
      total_grams: enriched.totals.total_grams,
      total_protein: enriched.totals.total_protein,
      total_carbs: enriched.totals.total_carbs,
      total_fat: enriched.totals.total_fat,
      total_fiber: enriched.totals.total_fiber,
      total_sodium: enriched.totals.total_sodium,
      total_cost: enriched.totals.total_cost,
      cost_per_100g: enriched.totals.cost_per_100g,
      currency: enriched.totals.currency,
    })
    .eq("id", id);
  if (updErr) {
    res.status(500).json({ error: updErr.message });
    return;
  }

  // Snapshot existing children so we can restore on insert failure
  // (best-effort compensating restore — Supabase has no transactions here).
  const [prevIngs, prevSteps] = await Promise.all([
    supabaseAdmin.from("imported_recipe_ingredients").select("*").eq("recipe_id", id),
    supabaseAdmin.from("imported_recipe_steps").select("*").eq("recipe_id", id),
  ]);
  await supabaseAdmin.from("imported_recipe_ingredients").delete().eq("recipe_id", id);
  await supabaseAdmin.from("imported_recipe_steps").delete().eq("recipe_id", id);

  const restore = async (): Promise<void> => {
    if (prevIngs.data?.length)  await supabaseAdmin.from("imported_recipe_ingredients").insert(prevIngs.data);
    if (prevSteps.data?.length) await supabaseAdmin.from("imported_recipe_steps").insert(prevSteps.data);
  };

  if (enriched.ingredients.length > 0) {
    const ingRows = enriched.ingredients.map((ing, idx) => ({
      recipe_id: id, position: idx,
      name: ing.name, display_qty: ing.display_qty, grams: ing.grams,
      cal_per_100g: ing.cal_per_100g, protein_per_100g: ing.protein_per_100g,
      carbs_per_100g: ing.carbs_per_100g, fat_per_100g: ing.fat_per_100g,
      fiber_per_100g: ing.fiber_per_100g, sodium_per_100g: ing.sodium_per_100g,
      nutrition_source: ing.nutrition_source, cost: ing.cost, cost_unmatched: ing.cost_unmatched,
    }));
    const { error } = await supabaseAdmin.from("imported_recipe_ingredients").insert(ingRows);
    if (error) { await restore(); res.status(500).json({ error: error.message }); return; }
  }
  if (enriched.steps.length > 0) {
    const stepRows = enriched.steps.map((s, idx) => ({ recipe_id: id, position: idx, text: s }));
    const { error } = await supabaseAdmin.from("imported_recipe_steps").insert(stepRows);
    if (error) {
      await supabaseAdmin.from("imported_recipe_ingredients").delete().eq("recipe_id", id);
      await restore();
      res.status(500).json({ error: error.message });
      return;
    }
  }
  await persistImportedGl(Array.isArray(id) ? id[0] : id, enriched.totals.total_gl);
  res.json({ ok: true });
});

// Toggle favorite flag.
router.patch("/imports/recipes/:id/favorite", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { id } = req.params;
  const { is_favorite } = req.body as { is_favorite?: boolean };
  const { error } = await supabaseAdmin
    .from("imported_recipes")
    .update({ is_favorite: !!is_favorite })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) { res.status(500).json({ error: error.message }); return; }
  res.json({ ok: true, is_favorite: !!is_favorite });
});

// Share an imported recipe to the community feed by copying it into community_recipes.
router.post("/imports/recipes/:id/share", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { id } = req.params;
  const [head, ings, steps] = await Promise.all([
    supabaseAdmin.from("imported_recipes").select("*").eq("id", id).eq("user_id", userId).single(),
    supabaseAdmin.from("imported_recipe_ingredients").select("name,display_qty,grams,position").eq("recipe_id", id).order("position"),
    supabaseAdmin.from("imported_recipe_steps").select("text,position").eq("recipe_id", id).order("position"),
  ]);
  if (head.error || !head.data) { res.status(404).json({ error: "Not found" }); return; }
  if (head.data.shared_community_recipe_id) {
    res.status(409).json({ error: "Already shared", community_recipe_id: head.data.shared_community_recipe_id });
    return;
  }

  const ingredientStrings = (ings.data ?? []).map((i: { name: string; display_qty: string | null; grams: number | string }) => {
    const qty = i.display_qty?.trim() || `${Number(i.grams).toFixed(0)}g`;
    return `${qty} ${i.name}`.trim();
  });
  const stepStrings = (steps.data ?? []).map((s: { text: string }) => s.text);
  const isUrl = head.data.source_value && /^https?:\/\//i.test(head.data.source_value);

  // Score the recipe being shared so the community copy carries mood columns too.
  const mood = computeMoodColumns(ingredientStrings, Number(head.data.servings) || undefined);

  const { data: created, error: insErr } = await supabaseAdmin
    .from("community_recipes")
    .insert({
      user_id: userId,
      title: head.data.name,
      description: null,
      ...(mood ?? {}),
      // Prefer the new multi-select categories; fall back to legacy courses for
      // recipes imported before the category system existed.
      course:
        (Array.isArray(head.data.categories) && head.data.categories[0]) ||
        (Array.isArray(head.data.courses) && head.data.courses[0]) ||
        "Main Course",
      categories: sanitizeCategories(head.data.categories),
      measure_basis: sanitizeMeasureBasis(head.data.measure_basis),
      diet: inferDiet(head.data.name, (ings.data ?? []).map((i: { name: string }) => i.name)),
      emoji: "✨",
      ingredients: ingredientStrings,
      steps: stepStrings,
      social_link: isUrl ? head.data.source_value : null,
      is_public: true,
      // community_recipes.cost is per-serving; imported_recipes.total_cost
      // is for the whole recipe — divide by servings when copying over.
      cost: head.data.total_cost == null
        ? null
        : Number(head.data.total_cost) / Math.max(1, Number(head.data.servings) || 1),
    })
    .select("id")
    .single();
  if (insErr || !created) { res.status(500).json({ error: insErr?.message ?? "Share failed" }); return; }

  // Best-effort: carry nutrition totals onto the community recipe so it can show
  // the personalized Health Score. Wrapped so sharing still succeeds even if the
  // community_nutrition_migration.sql hasn't been run yet (unknown columns).
  try {
    const { error: nutErr } = await supabaseAdmin
      .from("community_recipes")
      .update({
        total_calories: head.data.total_calories ?? null,
        total_protein: head.data.total_protein ?? null,
        total_carbs: head.data.total_carbs ?? null,
        total_fat: head.data.total_fat ?? null,
        total_fiber: head.data.total_fiber ?? null,
        total_sodium: head.data.total_sodium ?? null,
        total_grams: head.data.total_grams ?? null,
        gl: head.data.gl ?? null,
        servings: head.data.servings ?? null,
      })
      .eq("id", created.id);
    if (nutErr) console.warn("[share] nutrition carry skipped:", nutErr.message);
  } catch (e) {
    console.warn("[share] nutrition carry threw:", (e as Error).message);
  }

  await supabaseAdmin
    .from("imported_recipes")
    .update({ shared_community_recipe_id: created.id })
    .eq("id", id);

  res.json({ ok: true, community_recipe_id: created.id });
});

router.delete("/imports/recipes/:id", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { id } = req.params;
  const { error } = await supabaseAdmin
    .from("imported_recipes")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  res.json({ ok: true });
});

export default router;
