// ─── Inventory-First (Reverse) Meal Planner ─────────────────────────────────
// Given the user's current Kitchen Inventory and their favorite/saved recipes,
// generate a 7-day meal plan that prioritizes recipes whose ingredients
// overlap with what is already on hand — with extra weight on bulk perishable
// items (fish, meat, seafood, vegetables) so a market haul of 2 kg kingfish
// + 1 kg prawns gets used before it spoils.
//
// Also exposes POST /meal-plans/deduct which subtracts the parsed quantities
// of a single cooked meal from the inventory.

import { Router, type IRouter, type Request, type Response } from "express";
import { supabaseAdmin, supabaseForUser } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import {
  buildKitchenHeroes,
  recipeSatisfiesHeroes,
} from "../utils/heroIngredients";
import { isDessertCourse } from "../lib/communityCategories";

const router: IRouter = Router();

// ─── Helpers ─────────────────────────────────────────────────────────────────

const PERISHABLE_CATEGORIES = new Set([
  "Seafood", "Fish", "Meat & Poultry", "Meat", "Poultry",
  "Vegetables", "Fresh Vegetables", "Leafy Greens", "Dairy", "Fruits",
]);

// Strip parens, units, common adjectives so two free-text ingredient names can
// be compared loosely. e.g. "Large Prawns (1 kg)" → "prawns".
const FILLER_WORDS = new Set([
  "fresh", "frozen", "large", "small", "medium", "ripe", "raw", "cooked",
  "chopped", "diced", "minced", "sliced", "grated", "boiled", "peeled",
  "ground", "powder", "powdered", "whole", "halved", "kg", "g", "gm", "gms",
  "kgs", "ml", "l", "litre", "liter", "cup", "cups", "tbsp", "tsp", "pcs",
  "pc", "piece", "pieces", "of", "the", "a", "an", "and", "or", "for",
]);

function normName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z\s]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !FILLER_WORDS.has(w))
    .join(" ")
    .trim();
}

// Hero (protein/centerpiece) detection now lives in utils/heroIngredients.ts
// so it can be shared with /meal-plans/generate.

// Token-based overlap: returns true if any non-trivial word in `a` appears in
// `b` or vice versa. "kingfish" matches both "kingfish curry" and "fish".
function looseMatch(a: string, b: string): boolean {
  const aw = normName(a).split(/\s+/).filter((w) => w.length >= 3);
  const bw = normName(b).split(/\s+/).filter((w) => w.length >= 3);
  if (aw.length === 0 || bw.length === 0) return false;
  for (const wa of aw) {
    for (const wb of bw) {
      if (wa === wb) return true;
      if (wa.length >= 5 && wb.includes(wa)) return true;
      if (wb.length >= 5 && wa.includes(wb)) return true;
    }
  }
  return false;
}

// Parse the lead quantity from a free-text ingredient line like
//   "500 g fish" / "2 kg kingfish" / "1.5 cups rice" / "3 large onions"
// Returns grams if a mass unit was found, mL if volume, or pieces otherwise.
function parseQty(raw: string): { qty: number; unit: "g" | "ml" | "pc" } {
  const s = raw.toLowerCase();
  const m = s.match(/(\d+(?:\.\d+)?)\s*(kg|kgs|g|gm|gms|ml|l|litre|liter|cup|cups|tbsp|tsp|pcs|pc|piece|pieces)?/);
  if (!m) return { qty: 100, unit: "g" };
  const n = parseFloat(m[1]);
  const u = (m[2] ?? "").trim();
  if (u === "kg" || u === "kgs") return { qty: n * 1000, unit: "g" };
  if (u === "g" || u === "gm" || u === "gms") return { qty: n, unit: "g" };
  if (u === "l" || u === "litre" || u === "liter") return { qty: n * 1000, unit: "ml" };
  if (u === "ml") return { qty: n, unit: "ml" };
  if (u === "cup" || u === "cups") return { qty: n * 240, unit: "ml" };
  if (u === "tbsp") return { qty: n * 15, unit: "ml" };
  if (u === "tsp") return { qty: n * 5, unit: "ml" };
  if (u === "pcs" || u === "pc" || u === "piece" || u === "pieces") return { qty: n, unit: "pc" };
  return { qty: n, unit: "pc" };
}

// Convert a kitchen_item's qty_unit string to a base unit + grams/ml factor.
function kitchenUnitFactor(unit: string | null | undefined): { base: "g" | "ml" | "pc"; perUnit: number } {
  const u = (unit ?? "").toLowerCase().trim();
  if (u === "kg") return { base: "g", perUnit: 1000 };
  if (u === "g" || u === "gm" || u === "gms") return { base: "g", perUnit: 1 };
  if (u === "l" || u === "litre" || u === "liter") return { base: "ml", perUnit: 1000 };
  if (u === "ml") return { base: "ml", perUnit: 1 };
  return { base: "pc", perUnit: 1 };
}

// ─── Recipe pool ─────────────────────────────────────────────────────────────

interface RecipePoolItem {
  name: string;
  course: "Breakfast" | "Lunch" | "Snack" | "Dinner" | "Any";
  ingredients: string[]; // free-text lines
  source: "saved" | "community" | "imported" | "global";
}

const COURSE_ALIASES: Record<string, RecipePoolItem["course"]> = {
  breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack",
  "main course": "Lunch", "one pot dish": "Lunch",
  appetizer: "Snack", "side dish": "Snack", dessert: "Snack",
};

function normCourse(raw: string | null | undefined): RecipePoolItem["course"] {
  if (!raw) return "Any";
  const k = raw.toLowerCase().trim();
  return COURSE_ALIASES[k] ?? "Any";
}

async function buildFavoritePool(userId: string, accessToken: string): Promise<RecipePoolItem[]> {
  const db = supabaseForUser(accessToken);
  const pool: RecipePoolItem[] = [];

  // 1) Saved global recipes
  const { data: saved } = await db.from("saved_recipes").select("recipe_id");
  const savedIds = (saved ?? []).map((r) => r.recipe_id).filter(Boolean);
  if (savedIds.length > 0) {
    const { data: recipes } = await supabaseAdmin
      .from("recipes")
      .select("name, course, ingredients")
      .in("id", savedIds);
    for (const r of recipes ?? []) {
      if (isDessertCourse(r.course as string)) continue; // never plan desserts as a main
      pool.push({
        name: String(r.name),
        course: normCourse(r.course as string),
        ingredients: Array.isArray(r.ingredients) ? r.ingredients.map(String) : [],
        source: "saved",
      });
    }
  }

  // 2) Community recipes (mine)
  const { data: community } = await supabaseAdmin
    .from("community_recipes")
    .select("title, course, ingredients")
    .eq("user_id", userId);
  for (const r of community ?? []) {
    if (isDessertCourse(r.course as string)) continue; // never plan desserts as a main
    pool.push({
      name: String(r.title),
      course: normCourse(r.course as string),
      ingredients: Array.isArray(r.ingredients) ? r.ingredients.map(String) : [],
      source: "community",
    });
  }

  // 3) Imported recipes flagged as favorite
  const { data: imported } = await supabaseAdmin
    .from("imported_recipes")
    .select("id, name, course, is_favorite")
    .eq("user_id", userId)
    .eq("is_favorite", true);
  const impIds = (imported ?? []).map((r) => r.id);
  let impIngs = new Map<string, string[]>();
  if (impIds.length > 0) {
    const { data: ings } = await supabaseAdmin
      .from("imported_recipe_ingredients")
      .select("recipe_id, name, display_qty")
      .in("recipe_id", impIds);
    for (const row of ings ?? []) {
      const arr = impIngs.get(row.recipe_id) ?? [];
      arr.push(`${row.display_qty ?? ""} ${row.name ?? ""}`.trim());
      impIngs.set(row.recipe_id, arr);
    }
  }
  for (const r of imported ?? []) {
    if (isDessertCourse(r.course as string)) continue; // never plan desserts as a main
    pool.push({
      name: String(r.name),
      course: normCourse(r.course as string),
      ingredients: impIngs.get(r.id) ?? [],
      source: "imported",
    });
  }

  // 4) Global recipes (the whole app library, with ingredient arrays).
  //    Including these lets the kitchen-based planner pick any recipe whose
  //    ingredients are actually on hand — not just those the user has saved.
  const { data: globalRecipes } = await supabaseAdmin
    .from("recipes")
    .select("name, course, ingredients");
  const seen = new Set(pool.map((p) => p.name.toLowerCase()));
  for (const r of globalRecipes ?? []) {
    const nm = String(r.name);
    if (seen.has(nm.toLowerCase())) continue; // user's own copy wins
    if (isDessertCourse(r.course as string)) continue; // never plan desserts as a main
    pool.push({
      name: nm,
      course: normCourse(r.course as string),
      ingredients: Array.isArray(r.ingredients) ? r.ingredients.map(String) : [],
      source: "global",
    });
  }

  return pool;
}

// ─── Scoring ────────────────────────────────────────────────────────────────

interface InventoryItem {
  id: string;
  name: string;
  category: string | null;
  qty: number | null;
  qty_unit: string | null;
}

interface ScoredRecipe {
  recipe: RecipePoolItem;
  score: number;
  matched: { ingredient: string; inventoryName: string; isBulk: boolean }[];
}

function scoreRecipe(recipe: RecipePoolItem, inventory: InventoryItem[], bulkIds: Set<string>): ScoredRecipe {
  const matched: ScoredRecipe["matched"] = [];
  for (const ing of recipe.ingredients) {
    if (!ing) continue;
    for (const inv of inventory) {
      if (looseMatch(ing, inv.name)) {
        matched.push({
          ingredient: ing,
          inventoryName: inv.name,
          isBulk: bulkIds.has(inv.id),
        });
        break; // one inventory match per ingredient
      }
    }
  }
  // Plain overlap = 1pt, bulk-perishable overlap = 5pt
  const score = matched.reduce((s, m) => s + (m.isBulk ? 5 : 1), 0);
  return { recipe, score, matched };
}

// ─── POST /meal-plans/inventory-generate ─────────────────────────────────────
// Body: { start_date: "YYYY-MM-DD", days?: 7 }
// Returns: { plan: [{plan_date, breakfast, lunch, snack, dinner}], picks: [...], bulkItems: [...] }
router.post(
  "/meal-plans/inventory-generate",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const accessToken = authReq.accessToken!;
    // The planner also sends `meal_split` here, but inventory planning selects
    // recipes by inventory-match score + course (not by per-slot calorie target),
    // so the split is intentionally ignored for selection — it only governs the
    // frontend's display portioning. Destructured fields are limited accordingly.
    const { start_date, days } = (req.body ?? {}) as { start_date?: string; days?: number };

    const startDate = start_date ? new Date(start_date) : new Date();
    if (Number.isNaN(startDate.getTime())) {
      res.status(400).json({ error: "Invalid start_date" });
      return;
    }
    const numDays = Math.min(Math.max(days ?? 7, 1), 14);

    // 1) Load inventory
    const { data: invRaw, error: invErr } = await supabaseForUser(accessToken)
      .from("kitchen_items")
      .select("id, name, category, qty, qty_unit");
    if (invErr) {
      res.status(500).json({ error: invErr.message });
      return;
    }
    const inventory: InventoryItem[] = (invRaw ?? []) as InventoryItem[];
    if (inventory.length === 0) {
      res.status(400).json({ error: "Kitchen is empty — add inventory first." });
      return;
    }

    // 2) Identify "bulk perishable" items — fish/meat/seafood/veg with qty ≥
    //    threshold. These are the ones the user wants to use up first.
    const bulkIds = new Set<string>();
    const bulkItems: InventoryItem[] = [];
    for (const it of inventory) {
      const cat = (it.category ?? "").trim();
      const isPerishable = PERISHABLE_CATEGORIES.has(cat);
      if (!isPerishable) continue;
      const { base, perUnit } = kitchenUnitFactor(it.qty_unit);
      const qty = Number(it.qty) || 0;
      // Branch by base unit, not by perUnit (which was 1 for both `g` and
      // `pc`, causing a 5 g perishable to be flagged as "4+ pieces" bulk).
      //   - mass (g): >= 500 g  → bulk
      //   - volume (ml): >= 500 ml → bulk
      //   - pieces: >= 4 pcs → bulk
      const normalized = qty * perUnit; // g, ml, or pieces (perUnit=1 for pc)
      const isBulk =
        (base === "g" && normalized >= 500) ||
        (base === "ml" && normalized >= 500) ||
        (base === "pc" && qty >= 4);
      if (isBulk) {
        bulkIds.add(it.id);
        bulkItems.push(it);
      }
    }

    // 3) Load recipe pool (saved + community + imported + global library).
    const pool = await buildFavoritePool(userId, accessToken);
    if (pool.length === 0) {
      res.status(400).json({
        error: "No recipes available in the app yet.",
      });
      return;
    }

    // 4) Build the set of hero ingredients currently in the kitchen so we
    //    can reject recipes whose centerpiece protein the user doesn't have.
    const kitchenHeroes = buildKitchenHeroes(inventory);

    // 5) Score every recipe against current inventory, then drop any recipe
    //    that calls for a hero protein the user doesn't have on hand.
    const scored = pool
      .map((r) => scoreRecipe(r, inventory, bulkIds))
      .filter((s) => s.score > 0)
      .filter((s) => recipeSatisfiesHeroes(s.recipe.name, s.recipe.ingredients, kitchenHeroes))
      .sort((a, b) => b.score - a.score);

    if (scored.length === 0) {
      res.status(400).json({
        error:
          "No recipes match what's in your kitchen. Add more core ingredients (rice, dal, vegetables, proteins) and try again.",
      });
      return;
    }

    // 5) Greedy assignment.
    //    Priority pass: lunch + dinner of each day get the highest-scoring
    //    BULK-matching recipe first, so the perishables get burned through.
    //    Then fill remaining slots from the full ranked list (any course).
    type Slot = "breakfast" | "lunch" | "snack" | "dinner";
    interface Day {
      plan_date: string;
      breakfast: string | null;
      lunch: string | null;
      snack: string | null;
      dinner: string | null;
    }
    const plan: Day[] = [];
    for (let i = 0; i < numDays; i++) {
      const d = new Date(startDate);
      d.setDate(d.getDate() + i);
      plan.push({
        plan_date: d.toISOString().slice(0, 10),
        breakfast: null, lunch: null, snack: null, dinner: null,
      });
    }

    const picks: { date: string; slot: Slot; recipe: string; source: string; matched: string[]; bulk: boolean }[] = [];
    const recentUse = new Map<string, number>(); // recipe-name → last day idx used
    const MIN_GAP = 2;

    function eligible(rec: ScoredRecipe, dayIdx: number, slot: Slot): boolean {
      const last = recentUse.get(rec.recipe.name);
      if (last !== undefined && dayIdx - last < MIN_GAP) return false;
      const c = rec.recipe.course;
      if (c === "Any") return true;
      if (slot === "lunch" || slot === "dinner") return c === "Lunch" || c === "Dinner";
      if (slot === "breakfast") return c === "Breakfast";
      if (slot === "snack") return c === "Snack";
      return true;
    }

    function assign(dayIdx: number, slot: Slot, rec: ScoredRecipe): void {
      const day = plan[dayIdx];
      day[slot] = rec.recipe.name;
      recentUse.set(rec.recipe.name, dayIdx);
      picks.push({
        date: day.plan_date,
        slot,
        recipe: rec.recipe.name,
        source: rec.recipe.source,
        matched: rec.matched.map((m) => m.inventoryName),
        bulk: rec.matched.some((m) => m.isBulk),
      });
    }

    // Pass 1 — push bulk-matching recipes into lunch/dinner slots day-by-day
    const bulkPool = scored.filter((s) => s.matched.some((m) => m.isBulk));
    let bp = 0;
    for (let di = 0; di < numDays && bp < bulkPool.length; di++) {
      for (const slot of ["lunch", "dinner"] as Slot[]) {
        while (bp < bulkPool.length) {
          const cand = bulkPool[bp++];
          if (eligible(cand, di, slot)) {
            assign(di, slot, cand);
            break;
          }
        }
      }
    }

    // Pass 2 — fill remaining slots from the full ranked list, cycling
    const remaining = scored.slice();
    let rp = 0;
    function nextEligible(dayIdx: number, slot: Slot): ScoredRecipe | null {
      if (remaining.length === 0) return null;
      const start = rp;
      do {
        const cand = remaining[rp];
        rp = (rp + 1) % remaining.length;
        if (eligible(cand, dayIdx, slot)) return cand;
      } while (rp !== start);
      // No eligible candidate — leave the slot empty rather than break
      // course/gap constraints by jamming an ineligible recipe in.
      return null;
    }

    for (let di = 0; di < numDays; di++) {
      const day = plan[di];
      for (const slot of ["breakfast", "lunch", "snack", "dinner"] as Slot[]) {
        if (day[slot]) continue;
        const cand = nextEligible(di, slot);
        if (cand) assign(di, slot, cand);
      }
    }

    res.json({
      plan,
      picks,
      bulkItems: bulkItems.map((b) => ({ id: b.id, name: b.name, qty: b.qty, qty_unit: b.qty_unit })),
      poolSize: pool.length,
      matchedCount: scored.length,
    });
  },
);

// ─── POST /meal-plans/deduct ────────────────────────────────────────────────
// Body: { recipe_name, source: 'saved'|'community'|'imported', servings? }
// Walks the recipe's ingredients, parses each line's quantity, and decrements
// matching kitchen_items by that amount (clamped at 0).
router.post(
  "/meal-plans/deduct",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.userId!;
    const accessToken = authReq.accessToken!;
    const { recipe_name, source, servings } = (req.body ?? {}) as {
      recipe_name?: string;
      source?: "saved" | "community" | "imported" | "auto";
      servings?: number;
    };
    if (!recipe_name) {
      res.status(400).json({ error: "recipe_name required" });
      return;
    }
    const scale = Math.max(1, Number(servings) || 1) / 4; // recipes assumed sized for 4

    // 1) Resolve the recipe ingredients from whichever source matches by name.
    let ings: { line: string }[] = [];
    const lc = recipe_name.toLowerCase().trim();

    // imported (favorite or not — name match is enough)
    const { data: imp } = await supabaseAdmin
      .from("imported_recipes")
      .select("id")
      .eq("user_id", userId)
      .ilike("name", recipe_name)
      .limit(1);
    if (imp && imp.length > 0) {
      const { data: rows } = await supabaseAdmin
        .from("imported_recipe_ingredients")
        .select("name, display_qty, grams")
        .eq("recipe_id", imp[0].id);
      for (const r of rows ?? []) {
        const qStr = r.grams ? `${r.grams} g` : (r.display_qty ?? "");
        ings.push({ line: `${qStr} ${r.name}`.trim() });
      }
    }

    // community (mine)
    if (ings.length === 0) {
      const { data: com } = await supabaseAdmin
        .from("community_recipes")
        .select("ingredients")
        .eq("user_id", userId)
        .ilike("title", recipe_name)
        .limit(1);
      if (com && com.length > 0 && Array.isArray(com[0].ingredients)) {
        for (const line of com[0].ingredients) ings.push({ line: String(line) });
      }
    }

    // global saved
    if (ings.length === 0) {
      const { data: rec } = await supabaseAdmin
        .from("recipes")
        .select("ingredients")
        .ilike("name", recipe_name)
        .limit(1);
      if (rec && rec.length > 0 && Array.isArray(rec[0].ingredients)) {
        for (const line of rec[0].ingredients) ings.push({ line: String(line) });
      }
    }

    if (ings.length === 0) {
      res.status(404).json({ error: `No ingredient list found for "${recipe_name}".` });
      return;
    }

    // 2) Load inventory, match each ingredient, decrement.
    const db = supabaseForUser(accessToken);
    const { data: invRaw, error: invErr } = await db
      .from("kitchen_items")
      .select("id, name, qty, qty_unit");
    if (invErr) {
      res.status(500).json({ error: invErr.message });
      return;
    }
    const inv = (invRaw ?? []) as InventoryItem[];

    const deducted: { name: string; before: number; after: number; unit: string }[] = [];

    for (const { line } of ings) {
      const target = inv.find((i) => looseMatch(line, i.name));
      if (!target) continue;
      const parsed = parseQty(line);
      const { base, perUnit } = kitchenUnitFactor(target.qty_unit);
      // Convert parsed qty to the inventory's stored unit.
      // Without ingredient-specific density/weight metadata we deliberately
      // only convert within the same base dimension (mass↔mass, vol↔vol).
      //   - parsed.unit "pc" deducts only when inventory is also pieces.
      //   - mass/volume parsed lines deduct only when inventory matches the
      //     same dimension (g→g/kg, ml→ml/L). Cross-dimension skips with no
      //     change to avoid garbage like "200 g chicken → -200 pieces".
      let deductInStoredUnit: number | null = null;
      if (parsed.unit === base) {
        deductInStoredUnit = (parsed.qty * scale) / perUnit;
      } else if (parsed.unit === "pc" && base === "pc") {
        deductInStoredUnit = parsed.qty * scale;
      }
      // else: incompatible units — skip this ingredient
      if (deductInStoredUnit === null) continue;

      const before = Number(target.qty) || 0;
      const after = Math.max(0, before - deductInStoredUnit);
      if (Math.abs(before - after) < 0.001) continue;

      const { error: updErr } = await db
        .from("kitchen_items")
        .update({ qty: after })
        .eq("id", target.id);
      if (updErr) continue;

      // Reflect locally so the same ingredient appearing twice in a recipe
      // (e.g. "1 onion sliced … 1 onion diced") deducts cumulatively.
      target.qty = after;
      deducted.push({
        name: target.name,
        before,
        after,
        unit: target.qty_unit ?? "",
      });
    }

    res.json({ deducted });
  },
);

export default router;
