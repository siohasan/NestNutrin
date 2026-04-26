import { Router, type IRouter } from "express";
import { supabaseAdmin, supabaseForUser } from "../lib/supabase";
import {
  requireAuth,
  type AuthenticatedRequest,
} from "../middlewares/auth";

const router: IRouter = Router();

router.get(
  "/profile",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("profiles")
      .select("*")
      .eq("id", req.userId!)
      .single();

    if (error) {
      if (error.code === "PGRST116") {
        const { data: user } = await supabaseAdmin.auth.admin.getUserById(
          req.userId!,
        );
        const profile = {
          id: req.userId!,
          name: user?.user?.user_metadata?.name || null,
          email: user?.user?.email || null,
          phone: null,
          household_size: 1,
          food_culture: "South Indian",
        };
        res.json(profile);
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(data);
  },
);

router.put(
  "/profile",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { name, email, phone, household_size, food_culture } = req.body;

    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("profiles")
      .upsert(
        {
          id: req.userId!,
          ...(name !== undefined && { name }),
          ...(email !== undefined && { email }),
          ...(phone !== undefined && { phone }),
          ...(household_size !== undefined && { household_size }),
          ...(food_culture !== undefined && { food_culture }),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" },
      )
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(data);
  },
);

router.get(
  "/home/stats",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const db = supabaseForUser(req.accessToken!);

    const [kitchenRes, savedRes] = await Promise.all([
      db
        .from("kitchen_items")
        .select("id", { count: "exact", head: true }),
      db
        .from("saved_recipes")
        .select("id", { count: "exact", head: true }),
    ]);

    const today = new Date();
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - today.getDay());
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);

    const mealRes = await db
      .from("meal_plans")
      .select("id", { count: "exact", head: true })
      .gte("plan_date", weekStart.toISOString().split("T")[0])
      .lte("plan_date", weekEnd.toISOString().split("T")[0]);

    res.json({
      kitchen_items_count: kitchenRes.count ?? 0,
      meals_planned_this_week: mealRes.count ?? 0,
      saved_recipes_count: savedRes.count ?? 0,
    });
  },
);

export default router;
