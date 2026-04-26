import { Router, type IRouter } from "express";
import { supabaseForUser } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";

const router: IRouter = Router();

router.get(
  "/kitchen-items",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { category, search } = req.query as { category?: string; search?: string };
    const db = supabaseForUser(req.accessToken!);

    let query = db
      .from("kitchen_items")
      .select("*")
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
  "/kitchen-items",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { name, category, brand, qty, qty_unit, unit, cat_emoji } = req.body;

    if (!name) {
      res.status(400).json({ error: "name is required" });
      return;
    }

    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("kitchen_items")
      .insert({
        user_id: req.userId!,
        name,
        category,
        brand,
        qty: qty ?? 1,
        qty_unit: qty_unit ?? unit ?? "pcs",
        unit: unit ?? qty_unit ?? "pcs",
        cat_emoji,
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
  "/kitchen-items/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { name, category, brand, qty, qty_unit, unit, cat_emoji } = req.body;

    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("kitchen_items")
      .update({
        ...(name !== undefined && { name }),
        ...(category !== undefined && { category }),
        ...(brand !== undefined && { brand }),
        ...(qty !== undefined && { qty }),
        ...(qty_unit !== undefined && { qty_unit }),
        ...(unit !== undefined && { unit }),
        ...(cat_emoji !== undefined && { cat_emoji }),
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
  "/kitchen-items/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    const db = supabaseForUser(req.accessToken!);
    const { error } = await db
      .from("kitchen_items")
      .delete()
      .eq("id", id);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ success: true, message: "Deleted" });
  },
);

export default router;
