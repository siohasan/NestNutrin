import { Router, type IRouter } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";

const router: IRouter = Router();

async function requireAdmin(req: AuthenticatedRequest, res: any, next: any): Promise<void> {
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("role")
    .eq("id", req.userId!)
    .single();

  if (!profile || profile.role !== "admin") {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  next();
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
      supabaseAdmin.auth.admin.listUsers(),
    ]);

    res.json({
      product_count: productsRes.count ?? 0,
      recipe_count: recipesRes.count ?? 0,
      active_users: usersRes.data?.users?.length ?? 0,
    });
  },
);

router.post(
  "/admin/recipes",
  requireAuth,
  requireAdmin,
  async (req, res): Promise<void> => {
    const {
      name, culture, course, diet, emoji, prep_time_min, kcal, protein_g, fiber_g,
      gl, sodium_mg, ingredients, steps, youtube_link, youtube_channel,
    } = req.body;

    if (!name) {
      res.status(400).json({ error: "name is required" });
      return;
    }

    const { data, error } = await supabaseAdmin
      .from("recipes")
      .insert({
        name, culture, course, diet, emoji, prep_time_min, kcal, protein_g, fiber_g,
        gl, sodium_mg, ingredients, steps, youtube_link, youtube_channel, is_active: true,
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
  async (req, res): Promise<void> => {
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
  async (req, res): Promise<void> => {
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

export default router;
