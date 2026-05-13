import { Router, type IRouter, type Request, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { supabaseAdmin } from "../lib/supabase";
import {
  extractFromImage,
  extractFromText,
  extractFromUrl,
  extractFromYoutube,
  type ExtractedRecipe,
} from "../utils/recipeExtractor";
import { lookupNutrition, type NutritionPer100g } from "../utils/nutritionLookup";
import { getPriceBookMap, costForIngredient } from "../utils/priceLookup";

const router: IRouter = Router();

interface EnrichedIngredient {
  name: string;
  display_qty: string;
  grams: number;
  cal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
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
    total_cost: number | null;
    cost_per_100g: number | null;
    currency: string;
  };
}

async function enrich(extracted: ExtractedRecipe, userId: string): Promise<EnrichedRecipe> {
  const book = await getPriceBookMap(userId);
  const currency = book.values().next().value?.currency ?? "INR";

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
  let totalCost = 0;
  let anyCost = false;
  for (const ing of ingredients) {
    const f = ing.grams / 100;
    totalGrams += ing.grams;
    totalCal += ing.cal_per_100g * f;
    totalProt += ing.protein_per_100g * f;
    totalCarbs += ing.carbs_per_100g * f;
    totalFat += ing.fat_per_100g * f;
    if (ing.cost != null) {
      totalCost += ing.cost;
      anyCost = true;
    }
  }
  const calPer100g = totalGrams > 0 ? totalCal / (totalGrams / 100) : 0;
  const costPer100g = anyCost && totalGrams > 0 ? totalCost / (totalGrams / 100) : null;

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
      total_cost: anyCost ? round(totalCost) : null,
      cost_per_100g: costPer100g != null ? round(costPer100g) : null,
      currency,
    },
  };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function handleErr(err: unknown, res: Response): void {
  const msg = err instanceof Error ? err.message : "Import failed";
  res.status(400).json({ error: msg });
}

router.post("/imports/photo", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { image } = req.body as { image?: string };
  if (!image || !image.startsWith("data:image/")) {
    res.status(400).json({ error: "Provide an image as a base64 data URL" });
    return;
  }
  try {
    const extracted = await extractFromImage(image, "photo");
    res.json(await enrich(extracted, userId));
  } catch (e) {
    handleErr(e, res);
  }
});

router.post("/imports/dish", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const { image } = req.body as { image?: string };
  if (!image || !image.startsWith("data:image/")) {
    res.status(400).json({ error: "Provide an image as a base64 data URL" });
    return;
  }
  try {
    const extracted = await extractFromImage(image, "dish");
    res.json(await enrich(extracted, userId));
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
    res.json(await enrich(extracted, userId));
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
    res.json(await enrich(extracted, userId));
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
    res.json(await enrich(extracted, userId));
  } catch (e) {
    handleErr(e, res);
  }
});

router.post("/imports/save", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = (req as AuthenticatedRequest).userId!;
  const body = req.body as {
    source_type?: string;
    source_value?: string | null;
    recipe?: EnrichedRecipe;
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

  const { data: head, error: headErr } = await supabaseAdmin
    .from("imported_recipes")
    .insert({
      user_id: userId,
      source_type: body.source_type,
      source_value: body.source_value ?? null,
      name: r.name,
      servings: r.servings,
      time_minutes: r.time_minutes,
      total_calories: r.totals.total_calories,
      cal_per_100g: r.totals.cal_per_100g,
      total_grams: r.totals.total_grams,
      total_protein: r.totals.total_protein,
      total_carbs: r.totals.total_carbs,
      total_fat: r.totals.total_fat,
      total_cost: r.totals.total_cost,
      cost_per_100g: r.totals.cost_per_100g,
      currency: r.totals.currency,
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

  if (r.ingredients.length > 0) {
    const ingRows = r.ingredients.map((ing, idx) => ({
      recipe_id: head.id,
      position: idx,
      name: ing.name,
      display_qty: ing.display_qty,
      grams: ing.grams,
      cal_per_100g: ing.cal_per_100g,
      protein_per_100g: ing.protein_per_100g,
      carbs_per_100g: ing.carbs_per_100g,
      fat_per_100g: ing.fat_per_100g,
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

  if (r.steps.length > 0) {
    const stepRows = r.steps.map((s, idx) => ({ recipe_id: head.id, position: idx, text: s }));
    const { error: stepErr } = await supabaseAdmin.from("imported_recipe_steps").insert(stepRows);
    if (stepErr) {
      await rollback(stepErr.message);
      return;
    }
  }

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
  res.json(data ?? []);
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
  res.json({ ...head.data, ingredients: ings.data ?? [], steps: steps.data ?? [] });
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
