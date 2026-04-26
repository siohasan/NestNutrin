import { Router, type IRouter } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";

const router: IRouter = Router();

router.get(
  "/kitchen-items",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { category } = req.query as { category?: string };

    let query = supabaseAdmin
      .from("kitchen_items")
      .select("*")
      .eq("user_id", req.userId!)
      .order("name", { ascending: true });

    if (category) {
      query = query.eq("category", category);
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

    const { data, error } = await supabaseAdmin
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

    const { data, error } = await supabaseAdmin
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
      .eq("user_id", req.userId!)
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

    const { error } = await supabaseAdmin
      .from("kitchen_items")
      .delete()
      .eq("id", id)
      .eq("user_id", req.userId!);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ success: true, message: "Deleted" });
  },
);

export default router;
