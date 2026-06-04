import { Router, type IRouter, type Request, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { supabaseAdmin } from "../lib/supabase";

const router: IRouter = Router();

/** PostgREST error code when the table doesn't exist in the schema cache */
const TABLE_NOT_FOUND = "PGRST205";

function isTableMissing(error: { code?: string } | null): boolean {
  return error?.code === TABLE_NOT_FOUND;
}

export interface PlateDish {
  name: string;
  ingredients: string[];
  grams: number;
}

/** Coerce arbitrary client input into a clean, storable dish list. */
export function sanitizeDishes(input: unknown): PlateDish[] {
  if (!Array.isArray(input)) return [];
  const out: PlateDish[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const d = raw as Record<string, unknown>;
    const ingredients = Array.isArray(d.ingredients)
      ? d.ingredients.map((x) => String(x)).filter((s) => s.trim().length > 0)
      : [];
    const gramsNum = Number(d.grams);
    out.push({
      name: typeof d.name === "string" ? d.name.slice(0, 200) : "Dish",
      ingredients: ingredients.slice(0, 100),
      grams: Number.isFinite(gramsNum) ? Math.max(0, Math.round(gramsNum)) : 0,
    });
  }
  return out.slice(0, 50);
}

/**
 * GET /api/saved-plates
 * List the current user's saved meal-mode plates, newest first.
 */
router.get(
  "/saved-plates",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;

    const { data, error } = await supabaseAdmin
      .from("saved_plates")
      .select("id, name, dishes, created_at, updated_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(200);

    if (error) {
      if (isTableMissing(error)) {
        res.json([]);
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }
    res.json(data ?? []);
  },
);

/**
 * POST /api/saved-plates
 * Save a new named plate { name, dishes } for the current user.
 */
router.post(
  "/saved-plates",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;

    const { name, dishes } = req.body as { name?: string; dishes?: unknown };

    if (!name?.trim()) {
      res.status(400).json({ error: "name is required" });
      return;
    }
    const cleanDishes = sanitizeDishes(dishes);
    if (cleanDishes.length === 0) {
      res.status(400).json({ error: "at least one dish is required" });
      return;
    }

    const { data, error } = await supabaseAdmin
      .from("saved_plates")
      .insert({
        user_id: userId,
        name: name.trim().slice(0, 120),
        dishes: cleanDishes,
      })
      .select("id, name, dishes, created_at, updated_at")
      .single();

    if (error) {
      if (isTableMissing(error)) {
        res.status(503).json({
          error: "Saved plates feature not yet set up. Please run the migration SQL.",
        });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }
    res.status(201).json(data);
  },
);

/**
 * PUT /api/saved-plates/:id
 * Rename and/or overwrite the dishes of one of the current user's saved plates.
 * Either `name`, `dishes`, or both may be supplied.
 */
router.put(
  "/saved-plates/:id",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const id = req.params.id as string;

    const { name, dishes } = req.body as { name?: unknown; dishes?: unknown };
    const update: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        res.status(400).json({ error: "name cannot be empty" });
        return;
      }
      update.name = name.trim().slice(0, 120);
    }

    if (dishes !== undefined) {
      const cleanDishes = sanitizeDishes(dishes);
      if (cleanDishes.length === 0) {
        res.status(400).json({ error: "at least one dish is required" });
        return;
      }
      update.dishes = cleanDishes;
    }

    if (!("name" in update) && !("dishes" in update)) {
      res.status(400).json({ error: "nothing to update" });
      return;
    }

    const { data, error } = await supabaseAdmin
      .from("saved_plates")
      .update(update)
      .eq("id", id)
      .eq("user_id", userId)
      .select("id, name, dishes, created_at, updated_at")
      .maybeSingle();

    if (error) {
      if (isTableMissing(error)) {
        res.status(503).json({
          error: "Saved plates feature not yet set up. Please run the migration SQL.",
        });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }
    if (!data) {
      res.status(404).json({ error: "plate not found" });
      return;
    }
    res.json(data);
  },
);

/**
 * DELETE /api/saved-plates/:id
 * Remove one of the current user's saved plates.
 */
router.delete(
  "/saved-plates/:id",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const id = req.params.id as string;

    const { error } = await supabaseAdmin
      .from("saved_plates")
      .delete()
      .eq("id", id)
      .eq("user_id", userId);

    if (error) {
      if (isTableMissing(error)) {
        res.json({ success: true });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ success: true });
  },
);

export default router;
