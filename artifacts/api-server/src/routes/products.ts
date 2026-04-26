import { Router, type IRouter, type Response, type NextFunction } from "express";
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
  "/products",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { category, search } = req.query as {
      category?: string;
      search?: string;
    };

    let query = supabaseAdmin
      .from("products")
      .select("*")
      .eq("is_active", true)
      .order("name", { ascending: true });

    if (category) {
      query = query.eq("category", category);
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

router.post(
  "/products",
  requireAuth,
  requireAdmin,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { name, category, unit, brand, cat_emoji } = req.body;

    if (!name || !category) {
      res.status(400).json({ error: "name and category are required" });
      return;
    }

    const { data, error } = await supabaseAdmin
      .from("products")
      .insert({ name, category, unit, brand, cat_emoji, is_active: true })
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
  "/products/:id",
  requireAuth,
  requireAdmin,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { name, category, unit, brand, cat_emoji, is_active } = req.body;

    const { data, error } = await supabaseAdmin
      .from("products")
      .update({
        ...(name !== undefined && { name }),
        ...(category !== undefined && { category }),
        ...(unit !== undefined && { unit }),
        ...(brand !== undefined && { brand }),
        ...(cat_emoji !== undefined && { cat_emoji }),
        ...(is_active !== undefined && { is_active }),
      })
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
  "/products/:id",
  requireAuth,
  requireAdmin,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    const { error } = await supabaseAdmin
      .from("products")
      .update({ is_active: false })
      .eq("id", id);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ success: true, message: "Deleted" });
  },
);

export default router;
