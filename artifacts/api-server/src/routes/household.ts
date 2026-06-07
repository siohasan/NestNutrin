import { Router, type IRouter } from "express";
import { supabaseForUser } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";

const router: IRouter = Router();

router.get(
  "/household-members",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("household_members")
      .select("*")
      .order("created_at", { ascending: true });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(data || []);
  },
);

router.post(
  "/household-members",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { name, age, gender, weight_kg, height_cm, health_goal, meal_goal, health_conditions } =
      req.body;

    if (!name) {
      res.status(400).json({ error: "name is required" });
      return;
    }

    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("household_members")
      .insert({
        user_id: req.userId!,
        name,
        age,
        gender,
        weight_kg,
        height_cm,
        health_goal,
        meal_goal,
        health_conditions,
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
  "/household-members/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { name, age, gender, weight_kg, height_cm, health_goal, meal_goal, health_conditions } =
      req.body;

    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("household_members")
      .update({
        name,
        age,
        gender,
        weight_kg,
        height_cm,
        health_goal,
        meal_goal,
        health_conditions,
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
  "/household-members/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    const db = supabaseForUser(req.accessToken!);
    const { error } = await db
      .from("household_members")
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
