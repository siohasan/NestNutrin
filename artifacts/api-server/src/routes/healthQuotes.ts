import { Router, type IRouter } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth } from "../middlewares/auth";
import { requireAdmin } from "../middlewares/requireAdmin";

const router: IRouter = Router();

router.get("/health-quotes/random", async (_req, res): Promise<void> => {
  const { data, error } = await supabaseAdmin
    .from("health_quotes")
    .select("id,quote,author,category")
    .eq("is_active", true);

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  if (!data || data.length === 0) {
    res.json(null);
    return;
  }
  const pick = data[Math.floor(Math.random() * data.length)];
  res.json(pick);
});

router.get("/admin/health-quotes", requireAuth, requireAdmin, async (_req, res): Promise<void> => {
  const { data, error } = await supabaseAdmin
    .from("health_quotes")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) { res.status(500).json({ error: error.message }); return; }
  res.json(data ?? []);
});

router.post("/admin/health-quotes", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const { quote, author, category } = req.body ?? {};
  if (!quote || typeof quote !== "string") {
    res.status(400).json({ error: "quote is required" });
    return;
  }
  const { data, error } = await supabaseAdmin
    .from("health_quotes")
    .insert({ quote, author: author || null, category: category || "wellness" })
    .select()
    .single();
  if (error) { res.status(500).json({ error: error.message }); return; }
  res.json(data);
});

router.patch("/admin/health-quotes/:id", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const { id } = req.params;
  const updates: Record<string, unknown> = {};
  for (const k of ["quote", "author", "category", "is_active"]) {
    if (k in req.body) updates[k] = req.body[k];
  }
  const { data, error } = await supabaseAdmin
    .from("health_quotes")
    .update(updates)
    .eq("id", id)
    .select()
    .single();
  if (error) { res.status(500).json({ error: error.message }); return; }
  res.json(data);
});

router.delete("/admin/health-quotes/:id", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const { id } = req.params;
  const { error } = await supabaseAdmin.from("health_quotes").delete().eq("id", id);
  if (error) { res.status(500).json({ error: error.message }); return; }
  res.json({ ok: true });
});

export default router;
