import { Router, type IRouter, type Request, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { supabaseAdmin } from "../lib/supabase";
import { sanitizeCategories, sanitizeMeasureBasis } from "../lib/communityCategories";
import { computeMoodColumns, EMPTY_MOOD_COLUMNS } from "../lib/moodColumns";

const router: IRouter = Router();

// Master switch for public (other-users') community browsing. Kept OFF until
// report/block moderation ships, so the app meets Apple Guideline 1.2 (UGC) and
// can declare "no user-generated content" in App Review. When false, the public
// recipe listing returns only the caller's own recipes. Flip to true once
// moderation exists, then re-enable the Community tab on native (AppLayout).
const PUBLIC_COMMUNITY_ENABLED = false;

// ─── helpers ──────────────────────────────────────────────────────────────────

/** PostgREST error code when the table doesn't exist in the schema cache */
const TABLE_NOT_FOUND = "PGRST205";

function isTableMissing(error: { code?: string } | null): boolean {
  return error?.code === TABLE_NOT_FOUND;
}

interface CommunityRecipe {
  id: string;
  user_id: string;
  author_name?: string;
  title: string;
  description?: string;
  course?: string;
  diet?: string;
  emoji?: string;
  ingredients: string[];
  steps: string[];
  social_link?: string;
  is_public: boolean;
  cost?: number | null;
  categories?: string[];
  measure_basis?: string;
  avg_rating: number;
  ratings_count: number;
  created_at: string;
  updated_at: string;
}

interface RecipeRating {
  id: string;
  recipe_id: string;
  user_id: string;
  author_name?: string;
  rating: number;
  comment?: string;
  created_at: string;
}

/**
 * GET /api/community/recipes
 * List public community recipes, or own recipes when ?mine=true
 */
router.get(
  "/community/recipes",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const { mine, search, course, diet, categories, minMood, sort, moodBasis } =
      req.query as Record<string, string>;
    // Which stored mood column to sort/filter on: per-serving or per-100g.
    const moodCol = moodBasis === "portion" ? "mood_score_serving" : "mood_score_100g";

    let query = supabaseAdmin
      .from("community_recipes")
      .select("*")
      .limit(100);

    if (mine === "true") {
      query = query.eq("user_id", userId);
    } else {
      query = query.eq("is_public", true);
      // Public community browsing is paused for this release until user-content
      // moderation (report / block) ships, per Apple Guideline 1.2. Until then
      // the "public" listing returns only the caller's OWN recipes, so no other
      // user's content is shown anywhere (Community tab, planner). Flip
      // PUBLIC_COMMUNITY_ENABLED to true once moderation is in place.
      if (!PUBLIC_COMMUNITY_ENABLED) {
        query = query.eq("user_id", userId);
      }
    }

    if (search) {
      // Match dish name OR meal type so e.g. "lunch" returns every recipe
      // categorized as Lunch. Strip chars that would break PostgREST or() syntax.
      const safe = search.replace(/[(),*]/g, " ").trim();
      query = query.or(`title.ilike.*${safe}*,course.ilike.*${safe}*`);
    }
    if (course && course !== "All") query = query.eq("course", course);
    if (diet && diet !== "All") query = query.eq("diet", diet);
    // Multi-select category filter: comma-separated list, matches if the recipe's
    // categories array OVERLAPS the requested set (a dish belongs to many).
    if (categories) {
      const wanted = sanitizeCategories(categories.split(","));
      if (wanted.length > 0) query = query.overlaps("categories", wanted);
    }

    // ── Mood-score filter / sort (reads stored mood_* columns, never recomputes) ──
    const minMoodNum = Number(minMood);
    const hasMinMood = minMood != null && minMood !== "" && Number.isFinite(minMoodNum) && minMoodNum > 0;
    const moodEngaged = sort === "mood" || hasMinMood;
    if (moodEngaged) {
      // Only surface trustworthy scores; recipes with a null score still appear
      // (they sort last). Untrustworthy scores (matched_ratio < 0.70) are hidden.
      query = query.or(`${moodCol}.is.null,mood_matched_ratio.gte.0.7`);
    }
    if (hasMinMood) {
      query = query.gte(moodCol, minMoodNum);
    }
    if (sort === "mood") {
      query = query
        .order(moodCol, { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false });
    } else {
      query = query.order("created_at", { ascending: false });
    }

    const { data, error } = await query;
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
 * POST /api/community/recipes
 * Create a new community recipe
 */
router.post(
  "/community/recipes",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;

    const {
      title, description, course, diet, emoji,
      ingredients, steps, social_link, is_public, author_name, cost,
      categories, measure_basis,
    } = req.body as Partial<CommunityRecipe>;

    if (!title?.trim()) {
      res.status(400).json({ error: "title is required" });
      return;
    }

    const mood = computeMoodColumns(ingredients ?? []);

    const { data, error } = await supabaseAdmin
      .from("community_recipes")
      .insert({
        user_id: userId,
        author_name: author_name ?? null,
        title: title.trim(),
        description: description ?? null,
        course: course ?? "Main Course",
        diet: diet ?? "Vegetarian",
        emoji: emoji ?? "🍲",
        ingredients: ingredients ?? [],
        steps: steps ?? [],
        social_link: social_link ?? null,
        is_public: is_public ?? true,
        cost: cost == null ? null : Number(cost),
        categories: sanitizeCategories(categories),
        measure_basis: sanitizeMeasureBasis(measure_basis),
        ...(mood ?? {}),
      })
      .select()
      .single();

    if (error) {
      if (isTableMissing(error)) {
        res.status(503).json({ error: "Community feature not yet set up. Please run the migration SQL." });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }
    res.status(201).json(data);
  },
);

/**
 * GET /api/community/recipes/:id
 * Get single recipe with its ratings
 */
router.get(
  "/community/recipes/:id",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const id = req.params.id as string;

    const [recipeRes, ratingsRes] = await Promise.all([
      supabaseAdmin.from("community_recipes").select("*").eq("id", id).single(),
      supabaseAdmin
        .from("recipe_ratings")
        .select("*")
        .eq("recipe_id", id)
        .order("created_at", { ascending: false }),
    ]);

    if (recipeRes.error) {
      if (isTableMissing(recipeRes.error)) {
        res.status(404).json({ error: "Recipe not found" });
        return;
      }
      res.status(500).json({ error: recipeRes.error.message });
      return;
    }
    if (!recipeRes.data) {
      res.status(404).json({ error: "Recipe not found" });
      return;
    }
    // Visibility guard: a private recipe is only readable by its owner. Without
    // this, anyone with the UUID could read another user's private recipe.
    const userId = (req as AuthenticatedRequest).userId!;
    const r = recipeRes.data as { is_public?: boolean; user_id?: string };
    if (!r.is_public && r.user_id !== userId) {
      res.status(404).json({ error: "Recipe not found" });
      return;
    }

    res.json({ ...recipeRes.data, ratings: ratingsRes.data ?? [] });
  },
);

/**
 * PUT /api/community/recipes/:id
 * Update own recipe
 */
router.put(
  "/community/recipes/:id",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const id = req.params.id as string;

    const {
      title, description, course, diet, emoji,
      ingredients, steps, social_link, is_public, cost,
      categories, measure_basis,
    } = req.body as Partial<CommunityRecipe>;

    // Only touch mood when ingredients are explicitly provided. If provided but
    // empty, null the columns so stale scores don't linger.
    const mood =
      ingredients !== undefined
        ? (computeMoodColumns(ingredients) ?? EMPTY_MOOD_COLUMNS)
        : null;

    const { data, error } = await supabaseAdmin
      .from("community_recipes")
      .update({
        title: title?.trim(),
        description,
        course,
        diet,
        emoji,
        ingredients,
        steps,
        social_link,
        is_public,
        ...(mood ?? {}),
        cost: cost === undefined ? undefined : (cost == null ? null : Number(cost)),
        // Only touch when explicitly provided so unrelated edits don't wipe them.
        ...(categories !== undefined ? { categories: sanitizeCategories(categories) } : {}),
        ...(measure_basis !== undefined ? { measure_basis: sanitizeMeasureBasis(measure_basis) } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("user_id", userId)
      .select()
      .single();

    if (error) {
      if (isTableMissing(error)) {
        res.status(404).json({ error: "Recipe not found" });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }
    if (!data) {
      res.status(404).json({ error: "Recipe not found or not yours" });
      return;
    }
    res.json(data);
  },
);

/**
 * DELETE /api/community/recipes/:id
 * Delete own recipe
 */
router.delete(
  "/community/recipes/:id",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const id = req.params.id as string;

    const { error } = await supabaseAdmin
      .from("community_recipes")
      .delete()
      .eq("id", id)
      .eq("user_id", userId);

    if (error) {
      if (isTableMissing(error)) {
        res.status(404).json({ error: "Recipe not found" });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ success: true });
  },
);

/**
 * POST /api/community/recipes/:id/ratings
 * Add or update own rating + comment
 */
router.post(
  "/community/recipes/:id/ratings",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const recipeId = req.params.id as string;

    const { rating, comment, author_name } = req.body as {
      rating: number;
      comment?: string;
      author_name?: string;
    };

    if (!rating || rating < 1 || rating > 5) {
      res.status(400).json({ error: "rating must be between 1 and 5" });
      return;
    }

    // Only allow rating a recipe you can actually see (public, or your own).
    // Prevents writing ratings against arbitrary/private recipe ids.
    const vis = await supabaseAdmin
      .from("community_recipes")
      .select("is_public,user_id")
      .eq("id", recipeId)
      .maybeSingle<{ is_public: boolean; user_id: string }>();
    if (!vis.data || (!vis.data.is_public && vis.data.user_id !== userId)) {
      res.status(404).json({ error: "Recipe not found" });
      return;
    }

    const { data, error } = await supabaseAdmin
      .from("recipe_ratings")
      .upsert(
        {
          recipe_id: recipeId,
          user_id: userId,
          author_name: author_name ?? null,
          rating,
          comment: comment ?? null,
        },
        { onConflict: "recipe_id,user_id" },
      )
      .select()
      .single();

    if (error) {
      if (isTableMissing(error)) {
        res.status(503).json({ error: "Community feature not yet set up." });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }
    res.json(data);
  },
);

/**
 * DELETE /api/community/recipes/:id/ratings
 * Remove own rating
 */
router.delete(
  "/community/recipes/:id/ratings",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const recipeId = req.params.id as string;

    const { error } = await supabaseAdmin
      .from("recipe_ratings")
      .delete()
      .eq("recipe_id", recipeId)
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

/**
 * GET /api/community/saved
 * Full community-recipe rows the current user has favourited (saved).
 */
router.get(
  "/community/saved",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;

    const { data: savedRows, error: savedErr } = await supabaseAdmin
      .from("saved_community_recipes")
      .select("community_recipe_id")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (savedErr) {
      if (isTableMissing(savedErr)) {
        res.json([]);
        return;
      }
      res.status(500).json({ error: savedErr.message });
      return;
    }

    const ids = (savedRows ?? []).map((r) => r.community_recipe_id).filter(Boolean);
    if (ids.length === 0) {
      res.json([]);
      return;
    }

    const { data, error } = await supabaseAdmin
      .from("community_recipes")
      .select("*")
      .in("id", ids)
      // Only surface recipes the caller may see: public ones, or their own.
      .or(`is_public.eq.true,user_id.eq.${userId}`);

    if (error) {
      if (isTableMissing(error)) {
        res.json([]);
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    // Preserve the saved-at ordering returned above.
    const order = new Map(ids.map((id, i) => [id, i]));
    const ordered = (data ?? []).slice().sort(
      (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
    );
    res.json(ordered);
  },
);

/**
 * POST /api/community/recipes/:id/save
 * Favourite (save) a community recipe for the current user.
 */
router.post(
  "/community/recipes/:id/save",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const recipeId = req.params.id as string;

    // Only allow favouriting a recipe the caller may see (public or their own).
    const { data: recipe, error: lookupErr } = await supabaseAdmin
      .from("community_recipes")
      .select("id, is_public, user_id")
      .eq("id", recipeId)
      .maybeSingle();

    if (lookupErr) {
      if (isTableMissing(lookupErr)) {
        res.status(503).json({ error: "Favourites feature not yet set up. Please run the migration SQL." });
        return;
      }
      res.status(500).json({ error: lookupErr.message });
      return;
    }
    if (!recipe || (!recipe.is_public && recipe.user_id !== userId)) {
      res.status(404).json({ error: "Recipe not found" });
      return;
    }

    const { error } = await supabaseAdmin.from("saved_community_recipes").upsert(
      { user_id: userId, community_recipe_id: recipeId },
      { onConflict: "user_id,community_recipe_id" },
    );

    if (error) {
      if (isTableMissing(error)) {
        res.status(503).json({ error: "Favourites feature not yet set up. Please run the migration SQL." });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ success: true });
  },
);

/**
 * DELETE /api/community/recipes/:id/save
 * Un-favourite (remove) a saved community recipe for the current user.
 */
router.delete(
  "/community/recipes/:id/save",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const recipeId = req.params.id as string;

    const { error } = await supabaseAdmin
      .from("saved_community_recipes")
      .delete()
      .eq("user_id", userId)
      .eq("community_recipe_id", recipeId);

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
