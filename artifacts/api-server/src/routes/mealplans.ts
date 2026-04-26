import { Router, type IRouter } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";

const router: IRouter = Router();

router.get(
  "/meal-plans",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { from, to } = req.query as {
      from?: string;
      to?: string;
    };

    let query = supabaseAdmin
      .from("meal_plans")
      .select("*")
      .eq("user_id", req.userId!)
      .order("plan_date", { ascending: true });

    if (from) {
      query = query.gte("plan_date", from);
    }
    if (to) {
      query = query.lte("plan_date", to);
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
  "/meal-plans/upsert",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const {
      plan_date,
      breakfast,
      lunch,
      snack,
      dinner,
      breakfast_addons,
      lunch_addons,
      snack_addons,
      dinner_addons,
      culture,
      diet,
    } = req.body;

    if (!plan_date) {
      res.status(400).json({ error: "plan_date is required" });
      return;
    }

    const { data, error } = await supabaseAdmin
      .from("meal_plans")
      .upsert(
        {
          user_id: req.userId!,
          plan_date,
          ...(breakfast !== undefined && { breakfast }),
          ...(lunch !== undefined && { lunch }),
          ...(snack !== undefined && { snack }),
          ...(dinner !== undefined && { dinner }),
          ...(breakfast_addons !== undefined && { breakfast_addons }),
          ...(lunch_addons !== undefined && { lunch_addons }),
          ...(snack_addons !== undefined && { snack_addons }),
          ...(dinner_addons !== undefined && { dinner_addons }),
          ...(culture !== undefined && { culture }),
          ...(diet !== undefined && { diet }),
        },
        { onConflict: "user_id,plan_date" },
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

router.post(
  "/meal-plans/bulk-upsert",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { plans } = req.body as {
      plans: {
        plan_date: string;
        breakfast?: string;
        lunch?: string;
        snack?: string;
        dinner?: string;
        breakfast_addons?: unknown;
        lunch_addons?: unknown;
        snack_addons?: unknown;
        dinner_addons?: unknown;
        culture?: string;
        diet?: string;
      }[];
    };

    if (!Array.isArray(plans) || plans.length === 0) {
      res.status(400).json({ error: "plans array is required" });
      return;
    }

    const rows = plans.map((p) => ({
      user_id: req.userId!,
      plan_date: p.plan_date,
      breakfast: p.breakfast,
      lunch: p.lunch,
      snack: p.snack,
      dinner: p.dinner,
      breakfast_addons: p.breakfast_addons,
      lunch_addons: p.lunch_addons,
      snack_addons: p.snack_addons,
      dinner_addons: p.dinner_addons,
      culture: p.culture,
      diet: p.diet,
    }));

    const { data, error } = await supabaseAdmin
      .from("meal_plans")
      .upsert(rows, { onConflict: "user_id,plan_date" })
      .select();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(data || []);
  },
);

export default router;
