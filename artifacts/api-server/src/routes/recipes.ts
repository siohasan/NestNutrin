import { Router, type IRouter } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";

const router: IRouter = Router();

router.get(
  "/recipes",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { course, diet, search, culture } = req.query as {
      course?: string;
      diet?: string;
      search?: string;
      culture?: string;
    };

    let query = supabaseAdmin
      .from("recipes")
      .select("*")
      .eq("is_active", true)
      .order("name", { ascending: true });

    if (course && course !== "All") {
      query = query.eq("course", course);
    }
    if (diet && diet !== "All") {
      query = query.eq("diet", diet);
    }
    if (culture) {
      query = query.eq("culture", culture);
    }
    if (search) {
      query = query.ilike("name", `%${search}%`);
    }

    const { data, error } = await query;

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(data || []);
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
      .single();

    if (error) {
      res.status(404).json({ error: "Recipe not found" });
      return;
    }

    res.json(data);
  },
);

router.get(
  "/recipes/saved",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { data, error } = await supabaseAdmin
      .from("saved_recipes")
      .select("recipe_id")
      .eq("user_id", req.userId!);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json((data || []).map((r) => r.recipe_id));
  },
);

router.post(
  "/recipes/:id/save",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    const { error } = await supabaseAdmin.from("saved_recipes").upsert(
      { user_id: req.userId!, recipe_id: id },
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
  "/recipes/:id/save",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    const { error } = await supabaseAdmin
      .from("saved_recipes")
      .delete()
      .eq("user_id", req.userId!)
      .eq("recipe_id", id);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ success: true, message: "Recipe unsaved" });
  },
);

export default router;
