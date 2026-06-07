import { Router, type IRouter } from "express";
import { supabaseAdmin, supabaseForUser } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";

const router: IRouter = Router();

// Columns returned for the browse grid — small payload, no heavy text.
const LIST_COLS =
  "id,category,grp,name,type,region,meal_type,serving_g,kcal_serv,protein_serv,cost_per_serving,health_score,mood_score,mood_profile,gi,gl,diet_goal";

// PostgREST enforces a server-side max-rows cap (1000 on this project), so a
// single select silently truncates the 1,500-meal "All" view. fetchAllRows pages
// through with .range() until the result set is exhausted, returning every match.
const PAGE = 1000;
interface Rangeable {
  range: (from: number, to: number) => PromiseLike<{
    data: unknown[] | null;
    error: { message: string } | null;
  }>;
}
async function fetchAllRows<T>(
  build: () => Rangeable,
): Promise<{ data: T[] | null; error: { message: string } | null }> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) return { data: null, error };
    const rows = (data ?? []) as T[];
    all.push(...rows);
    if (rows.length < PAGE) break;
  }
  return { data: all, error: null };
}

// Strip every PostgREST filter-grammar character from user search input so the
// term can be safely interpolated into an .or() filter. Only letters, numbers
// and whitespace survive — enough for a name/region search, injection-proof.
function sanitizeSearch(q: string): string {
  return q.replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

// ── GET /catalog/categories — category list + counts ─────────────────────────
router.get(
  "/catalog/categories",
  requireAuth,
  async (_req: AuthenticatedRequest, res): Promise<void> => {
    // Authoritative SQL-side group-by view (10 rows — never hits the row cap).
    const { data, error } = await supabaseAdmin
      .from("nn_category_counts")
      .select("name,count");
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    const categories = (data ?? []) as Array<{ name: string; count: number }>;
    const total = categories.reduce((s, c) => s + (c.count ?? 0), 0);
    res.json({ total, categories });
  },
);

// ── GET /catalog/meals — browse / search / filter / sort ─────────────────────
router.get(
  "/catalog/meals",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { category, group, type, q, sort } = req.query as {
      category?: string;
      group?: string;
      type?: string;
      q?: string;
      sort?: string;
    };

    const term = q ? sanitizeSearch(q) : "";

    // Rebuilt per page so .range() pagination returns the complete result set
    // (PostgREST caps a single response at 1000 rows).
    const build = () => {
      let query = supabaseAdmin.from("nn_meals").select(LIST_COLS);
      if (category && category !== "All") query = query.eq("category", category);
      if (group && group !== "All") query = query.eq("grp", group);
      if (type === "V") query = query.eq("type", "Veg");
      else if (type === "N") query = query.eq("type", "Non-veg");
      if (term) query = query.or(`name.ilike.%${term}%,region.ilike.%${term}%`);

      switch (sort) {
        case "hs":
          query = query.order("health_score", { ascending: false, nullsFirst: false });
          break;
        case "ms":
          query = query.order("mood_score", { ascending: false, nullsFirst: false });
          break;
        case "clo":
          query = query.order("cost_per_serving", { ascending: true, nullsFirst: false });
          break;
        case "chi":
          query = query.order("cost_per_serving", { ascending: false, nullsFirst: false });
          break;
        default:
          // Featured: highest health first, then name.
          query = query
            .order("health_score", { ascending: false, nullsFirst: false })
            .order("name", { ascending: true });
      }
      // Stable tiebreaker so paging never drops/duplicates rows across ranges.
      return query.order("id", { ascending: true });
    };

    const { data, error } = await fetchAllRows<Record<string, unknown>>(build);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json(data ?? []);
  },
);

// ── GET /catalog/meals/:id — full recipe card + ingredients ──────────────────
router.get(
  "/catalog/meals/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: "invalid id" });
      return;
    }
    const { data: meal, error } = await supabaseAdmin
      .from("nn_meals")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    if (!meal) {
      res.status(404).json({ error: "meal not found" });
      return;
    }
    const { data: ingredients, error: ingErr } = await supabaseAdmin
      .from("nn_meal_ingredients")
      .select("name,grams,cost,position")
      .eq("meal_id", id)
      .order("position", { ascending: true });
    if (ingErr) {
      res.status(500).json({ error: ingErr.message });
      return;
    }
    res.json({ ...meal, ingredients: ingredients ?? [] });
  },
);

// ── GET /catalog/favourites — the user's favourite meal ids ──────────────────
router.get(
  "/catalog/favourites",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("nn_favourites")
      .select("meal_id")
      .order("created_at", { ascending: false });
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json((data ?? []).map((r: { meal_id: number }) => r.meal_id));
  },
);

// ── POST /catalog/favourites/:id — add a favourite ───────────────────────────
router.post(
  "/catalog/favourites/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const mealId = Number(req.params.id);
    if (!Number.isFinite(mealId)) {
      res.status(400).json({ error: "invalid id" });
      return;
    }
    const db = supabaseForUser(req.accessToken!);
    const { error } = await db
      .from("nn_favourites")
      .upsert({ user_id: req.userId!, meal_id: mealId }, { onConflict: "user_id,meal_id" });
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ success: true });
  },
);

// ── DELETE /catalog/favourites/:id — remove a favourite ──────────────────────
router.delete(
  "/catalog/favourites/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const mealId = Number(req.params.id);
    if (!Number.isFinite(mealId)) {
      res.status(400).json({ error: "invalid id" });
      return;
    }
    const db = supabaseForUser(req.accessToken!);
    const { error } = await db
      .from("nn_favourites")
      .delete()
      .eq("user_id", req.userId!)
      .eq("meal_id", mealId);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ success: true });
  },
);

export default router;
