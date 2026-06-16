import { Router, type IRouter } from "express";
import { supabaseAdmin, supabaseForUser } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { parseIngredient } from "../lib/nutritionCompute";

// Legacy hand-curated ingredient map. Used ONLY as a last-resort fallback
// when a meal name has no matching row in the `recipes` table.
const LEGACY_MEAL_INGREDIENTS: Record<string, { name: string; qty: number; unit: string }[]> = {
  "Idli & Sambar": [
    { name: "Idli Batter", qty: 0.5, unit: "kg" },
    { name: "Toor Dal", qty: 0.1, unit: "kg" },
    { name: "Tomato", qty: 0.2, unit: "kg" },
    { name: "Onion", qty: 0.1, unit: "kg" },
    { name: "Green Chilli", qty: 0.02, unit: "kg" },
  ],
  "Dosa & Chutney": [
    { name: "Dosa Batter", qty: 0.3, unit: "kg" },
    { name: "Coconut", qty: 0.25, unit: "pc" },
    { name: "Oil", qty: 0.02, unit: "L" },
  ],
  "Rice & Sambar & Rasam": [
    { name: "Rice", qty: 0.25, unit: "kg" },
    { name: "Toor Dal", qty: 0.15, unit: "kg" },
    { name: "Tomato", qty: 0.2, unit: "kg" },
    { name: "Tamarind", qty: 0.02, unit: "kg" },
  ],
  "Chapathi & Dal": [
    { name: "Atta", qty: 0.2, unit: "kg" },
    { name: "Moong Dal", qty: 0.1, unit: "kg" },
    { name: "Onion", qty: 0.1, unit: "kg" },
    { name: "Tomato", qty: 0.1, unit: "kg" },
  ],
  "Chicken Biryani & Raita": [
    { name: "Rice", qty: 0.3, unit: "kg" },
    { name: "Chicken", qty: 0.25, unit: "kg" },
    { name: "Curd", qty: 0.1, unit: "kg" },
    { name: "Onion", qty: 0.15, unit: "kg" },
    { name: "Tomato", qty: 0.1, unit: "kg" },
  ],
};

const INGREDIENT_CATEGORIES: Record<string, string> = {
  "rice": "Grains & Rice",
  "atta": "Grains & Rice",
  "wheat flour": "Grains & Rice",
  "maida": "Grains & Rice",
  "rava": "Grains & Rice",
  "sooji": "Grains & Rice",
  "semolina": "Grains & Rice",
  "poha": "Grains & Rice",
  "rice flour": "Grains & Rice",
  "idli batter": "Grains & Rice",
  "dosa batter": "Grains & Rice",
  "oats": "Grains & Rice",
  "vermicelli": "Grains & Rice",
  "toor dal": "Dals & Pulses",
  "moong dal": "Dals & Pulses",
  "urad dal": "Dals & Pulses",
  "chana dal": "Dals & Pulses",
  "masoor dal": "Dals & Pulses",
  "rajma": "Dals & Pulses",
  "chickpea": "Dals & Pulses",
  "chickpeas": "Dals & Pulses",
  "chana": "Dals & Pulses",
  "kabuli chana": "Dals & Pulses",
  "green peas": "Dals & Pulses",
  "matar": "Dals & Pulses",
  "chicken": "Eggs, Meat & Fish",
  "fish": "Eggs, Meat & Fish",
  "egg": "Eggs, Meat & Fish",
  "eggs": "Eggs, Meat & Fish",
  "mutton": "Eggs, Meat & Fish",
  "prawn": "Eggs, Meat & Fish",
  "prawns": "Eggs, Meat & Fish",
  "paneer": "Dairy & Paneer",
  "curd": "Dairy & Paneer",
  "yogurt": "Dairy & Paneer",
  "milk": "Dairy & Paneer",
  "butter": "Dairy & Paneer",
  "cream": "Dairy & Paneer",
  "cheese": "Dairy & Paneer",
  "coconut milk": "Dairy & Paneer",
  "onion": "Fresh Vegetables",
  "tomato": "Fresh Vegetables",
  "potato": "Fresh Vegetables",
  "carrot": "Fresh Vegetables",
  "cabbage": "Fresh Vegetables",
  "cauliflower": "Fresh Vegetables",
  "capsicum": "Fresh Vegetables",
  "bell pepper": "Fresh Vegetables",
  "spinach": "Fresh Vegetables",
  "palak": "Fresh Vegetables",
  "methi leaves": "Fresh Vegetables",
  "methi": "Fresh Vegetables",
  "coriander leaves": "Fresh Vegetables",
  "coriander": "Fresh Vegetables",
  "mint leaves": "Fresh Vegetables",
  "curry leaves": "Fresh Vegetables",
  "green chilli": "Fresh Vegetables",
  "chilli": "Fresh Vegetables",
  "ginger": "Fresh Vegetables",
  "garlic": "Fresh Vegetables",
  "lemon": "Fresh Vegetables",
  "lime": "Fresh Vegetables",
  "coconut": "Fresh Vegetables",
  "cucumber": "Fresh Vegetables",
  "beans": "Fresh Vegetables",
  "drumstick": "Fresh Vegetables",
  "brinjal": "Fresh Vegetables",
  "eggplant": "Fresh Vegetables",
  "okra": "Fresh Vegetables",
  "ladies finger": "Fresh Vegetables",
  "bhindi": "Fresh Vegetables",
  "banana": "Fruits",
  "apple": "Fruits",
  "orange": "Fruits",
  "mango": "Fruits",
  "oil": "Oils & Ghee",
  "mustard oil": "Oils & Ghee",
  "coconut oil": "Oils & Ghee",
  "ghee": "Oils & Ghee",
  "tamarind": "Condiments",
  "jaggery": "Condiments",
  "vinegar": "Condiments",
  "salt": "Spices & Masalas",
  "sugar": "Condiments",
  "mustard seeds": "Spices & Masalas",
  "cumin seeds": "Spices & Masalas",
  "cumin": "Spices & Masalas",
  "jeera": "Spices & Masalas",
  "coriander seeds": "Spices & Masalas",
  "fenugreek seeds": "Spices & Masalas",
  "turmeric": "Spices & Masalas",
  "turmeric powder": "Spices & Masalas",
  "haldi": "Spices & Masalas",
  "red chilli powder": "Spices & Masalas",
  "chilli powder": "Spices & Masalas",
  "garam masala": "Spices & Masalas",
  "sambar powder": "Spices & Masalas",
  "rasam powder": "Spices & Masalas",
  "pepper": "Spices & Masalas",
  "cardamom": "Spices & Masalas",
  "clove": "Spices & Masalas",
  "cinnamon": "Spices & Masalas",
  "bay leaf": "Spices & Masalas",
  "peanuts": "Dry Fruits & Nuts",
  "cashew": "Dry Fruits & Nuts",
  "almond": "Dry Fruits & Nuts",
};

// Names whose grocery-display unit is "pc" (counted produce / eggs).
const PIECE_DISPLAY_GRAMS: { match: RegExp; grams: number; label: string }[] = [
  { match: /^(eggs?)$/i, grams: 50, label: "Eggs" },
  { match: /^(banana)s?$/i, grams: 120, label: "Banana" },
  { match: /^(apple|orange)s?$/i, grams: 180, label: "Apple" },
  { match: /^(lemon|lime)s?$/i, grams: 60, label: "Lemon" },
  { match: /^(coconut)s?$/i, grams: 400, label: "Coconut" },
];

// Names whose grocery-display unit is "L" (liquids).
const LIQUID_RE = /^(oil|coconut oil|mustard oil|milk|coconut milk|water|cream|honey|ghee)$/i;

/**
 * Reduce a single word to a singular-ish form so plural and singular spellings
 * collapse to one key ("carrots"↔"carrot", "onions"↔"onion", "potatoes"↔
 * "potato", "chillies"↔"chilli"). Deliberately conservative: short words and
 * tricky endings ("ss/us/is/ves") are left untouched to avoid mangling words
 * like "grass", "hummus", or "leaves".
 */
function singularizeWord(w: string): string {
  if (w.length <= 3) return w;
  if (/(?:ss|us|is|ves)$/.test(w)) return w; // grass, hummus, basis, leaves
  if (/ies$/.test(w)) return w.slice(0, -3) + "i"; // chillies->chilli, curries->curri
  if (/oes$/.test(w)) return w.slice(0, -2); // potatoes->potato, tomatoes->tomato
  if (/(?:ses|shes|ches|xes|zes)$/.test(w)) return w.slice(0, -2); // boxes->box, dishes->dish
  if (/s$/.test(w)) return w.slice(0, -1); // onions->onion, seeds->seed, peas->pea
  return w;
}

/** Strip noise words and normalize an ingredient name into a grouping key. */
function canonicalName(rawName: string): string {
  let n = rawName
    .toLowerCase()
    .replace(/[\t\r\n]+/g, " ")
    .replace(/[,;].*$/, "") // drop ", chopped" / ", to taste" tails
    .replace(/[^a-z0-9 \-]/g, " ")
    .replace(/\b(fresh|chopped|diced|sliced|grated|minced|crushed|peeled|whole|small|medium|large|finely|roughly|broken|to taste|optional|as needed|as required|for the .*)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Collapse plural/singular spellings so kitchen ("Carrots") and grocery
  // ("Carrot") names match on the same canonical key.
  n = n.split(" ").filter(Boolean).map(singularizeWord).join(" ");
  // strip trailing "powder" plural-s noise
  n = n.replace(/\s+powders?$/, " powder");
  return n;
}

/** Pretty display name from a canonical key. */
function displayName(canon: string): string {
  return canon
    .split(" ")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/** Lookup the category for a canonical ingredient name (best-effort). */
function categoryFor(canon: string): string {
  if (INGREDIENT_CATEGORIES[canon]) return INGREDIENT_CATEGORIES[canon];
  // Heuristic substring matches.
  for (const [k, v] of Object.entries(INGREDIENT_CATEGORIES)) {
    if (canon.includes(k)) return v;
  }
  return "Other";
}

/** Convert a kitchen-stock qty + unit to grams (water-equivalent for liquids). */
function kitchenToGrams(qty: number, unit: string | null | undefined): number {
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  const u = String(unit ?? "").trim().toLowerCase();
  switch (u) {
    case "kg": case "kgs": return qty * 1000;
    case "g": case "gm": case "gms": case "gram": case "grams": return qty;
    case "l": case "litre": case "liter": case "litres": case "liters": return qty * 1000;
    case "ml": return qty;
    case "pc": case "pcs": case "piece": case "pieces": case "count": return qty * 60;
    default: return qty * 100; // unknown unit → assume ~100g per "1"
  }
}

interface AggregatedIngredient {
  canon: string;
  display: string;
  grams: number; // total grams across the week (after household scaling)
  hadLiquidOrigin: boolean;
}

// Cooking water in any form is never a grocery purchase.
const WATER_RE =
  /^(hot |cold |warm |boiling |lukewarm |luke warm |ice |iced |chilled |room temperature |normal |drinking |filtered |plain |tap )?water$/;

// Prepared dishes / cooked staples that recipes sometimes list as an
// "ingredient". They are made FROM groceries (rice, flour, dal) and are never
// bought as-is, so they must not leak into the shopping list. Matched on the
// exact canonical name so raw varieties like "idli rice" / "dosa batter rice"
// are unaffected.
const PREPARED_DISH_NAMES = new Set([
  "idli", "idly", "idlis", "idlies", "dosa", "dosai", "dosas",
  "chapathi", "chapati", "chappathi", "chappati", "chapathis", "chapatis",
  "roti", "rotis", "phulka", "phulkas", "naan", "naans", "paratha",
  "parathas", "parotta", "parottas", "poori", "pooris", "puri", "puris",
  "appam", "appams", "uttapam", "uttapams", "uthappam", "uthappams",
  "idiyappam", "idiyappams", "puttu", "vada", "vadas", "vadai", "vadais",
  "bhatura", "bhaturas", "kulcha", "kulchas",
]);

/** True when a canonical ingredient name should never appear on the buy list. */
function isNonPurchasable(canon: string): boolean {
  if (WATER_RE.test(canon)) return true;
  if (PREPARED_DISH_NAMES.has(canon)) return true;
  return false;
}

/** Add a parsed ingredient (already gram-resolved) into the aggregation map. */
function addToAggregate(
  agg: Map<string, AggregatedIngredient>,
  parsedName: string,
  grams: number,
  originUnit: string | null,
): void {
  if (!Number.isFinite(grams) || grams <= 0) return;
  const canon = canonicalName(parsedName);
  if (!canon || canon.length < 2) return;
  // Skip section-header / "to taste" residue.
  if (/^for the/.test(canon) || canon === "salt to taste") return;
  // Skip cooking water and prepared dishes — never grocery purchases.
  if (isNonPurchasable(canon)) return;
  const liquid = originUnit ? /^(ml|l|litre|liter|litres|liters)$/i.test(originUnit) : false;
  const existing = agg.get(canon);
  if (existing) {
    existing.grams += grams;
    if (liquid) existing.hadLiquidOrigin = true;
  } else {
    agg.set(canon, {
      canon,
      display: displayName(canon),
      grams,
      hadLiquidOrigin: liquid,
    });
  }
}

/** Decide a friendly display unit + qty for an aggregated ingredient. */
function toDisplay(agg: AggregatedIngredient): { qty: number; unit: string; name: string } {
  // Pieces (eggs, lemons, coconut, banana, …)
  for (const p of PIECE_DISPLAY_GRAMS) {
    if (p.match.test(agg.canon)) {
      const pieces = Math.max(1, Math.ceil(agg.grams / p.grams));
      return { qty: pieces, unit: "pc", name: p.label };
    }
  }
  // Liquids → L
  if (agg.hadLiquidOrigin || LIQUID_RE.test(agg.canon)) {
    const l = Math.round((agg.grams / 1000) * 100) / 100;
    return { qty: l > 0 ? l : 0.05, unit: "L", name: agg.display };
  }
  // Spices in tiny quantities → grams
  if (agg.grams < 100) {
    return { qty: Math.max(5, Math.round(agg.grams)), unit: "g", name: agg.display };
  }
  // Default → kg, rounded up to next 0.05 to give buffer
  const kg = Math.ceil((agg.grams / 1000) * 20) / 20;
  return { qty: kg, unit: "kg", name: agg.display };
}

// ─── Purchase-quantity rounding ──────────────────────────────────────────────
// E-commerce platforms (Instamart / Noon / Talabat) sell in realistic pack
// sizes — you can't buy 0.13 kg of onions. Each category has a minimum order
// quantity that doubles as the pack step: the purchase qty is rounded UP to the
// next multiple of the step, with the minimum as a floor. The minimum is given
// in the category's primary unit (kg for solids, L for liquids) and applied in
// the row's actual display unit — a category like "Dairy & Paneer" covers both
// liquid milk (L) and solid paneer (kg), so the same 0.5 floor applies to each
// in its own unit (it is scaled to grams for tiny "g"-unit rows).
const CATEGORY_MIN_PURCHASE: Record<string, number> = {
  "Fresh Vegetables": 0.25,
  "Fruits": 0.5,
  "Dairy & Paneer": 0.5,
  "Grains & Rice": 1,
  "Dals & Pulses": 0.5,
  "Oils & Ghee": 1,
  "Spices & Masalas": 0.05,
  "Eggs, Meat & Fish": 0.25,
  "Dry Fruits & Nuts": 0.1,
  "Condiments": 0.1,
};

/** Round to 2 decimals — strips FP noise like 0.30000000000000004. */
function tidyQty(qty: number): number {
  return Math.round(qty * 100) / 100;
}

/** Convert grams to a raw quantity in the given display unit (no rounding). */
function gramsToUnitQty(grams: number, unit: string, canon: string): number {
  if (!Number.isFinite(grams) || grams <= 0) return 0;
  switch (unit) {
    case "pc": {
      const p = PIECE_DISPLAY_GRAMS.find((x) => x.match.test(canon));
      return Math.max(1, Math.ceil(grams / (p ? p.grams : 60)));
    }
    case "g":
      return grams;
    case "L":
    case "kg":
    default:
      return grams / 1000;
  }
}

/**
 * Final purchase quantity for one item. Applies the category minimum-order rule
 * and rounds UP to the nearest pack step, so quantities are realistic for
 * checkout (0.25 / 0.5 / 1 kg …) instead of fractions like 0.13 kg. Pieces round
 * up to whole units. Returns 0 when nothing needs buying so the item drops out
 * of the cart.
 */
function purchaseQty(rawQty: number, unit: string, category: string): number {
  if (!Number.isFinite(rawQty) || rawQty <= 0) return 0;
  if (unit === "pc") return Math.max(1, Math.ceil(rawQty));
  const rule = CATEGORY_MIN_PURCHASE[category];
  if (rule === undefined) return tidyQty(Math.ceil(rawQty * 20) / 20); // 0.05 grid fallback
  // The minimum is defined in kg/L; scale to grams for tiny "g"-unit rows.
  const min = unit === "g" ? rule * 1000 : rule;
  if (rawQty <= min) return tidyQty(min);
  return tidyQty(Math.ceil(rawQty / min) * min);
}

const router: IRouter = Router();

router.get(
  "/provision-lists",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("provision_lists")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(data || []);
  },
);

router.post(
  "/provision-lists",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { week_start, manual, items: manualItems } = req.body;

    if (!week_start) {
      res.status(400).json({ error: "week_start is required" });
      return;
    }

    // Manual-create mode: used by Smart Shopping when the user adds an item to
    // their cart but no provision list exists yet (e.g. brand-new users with no
    // generated weekly plan). Insert a plain list with the provided items and
    // skip the meal-plan aggregation entirely.
    if (manual) {
      const db = supabaseForUser(req.accessToken!);
      const { data, error } = await db
        .from("provision_lists")
        .insert({
          user_id: req.userId!,
          week_start,
          items: Array.isArray(manualItems) ? manualItems : [],
          status: "active",
        })
        .select()
        .single();

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }

      res.status(201).json(data);
      return;
    }

    const weekEnd = new Date(week_start);
    weekEnd.setDate(weekEnd.getDate() + 6);

    const db = supabaseForUser(req.accessToken!);
    const { data: mealPlans, error: mealError } = await db
      .from("meal_plans")
      .select("*")
      .gte("plan_date", week_start)
      .lte("plan_date", weekEnd.toISOString().split("T")[0]);

    if (mealError) {
      res.status(500).json({ error: mealError.message });
      return;
    }

    // Household size (default 2) for portion scaling.
    let householdSize = 2;
    {
      const { data: profile } = await db
        .from("profiles")
        .select("household_size")
        .eq("user_id", req.userId!)
        .maybeSingle();
      if (profile && Number.isFinite(profile.household_size) && profile.household_size > 0) {
        householdSize = profile.household_size as number;
      }
    }

    // 1) Collect every distinct meal name from slots + addons.
    const mealNames = new Set<string>();
    const collectAddonNames = (raw: unknown): string[] => {
      if (!raw) return [];
      if (Array.isArray(raw)) {
        return raw
          .map((v) => (typeof v === "string" ? v : (v && typeof v === "object" && "name" in v ? String((v as { name: unknown }).name ?? "") : "")))
          .filter(Boolean);
      }
      if (typeof raw === "object") {
        return Object.keys(raw as Record<string, unknown>);
      }
      return [];
    };

    type PlanRow = {
      breakfast?: string | null;
      lunch?: string | null;
      snack?: string | null;
      dinner?: string | null;
      breakfast_addons?: unknown;
      lunch_addons?: unknown;
      snack_addons?: unknown;
      dinner_addons?: unknown;
    };

    type Slot = { meal: string; addons: string[] };
    const slotsByPlan: Slot[][] = [];
    for (const plan of (mealPlans as PlanRow[] | null) ?? []) {
      const slots: Slot[] = [];
      const pairs: { name?: string | null; addons: unknown }[] = [
        { name: plan.breakfast, addons: plan.breakfast_addons },
        { name: plan.lunch, addons: plan.lunch_addons },
        { name: plan.snack, addons: plan.snack_addons },
        { name: plan.dinner, addons: plan.dinner_addons },
      ];
      for (const p of pairs) {
        const addons = collectAddonNames(p.addons);
        for (const a of addons) mealNames.add(a);
        if (p.name) {
          mealNames.add(p.name);
          slots.push({ meal: p.name, addons });
        } else if (addons.length > 0) {
          slots.push({ meal: "", addons });
        }
      }
      slotsByPlan.push(slots);
    }

    // 1b) Per-member meals: each household member can have their own goal-
    // tailored plan (e.g. an Infant's ragi porridge that no one else eats).
    // Pull them in so the grocery list covers everyone, and remember which
    // member needs each meal so we can annotate ingredients with "needed_by".
    const familyMealSet = new Set<string>();
    for (const slots of slotsByPlan) {
      for (const s of slots) if (s.meal) familyMealSet.add(s.meal);
    }
    type MemberRow = {
      member_name?: string | null;
      meal_goal?: string | null;
      breakfast?: string | null;
      lunch?: string | null;
      snack?: string | null;
      dinner?: string | null;
    };
    const { data: memberRows } = await db
      .from("member_meal_plans")
      .select("member_name,meal_goal,breakfast,lunch,snack,dinner")
      .gte("plan_date", week_start)
      .lte("plan_date", weekEnd.toISOString().split("T")[0]);
    const memberSlots: { meal: string; member: string; goal: string }[] = [];
    for (const row of (memberRows as MemberRow[] | null) ?? []) {
      const member = (row.member_name ?? "").trim();
      const goal = (row.meal_goal ?? "General").trim();
      for (const meal of [row.breakfast, row.lunch, row.snack, row.dinner]) {
        const name = (meal ?? "").trim();
        if (!name) continue;
        mealNames.add(name);
        if (member) memberSlots.push({ meal: name, member, goal });
      }
    }

    // 2) Batch-load matching recipes from the canonical recipes table.
    const recipeByName = new Map<
      string,
      { ingredients: string[]; servings: number }
    >();
    if (mealNames.size > 0) {
      const { data: recipes } = await supabaseAdmin
        .from("recipes")
        .select("name, ingredients, servings")
        .in("name", Array.from(mealNames));
      for (const r of (recipes as { name: string; ingredients: unknown; servings: number | null }[] | null) ?? []) {
        if (!r?.name) continue;
        const ings = Array.isArray(r.ingredients) ? (r.ingredients as unknown[]).filter((x): x is string => typeof x === "string") : [];
        const servings = r.servings && r.servings > 0 ? r.servings : 2;
        recipeByName.set(r.name, { ingredients: ings, servings });
      }
    }

    // 3) For each meal slot, resolve ingredients and aggregate.
    const aggregate = new Map<string, AggregatedIngredient>();

    const addRecipeIngredients = (
      mealName: string,
      eaters: number = householdSize,
    ): void => {
      const recipe = recipeByName.get(mealName);
      if (recipe && recipe.ingredients.length > 0) {
        const scale = eaters / recipe.servings;
        for (const raw of recipe.ingredients) {
          const parsed = parseIngredient(raw);
          if (!parsed) continue;
          // Skip pure pinch defaults (parser fallback for unparseable lines).
          if (parsed.unit === "pinch" && parsed.qty === 1 && !/\bpinch\b/i.test(raw)) continue;
          addToAggregate(aggregate, parsed.name, parsed.grams * scale, parsed.unit);
        }
        return;
      }
      // Fallback to legacy curated list for known meals.
      const legacy = LEGACY_MEAL_INGREDIENTS[mealName];
      if (legacy) {
        const scale = eaters / 2;
        for (const ing of legacy) {
          let grams = 0;
          if (ing.unit === "kg") grams = ing.qty * 1000;
          else if (ing.unit === "L") grams = ing.qty * 1000;
          else if (ing.unit === "pc") grams = ing.qty * 60;
          else grams = ing.qty;
          addToAggregate(aggregate, ing.name, grams * scale, ing.unit);
        }
      }
      // If neither recipe nor legacy entry → unknown meal; skip silently
      // rather than polluting the list with generic Oil/Onion/Tomato.
    };

    for (const slots of slotsByPlan) {
      for (const slot of slots) {
        addRecipeIngredients(slot.meal);
        for (const addon of slot.addons) addRecipeIngredients(addon);
      }
    }

    // 3b) Per-member pass. Attribute each member's meal ingredients to that
    // member (for the "needed_by" annotation). Adults already eat (variants of)
    // the family meals, which are scaled by householdSize above — adding their
    // dishes again would double-count. Only Infant/Toddler members eat
    // genuinely separate food (e.g. ragi porridge), so just those get added as
    // a quantity delta, scaled by how many baby servings there are.
    const ingredientMembers = new Map<string, Set<string>>();
    const attributeMembers = (mealName: string, member: string): void => {
      const addCanon = (name: string): void => {
        const canon = canonicalName(name);
        if (!canon) return;
        const set = ingredientMembers.get(canon) ?? new Set<string>();
        set.add(member);
        ingredientMembers.set(canon, set);
      };
      const recipe = recipeByName.get(mealName);
      if (recipe && recipe.ingredients.length > 0) {
        for (const raw of recipe.ingredients) {
          const parsed = parseIngredient(raw);
          if (!parsed) continue;
          if (parsed.unit === "pinch" && parsed.qty === 1 && !/\bpinch\b/i.test(raw))
            continue;
          addCanon(parsed.name);
        }
        return;
      }
      const legacy = LEGACY_MEAL_INGREDIENTS[mealName];
      if (legacy) for (const ing of legacy) addCanon(ing.name);
    };

    const isBabyGoal = (g: string): boolean =>
      g === "Infant" || g === "Toddler";
    const babyMealCounts = new Map<string, number>();
    for (const ms of memberSlots) {
      attributeMembers(ms.meal, ms.member);
      if (isBabyGoal(ms.goal) && !familyMealSet.has(ms.meal)) {
        babyMealCounts.set(ms.meal, (babyMealCounts.get(ms.meal) ?? 0) + 1);
      }
    }
    for (const [meal, eaters] of babyMealCounts) {
      addRecipeIngredients(meal, eaters);
    }

    // 4) Subtract on-hand stock from kitchen_items.
    const { data: kitchenItems } = await db
      .from("kitchen_items")
      .select("name, qty, qty_unit, unit");

    const stockGramsByCanon = new Map<string, number>();
    const aggCanons = new Set(Array.from(aggregate.values()).map((a) => a.canon));
    const unmatchedKitchen: { name: string; grams: number }[] = [];
    for (const item of (kitchenItems as { name?: string; qty?: number; qty_unit?: string; unit?: string }[] | null) ?? []) {
      if (!item?.name) continue;
      const canon = canonicalName(item.name);
      if (!canon) continue;
      const grams = kitchenToGrams(item.qty ?? 0, item.qty_unit ?? item.unit);
      if (grams <= 0) continue;
      if (aggCanons.has(canon)) {
        // Exact (canonical) name match — fast path, no AI needed.
        stockGramsByCanon.set(canon, (stockGramsByCanon.get(canon) ?? 0) + grams);
      } else {
        unmatchedKitchen.push({ name: item.name, grams });
      }
    }

    // For kitchen items that didn't match by name (brand names, regional /
    // generic synonyms like "Atta" ↔ "Wheat Flour", "Sooji" ↔ "Semolina"),
    // ask Gemini to map them onto the grocery ingredients they satisfy so their
    // stock still counts as "already in kitchen". Non-fatal: on any failure we
    // simply keep the exact-match result above.
    if (unmatchedKitchen.length > 0 && aggregate.size > 0) {
      try {
        const { matchKitchenToGrocery } = await import("../utils/kitchenMatcher");
        const aggList = Array.from(aggregate.values());
        const displayToCanon = new Map(aggList.map((a) => [a.display, a.canon]));
        const matches = await matchKitchenToGrocery(
          aggList.map((a) => a.display),
          unmatchedKitchen.map((k) => k.name),
        );
        for (const k of unmatchedKitchen) {
          const groceryName = matches.get(k.name.trim().toLowerCase());
          if (!groceryName) continue;
          const canon = displayToCanon.get(groceryName);
          if (!canon) continue;
          stockGramsByCanon.set(canon, (stockGramsByCanon.get(canon) ?? 0) + k.grams);
        }
      } catch {
        // AI matching unavailable — exact name matching still applies.
      }
    }

    // 5) Build the final items array.
    const items = Array.from(aggregate.values())
      .sort((a, b) => a.display.localeCompare(b.display))
      .map((agg) => {
        const category = categoryFor(agg.canon);
        const haveGrams = stockGramsByCanon.get(agg.canon) ?? 0;
        // net_required = needed − available, floored at zero. Computed in grams
        // (not display units) so on-hand stock can never overwrite or inflate
        // the requirement. When net ≤ 0 the item is fully in stock → buy 0.
        const netGrams = Math.max(0, agg.grams - haveGrams);

        // One display unit per row, derived from the full requirement.
        const needed = toDisplay(agg);
        const unit = needed.unit;

        const neededBy = Array.from(ingredientMembers.get(agg.canon) ?? []).sort();

        return {
          name: needed.name,
          category,
          qty_needed: needed.qty,
          qty_have: tidyQty(gramsToUnitQty(haveGrams, unit, agg.canon)),
          qty_to_buy: purchaseQty(gramsToUnitQty(netGrams, unit, agg.canon), unit, category),
          unit,
          purchased: false,
          needed_by: neededBy,
        };
      });

    const { data, error } = await db
      .from("provision_lists")
      .insert({
        user_id: req.userId!,
        week_start,
        items,
        status: "active",
      })
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    // Seed the Price Book with every "to buy" item so the user can fill in
    // (or has already filled in) a price. Existing priced rows are preserved.
    try {
      const { upsertPricebookEntries } = await import("../utils/pricebookSync");
      const { getUserCurrency } = await import("../lib/userCurrency");
      // Seed in the account's own currency, not a hardcoded "INR". An INR label
      // on an AED user's rows let the INR magnitude leak into the AED ledger and
      // inflated planner costs ~25×.
      const currency = await getUserCurrency(req.userId!);
      const toBuy = items
        .filter((it) => Number(it.qty_to_buy) > 0 && it.name)
        .map((it) => ({
          raw_name: it.name,
          price: null,
          unit: it.unit ?? "kg",
          currency,
        }));
      if (toBuy.length > 0) {
        await upsertPricebookEntries(req.userId!, toBuy);
      }
    } catch {
      // Non-fatal.
    }

    res.status(201).json(data);
  },
);

router.put(
  "/provision-lists/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { items, status } = req.body;

    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("provision_lists")
      .update({ items, status, updated_at: new Date().toISOString() })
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

export default router;
