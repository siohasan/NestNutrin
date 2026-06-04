import { Router, type IRouter } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { scoreRecipe } from "../lib/mood-score";

const router: IRouter = Router();

/** Ingredient inputs accepted by the mood-score engine. */
type MoodIngredient = string | { text: string; grams: number };

interface ResolvedRecipe {
  ingredients: MoodIngredient[];
  servings: number;
}

const DISCLAIMER =
  "Mood scores estimate a recipe's content of mood-supporting nutrients from its " +
  "ingredients. They are informational only and not medical or dietary advice.";

/**
 * GET /api/recipes/:id/mood
 *
 * Returns the recipe's mood score from the mood-scoring engine. Resolves :id
 * across the static catalog (recipes), the user's imports (imported_recipes) and
 * shared recipes (community_recipes), then scores the ingredients live so the
 * result is always present regardless of whether the persisted mood_* columns
 * have been backfilled for that row.
 */
router.get(
  "/recipes/:id/mood",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id) {
      res.status(400).json({ error: "Missing recipe id" });
      return;
    }

    let resolved: ResolvedRecipe | null = null;

    // 1. Static catalog recipe (TEXT[] ingredients).
    const catalog = await supabaseAdmin
      .from("recipes")
      .select("ingredients, servings")
      .eq("id", id)
      .eq("is_active", true)
      .maybeSingle();
    if (catalog.data) {
      resolved = {
        ingredients: (catalog.data.ingredients ?? []) as string[],
        servings: catalog.data.servings ?? 4,
      };
    }

    // 2. Imported recipe (owner only) — gram-resolved ingredient rows.
    if (!resolved) {
      const imported = await supabaseAdmin
        .from("imported_recipes")
        .select("id, user_id, servings")
        .eq("id", id)
        .maybeSingle();
      if (imported.data) {
        if (imported.data.user_id !== req.userId) {
          res.status(404).json({ error: "Recipe not found" });
          return;
        }
        const ings = await supabaseAdmin
          .from("imported_recipe_ingredients")
          .select("name, display_qty, grams")
          .eq("recipe_id", id)
          .order("position", { ascending: true });
        const ingredients: MoodIngredient[] = [];
        for (const row of ings.data ?? []) {
          const grams = Number(row.grams);
          if (row.name && grams > 0) {
            ingredients.push({ text: row.name, grams });
          } else if (row.name) {
            // No stored grams — let the engine parse "name display_qty".
            ingredients.push(`${row.name} ${row.display_qty ?? ""}`.trim());
          }
        }
        resolved = { ingredients, servings: imported.data.servings ?? 4 };
      }
    }

    // 3. Community recipe (public or own) — TEXT[] ingredients.
    if (!resolved) {
      const community = await supabaseAdmin
        .from("community_recipes")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (
        community.data &&
        (community.data.is_public || community.data.user_id === req.userId)
      ) {
        resolved = {
          ingredients: (community.data.ingredients ?? []) as string[],
          servings: community.data.servings ?? 4,
        };
      }
    }

    if (!resolved) {
      res.status(404).json({ error: "Recipe not found" });
      return;
    }

    try {
      const r = scoreRecipe({
        ingredients: resolved.ingredients,
        servings: resolved.servings,
      });
      const matchedRatio = r.ingredientCount
        ? r.matchedCount / r.ingredientCount
        : 0;
      res.json({
        score: r.per100g.score,
        percentile: r.per100g.percentile,
        subScores: {
          antidepressant: r.per100g.A,
          serotonin: r.per100g.S,
          dopamine: r.per100g.D,
        },
        matchedRatio: Math.round(matchedRatio * 100) / 100,
        trusted: matchedRatio >= 0.7,
        contributors: r.contributors,
        disclaimer: DISCLAIMER,
      });
    } catch (err) {
      console.error("[mood] compute failed:", err);
      res.status(500).json({ error: "Failed to compute mood score" });
    }
  },
);

export default router;
