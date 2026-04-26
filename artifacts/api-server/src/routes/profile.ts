import { Router, type IRouter } from "express";
import { supabaseAdmin } from "../lib/supabase";
import {
  requireAuth,
  type AuthenticatedRequest,
} from "../middlewares/auth";

const router: IRouter = Router();

router.get(
  "/profile",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { data, error } = await supabaseAdmin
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

    const { data, error } = await supabaseAdmin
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
    const [kitchenRes, savedRes] = await Promise.all([
      supabaseAdmin
        .from("kitchen_items")
        .select("id", { count: "exact", head: true })
        .eq("user_id", req.userId!),
      supabaseAdmin
        .from("saved_recipes")
        .select("id", { count: "exact", head: true })
        .eq("user_id", req.userId!),
    ]);

    const today = new Date();
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - today.getDay());
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);

    const mealRes = await supabaseAdmin
      .from("meal_plans")
      .select("id", { count: "exact", head: true })
      .eq("user_id", req.userId!)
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
