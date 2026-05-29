import { Router, type IRouter } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import {
  computeRecipeHappiness,
  ingredientsToHappinessInputs,
  type HappinessIngredientInput,
} from "../lib/nutritionCompute";
import type { MoodTarget } from "../lib/happiness-score/score";

const router: IRouter = Router();

const MOODS = new Set<MoodTarget>(["calming", "energizing", "balanced"]);

interface ResolvedRecipe {
  items: HappinessIngredientInput[];
  servings: number;
}

/**
 * GET /api/recipes/:id/happiness?mood=balanced
 *
 * Computes the HappinessScore (mood scoring) for a recipe. Resolves :id across
 * the static catalog (recipes), user imports (imported_recipes) and shared
 * recipes (community_recipes). Defaults to the "balanced" mood.
 */
router.get(
  "/recipes/:id/happiness",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id) {
      res.status(400).json({ error: "Missing recipe id" });
      return;
    }

    const moodParam = String(
      Array.isArray(req.query.mood) ? req.query.mood[0] : req.query.mood ?? "",
    ) as MoodTarget;
    const mood: MoodTarget = MOODS.has(moodParam) ? moodParam : "balanced";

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
        items: ingredientsToHappinessInputs(catalog.data.ingredients ?? []),
        servings: catalog.data.servings ?? 1,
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
        const items: HappinessIngredientInput[] = [];
        for (const row of ings.data ?? []) {
          const grams = Number(row.grams);
          if (row.name && grams > 0) {
            items.push({ name: row.name, grams });
          } else if (row.name) {
            // Fall back to parsing "name display_qty" when grams weren't stored.
            const parsed = ingredientsToHappinessInputs([
              `${row.name} ${row.display_qty ?? ""}`.trim(),
            ]);
            if (parsed.length) items.push(parsed[0]);
          }
        }
        resolved = { items, servings: imported.data.servings ?? 1 };
      }
    }

    // 3. Community recipe (public or own) — TEXT[] ingredients.
    if (!resolved) {
      // Select "*" so a missing optional `servings` column (added by a separate
      // migration) doesn't error the whole query — we just fall back to a default.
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
          items: ingredientsToHappinessInputs(community.data.ingredients ?? []),
          servings: community.data.servings ?? 2,
        };
      }
    }

    if (!resolved) {
      res.status(404).json({ error: "Recipe not found" });
      return;
    }

    try {
      const result = await computeRecipeHappiness(
        resolved.items,
        resolved.servings,
        mood,
      );
      res.json(result);
    } catch (err) {
      console.error("[happiness] compute failed:", err);
      res.status(500).json({ error: "Failed to compute happiness score" });
    }
  },
);

export default router;
