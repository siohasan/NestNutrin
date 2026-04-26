import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";

const router: IRouter = Router();

async function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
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
      total_products: productsRes.count ?? 0,
      total_recipes: recipesRes.count ?? 0,
      active_users: usersRes.data?.users?.length ?? 0,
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

export default router;
