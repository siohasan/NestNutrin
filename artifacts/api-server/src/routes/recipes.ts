import { Router, type IRouter } from "express";
import { supabaseAdmin, supabaseForUser } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";

const router: IRouter = Router();

router.get(
  "/recipes",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { course, diet, search, cuisine } = req.query as {
      course?: string;
      diet?: string;
      search?: string;
      cuisine?: string;
    };

    let query = supabaseAdmin
      .from("recipes")
      .select("*")
      .eq("is_active", true)
      .order("name", { ascending: true })
      .limit(5000);

    if (course && course !== "All") {
      // Map broad UI categories to the variety of course values present in imports.
      const COURSE_MAP: Record<string, string[]> = {
        Breakfast: [
          "Breakfast",
          "Indian Breakfast",
          "South Indian Breakfast",
          "North Indian Breakfast",
          "World Breakfast",
          "Brunch",
        ],
        Lunch: ["Lunch", "Main Course", "One Pot Dish"],
        Dinner: ["Dinner", "Main Course", "One Pot Dish"],
        Snack: ["Snack", "Appetizer", "Side Dish", "Dessert"],
      };
      const courseValues = COURSE_MAP[course] ?? [course];
      query = query.in("course", courseValues);
    }
    if (cuisine) {
      query = query.eq("cuisine", cuisine);
    }
    if (search) {
      query = query.ilike("name", `%${search}%`);
    }

    const { data, error } = await query;

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    let results = data || [];

    if (diet && diet !== "All") {
      results = results.filter(
        (r) =>
          Array.isArray(r.diet_types) && r.diet_types.includes(diet),
      );
    }

    res.json(results);
  },
);

router.get(
  "/saved-recipes",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("saved_recipes")
      .select("recipe_id");

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json((data || []).map((r) => r.recipe_id));
  },
);

router.get(
  "/recipes/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    const { data, error } = await supabaseAdmin
      .from("recipes")
      .select("*")
      .eq("id", id)
      .eq("is_active", true)
      .single();

    if (error || !data) {
      res.status(404).json({ error: "Recipe not found" });
      return;
    }

    res.json(data);
  },
);

router.post(
  "/saved-recipes/:recipeId",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const recipeId = Array.isArray(req.params.recipeId)
      ? req.params.recipeId[0]
      : req.params.recipeId;

    const db = supabaseForUser(req.accessToken!);
    const { error } = await db.from("saved_recipes").upsert(
      { user_id: req.userId!, recipe_id: recipeId },
      { onConflict: "user_id,recipe_id" },
    );

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ success: true, message: "Recipe saved" });
  },
);

router.delete(
  "/saved-recipes/:recipeId",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const recipeId = Array.isArray(req.params.recipeId)
      ? req.params.recipeId[0]
      : req.params.recipeId;

    const db = supabaseForUser(req.accessToken!);
    const { error } = await db
      .from("saved_recipes")
      .delete()
      .eq("recipe_id", recipeId);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ success: true, message: "Recipe unsaved" });
  },
);

export default router;
