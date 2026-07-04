import { Router, type IRouter } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import {
  parseIngredient,
  lookupIngredient,
  calcFamilyRDA,
  calcFamilyTDEE,
  calcFamilyProteinRDA,
  PULSE_NUTRIENTS,
  type PulseNutrientKey,
  type PulseTargets,
} from "../lib/nutritionCompute";
import { getPriceBookMap, costForIngredient } from "../utils/priceLookup";
import {
  consumableGrams,
  contribution,
  nutrientGap,
  rankSuggestions,
  type PartialNutrients,
  type SuggestionInput,
} from "../lib/nutritionPulseMath";
import { generateContentWithTimeout } from "../lib/geminiTimeout";
import { resolveCanonical } from "../lib/productCanonical";

const router: IRouter = Router();

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_WINDOW = 90;

// USDA lookups dominate the request. A 90-day history can reference a few
// hundred distinct ingredients; resolving them one-by-one (each a serial USDA
// fetch the first time micros are needed) easily exceeds the serverless time
// budget. We dedupe to unique names and resolve with bounded concurrency.
const LOOKUP_CONCURRENCY = 20;
const MAX_UNIQUE_LOOKUPS = 250;

/** Resolve `items` through `fn` with at most `limit` in flight at once. */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  return results;
}

// Display currency from the account country. Mirrors currencyForCountry in
// routes/spendAnalytics.ts and the frontend region.ts so the suggestion costs
// read in the same currency as the rest of the app.
function currencyForCountry(country: string | null | undefined): string {
  const c = (country ?? "").trim();
  if (
    c === "United Arab Emirates" || c === "UAE" || c === "Saudi Arabia" ||
    c === "Qatar" || c === "Bahrain" || c === "Kuwait" || c === "Oman"
  ) {
    return "AED";
  }
  if (c === "United States") return "USD";
  return "INR";
}

// FX: how many INR one unit of each currency is worth (INR-pivot). MUST stay in
// sync with utils/priceLookup.ts (INR_PER) and the frontend FX tables.
const FX_TO_INR: Record<string, number> = { INR: 1, AED: 25.34, USD: 93, EUR: 89, GBP: 104 };
/** Convert an INR amount into the display currency. */
function inrToCurrency(amountInr: number, currency: string): number {
  return amountInr / (FX_TO_INR[currency.toUpperCase()] ?? 1);
}

// Receipt categories that are provisions but not eaten — never count toward
// micronutrient intake. is_provision already excludes clothing/electronics, but
// cleaning/hygiene consumables slip through as "provision".
const NONFOOD_CATEGORIES = new Set(
  ["Cleaning & Hygiene", "Personal Care", "Household"].map((s) => s.toLowerCase()),
);

// Curated cost-effective, micronutrient-dense foods used to suggest what to buy
// for the nutrients the family is short on. Per-100g density is resolved through
// the SAME USDA cache path as everything else; price comes from the user's price
// book. weeklyQtyG is a realistic weekly family serving for that food.
interface Candidate {
  food: string;
  veg: boolean;
  emoji: string;
  weeklyQtyG: number;
  tip: string; // a concrete "how to use it" line, like the original model
  // Names this food is likely stored under on the user's receipts / Price Book
  // (local + English). Tried in order so the real receipt price is found and
  // used instead of the reference seed. Local names first.
  priceNames: string[];
}
const CANDIDATES: Candidate[] = [
  { food: "Spinach", veg: true, emoji: "🥬", weeklyQtyG: 700, tip: "A leafy green 3–4× a week", priceNames: ["palak", "spinach"] },
  { food: "Sesame seeds", veg: true, emoji: "🌰", weeklyQtyG: 200, tip: "A spoon in chutney or podi daily", priceNames: ["til", "ellu", "sesame seeds", "sesame"] },
  { food: "Amaranth leaves", veg: true, emoji: "🌿", weeklyQtyG: 500, tip: "A leafy green a few times a week", priceNames: ["thotakura", "chaulai", "amaranth leaves", "amaranth"] },
  { food: "Finger millet", veg: true, emoji: "🌾", weeklyQtyG: 500, tip: "Ragi porridge or dosa a few mornings", priceNames: ["ragi", "nachni", "finger millet"] },
  { food: "Toor dal", veg: true, emoji: "🫘", weeklyQtyG: 700, tip: "Dal at lunch and dinner", priceNames: ["toor dal", "tur dal", "arhar dal", "toor"] },
  { food: "Chickpeas", veg: true, emoji: "🫛", weeklyQtyG: 500, tip: "Add to curries or a salad", priceNames: ["kabuli chana", "chana", "chole", "chickpeas"] },
  { food: "Yogurt", veg: true, emoji: "🥛", weeklyQtyG: 1000, tip: "One extra bowl of curd a day", priceNames: ["curd", "dahi", "yogurt"] },
  { food: "Paneer", veg: true, emoji: "🧀", weeklyQtyG: 400, tip: "Paneer 2–3 times a week", priceNames: ["paneer", "cottage cheese"] },
  { food: "Almonds", veg: true, emoji: "🌰", weeklyQtyG: 200, tip: "A small handful as a snack", priceNames: ["badam", "almonds"] },
  { food: "Pumpkin seeds", veg: true, emoji: "🎃", weeklyQtyG: 150, tip: "A spoon of seeds on your food", priceNames: ["pumpkin seeds"] },
  { food: "Guava", veg: true, emoji: "🍈", weeklyQtyG: 700, tip: "Guava as a daily fruit", priceNames: ["amrood", "guava"] },
  { food: "Lemon", veg: true, emoji: "🍋", weeklyQtyG: 300, tip: "An orange or lime daily", priceNames: ["nimbu", "lemon", "lime"] },
  { food: "Pearl millet", veg: true, emoji: "🌾", weeklyQtyG: 500, tip: "Bajra roti a few times a week", priceNames: ["bajra", "pearl millet"] },
  { food: "Egg", veg: false, emoji: "🥚", weeklyQtyG: 700, tip: "An egg or two at breakfast", priceNames: ["egg", "eggs"] },
  { food: "Sardine", veg: false, emoji: "🐟", weeklyQtyG: 400, tip: "Oily fish once or twice a week", priceNames: ["mathi", "sardine"] },
  { food: "Prawns", veg: false, emoji: "🦐", weeklyQtyG: 400, tip: "Prawns about once a week", priceNames: ["prawns", "shrimp"] },
  { food: "Chicken liver", veg: false, emoji: "🍗", weeklyQtyG: 250, tip: "Liver once a week — very iron-rich", priceNames: ["chicken liver", "liver"] },
  // Omega-3 + antioxidant sources, so those gaps get good "what to buy" picks.
  { food: "Walnut", veg: true, emoji: "🥜", weeklyQtyG: 150, tip: "A few walnuts a day — rich in omega-3", priceNames: ["akhrot", "walnut", "walnuts"] },
  { food: "Flaxseed", veg: true, emoji: "🌰", weeklyQtyG: 100, tip: "A spoon of ground flax daily — top plant omega-3", priceNames: ["alsi", "flax seeds", "flaxseed", "linseed"] },
  { food: "Sunflower seeds", veg: true, emoji: "🌻", weeklyQtyG: 100, tip: "A spoon of seeds — high in vitamin E", priceNames: ["sunflower seeds"] },
  { food: "Carrot", veg: true, emoji: "🥕", weeklyQtyG: 500, tip: "A carrot a day — loads of vitamin A", priceNames: ["gajar", "carrot"] },
];

// ── Like-for-like swaps when a family won't eat a suggested food ──────────────
// Each entry maps a food → alternatives that cover the SAME key nutrients, kept
// close in kind (liver → other livers, oily fish → other oily fish) so the swap
// feels natural. Includes foods outside CANDIDATES (mutton/beef liver, tofu…)
// because the whole point is to offer something the family WILL eat. Curated
// hits are instant and free; anything not here falls back to Gemini.
interface Alternative {
  food: string;
  emoji: string;
  veg: boolean;
  tip: string;
}
const ALTERNATIVES: Record<string, Alternative[]> = {
  "chicken liver": [
    { food: "Mutton liver", veg: false, emoji: "🥩", tip: "Mutton liver once a week — just as iron-rich" },
    { food: "Beef liver", veg: false, emoji: "🥩", tip: "Beef liver once a week — very iron-rich" },
    { food: "Spinach", veg: true, emoji: "🥬", tip: "A leafy green 3–4× a week for iron" },
  ],
  sardine: [
    { food: "Mackerel", veg: false, emoji: "🐟", tip: "Oily fish once or twice a week" },
    { food: "Salmon", veg: false, emoji: "🐟", tip: "Oily fish once or twice a week" },
    { food: "Tuna", veg: false, emoji: "🐟", tip: "Tinned tuna a couple of times a week" },
  ],
  prawns: [
    { food: "Fish", veg: false, emoji: "🐟", tip: "Any fish about once a week" },
    { food: "Crab", veg: false, emoji: "🦀", tip: "Crab now and then for zinc" },
  ],
  egg: [
    { food: "Tofu", veg: true, emoji: "🧈", tip: "Tofu in a stir-fry or curry" },
    { food: "Paneer", veg: true, emoji: "🧀", tip: "Paneer 2–3 times a week" },
  ],
  paneer: [
    { food: "Tofu", veg: true, emoji: "🧈", tip: "Tofu as a paneer swap" },
    { food: "Cheese", veg: true, emoji: "🧀", tip: "A little cheese for calcium" },
  ],
  yogurt: [
    { food: "Buttermilk", veg: true, emoji: "🥛", tip: "A glass of buttermilk a day" },
    { food: "Milk", veg: true, emoji: "🥛", tip: "An extra glass of milk" },
  ],
  spinach: [
    { food: "Amaranth leaves", veg: true, emoji: "🌿", tip: "A leafy green a few times a week" },
    { food: "Fenugreek leaves", veg: true, emoji: "🌿", tip: "Methi in dal or roti" },
  ],
  "amaranth leaves": [
    { food: "Spinach", veg: true, emoji: "🥬", tip: "A leafy green 3–4× a week" },
    { food: "Fenugreek leaves", veg: true, emoji: "🌿", tip: "Methi in dal or roti" },
  ],
  "sesame seeds": [
    { food: "Flax seeds", veg: true, emoji: "🌰", tip: "A spoon of ground flax daily" },
    { food: "Sunflower seeds", veg: true, emoji: "🌻", tip: "A spoon of seeds on your food" },
  ],
  "pumpkin seeds": [
    { food: "Sunflower seeds", veg: true, emoji: "🌻", tip: "A spoon of seeds on your food" },
    { food: "Flax seeds", veg: true, emoji: "🌰", tip: "A spoon of ground flax daily" },
  ],
  almonds: [
    { food: "Cashews", veg: true, emoji: "🥜", tip: "A small handful as a snack" },
    { food: "Walnuts", veg: true, emoji: "🥜", tip: "A few walnuts a day" },
    { food: "Peanuts", veg: true, emoji: "🥜", tip: "A handful of peanuts as a snack" },
  ],
  guava: [
    { food: "Orange", veg: true, emoji: "🍊", tip: "An orange a day for vitamin C" },
    { food: "Amla", veg: true, emoji: "🫒", tip: "Amla — very high in vitamin C" },
    { food: "Kiwi", veg: true, emoji: "🥝", tip: "A kiwi a day for vitamin C" },
  ],
  lemon: [
    { food: "Orange", veg: true, emoji: "🍊", tip: "An orange a day for vitamin C" },
    { food: "Amla", veg: true, emoji: "🫒", tip: "Amla — very high in vitamin C" },
  ],
  "toor dal": [
    { food: "Moong dal", veg: true, emoji: "🫘", tip: "Dal at lunch and dinner" },
    { food: "Masoor dal", veg: true, emoji: "🫘", tip: "Red lentils a few times a week" },
  ],
  chickpeas: [
    { food: "Rajma", veg: true, emoji: "🫘", tip: "Kidney beans in a curry" },
    { food: "Black chana", veg: true, emoji: "🫘", tip: "Kala chana in a salad or curry" },
  ],
  "finger millet": [
    { food: "Pearl millet", veg: true, emoji: "🌾", tip: "Bajra roti a few times a week" },
    { food: "Sorghum", veg: true, emoji: "🌾", tip: "Jowar roti a few times a week" },
  ],
  "pearl millet": [
    { food: "Finger millet", veg: true, emoji: "🌾", tip: "Ragi porridge or dosa" },
    { food: "Sorghum", veg: true, emoji: "🌾", tip: "Jowar roti a few times a week" },
  ],
  // Omega-3 / antioxidant suggestion foods.
  walnut: [
    { food: "Flaxseed", veg: true, emoji: "🌰", tip: "Ground flax — top plant omega-3" },
    { food: "Almonds", veg: true, emoji: "🌰", tip: "A small handful as a snack" },
  ],
  flaxseed: [
    { food: "Walnut", veg: true, emoji: "🥜", tip: "A few walnuts a day — omega-3" },
    { food: "Chia seeds", veg: true, emoji: "🌱", tip: "A spoon of chia in water or curd" },
  ],
  "sunflower seeds": [
    { food: "Pumpkin seeds", veg: true, emoji: "🎃", tip: "A spoon of seeds on your food" },
    { food: "Almonds", veg: true, emoji: "🌰", tip: "A small handful as a snack" },
  ],
  carrot: [
    { food: "Pumpkin", veg: true, emoji: "🎃", tip: "Pumpkin sabzi — rich in vitamin A" },
    { food: "Sweet potato", veg: true, emoji: "🍠", tip: "Roast or boil — loads of vitamin A" },
    { food: "Spinach", veg: true, emoji: "🥬", tip: "A leafy green a few times a week" },
  ],
};

// Build readable nutrient names ("iron, zinc") from gap keys for AI prompts /
// the on-card reason line.
const NUTRIENT_LABEL: Record<string, string> = Object.fromEntries(
  PULSE_NUTRIENTS.map((n) => [n.key, n.label.toLowerCase()]),
);
function gapLabels(gaps: string[]): string {
  const names = gaps.map((g) => NUTRIENT_LABEL[g] ?? g).filter(Boolean);
  if (names.length === 0) return "the same nutrients";
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// Ask Gemini for ONE alternative covering the same nutrients. Only called when
// no curated swap exists (rare — fires on an actual delete), so cost is minimal.
async function geminiAlternative(
  food: string,
  gaps: string[],
  veg: boolean,
  country: string | null,
): Promise<Alternative | null> {
  try {
    const dietWord = veg ? "vegetarian" : "non-vegetarian";
    const where = country ? ` commonly available in ${country}` : "";
    const prompt =
      `A family won't eat "${food}". Suggest ONE alternative whole food that provides ` +
      `similar amounts of ${gapLabels(gaps)}, suitable for a ${dietWord} diet${where}. ` +
      `Pick something close in kind (e.g. one liver for another, one oily fish for another). ` +
      `Reply ONLY with JSON: {"food":string,"emoji":string,"veg":boolean,"tip":string}. ` +
      `tip is a short "how to use it" line. No markdown.`;
    const response = await generateContentWithTimeout({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { maxOutputTokens: 256, responseMimeType: "application/json", thinkingConfig: { thinkingBudget: 0 } },
    }, 30_000);
    const txt = (response.text ?? "").trim().replace(/^```json\s*|```$/g, "");
    const o = JSON.parse(txt) as Record<string, unknown>;
    const name = typeof o.food === "string" ? o.food.trim() : "";
    if (!name || name.toLowerCase() === food.toLowerCase()) return null;
    return {
      food: name,
      emoji: typeof o.emoji === "string" && o.emoji ? o.emoji : "🥗",
      veg: typeof o.veg === "boolean" ? o.veg : veg,
      tip: typeof o.tip === "string" ? o.tip : "",
    };
  } catch {
    return null;
  }
}

/**
 * Pick the best weekly price for a candidate: prefer a real receipt / manual
 * price (the actual cost the family paid) under any of its local/English names,
 * and only fall back to the reference seed when they've never bought it.
 * `estimated` is true when the figure is a reference price, not a real one.
 */
function bestWeeklyCost(
  c: Candidate,
  book: Parameters<typeof costForIngredient>[2],
): { cost: number | null; estimated: boolean } {
  const names = [c.food, ...c.priceNames];
  let seed: number | null = null;
  for (const nm of names) {
    const { cost, source } = costForIngredient(nm, c.weeklyQtyG, book);
    if (cost == null) continue;
    if (source === "receipt" || source === "manual") return { cost, estimated: false };
    if (seed == null) seed = cost; // remember a reference price as the fallback
  }
  return { cost: seed, estimated: true };
}

/** Pull the six Nutrition Pulse micros out of a FoodNutrients-shaped object. */
function micros(n: {
  calcium: number; iron: number; fiber: number;
  zinc: number; magnesium: number; vitc: number;
  ala: number; epa: number; dha: number;
  vite: number; vita: number; selenium: number;
}): PartialNutrients {
  return {
    calcium: n.calcium, iron: n.iron, fiber: n.fiber,
    zinc: n.zinc, magnesium: n.magnesium, vitc: n.vitc,
    // Omega-3 stored as mg/100g (ALA+EPA+DHA); target is in grams, so /1000.
    omega3: (n.ala + n.epa + n.dha) / 1000,
    vite: n.vite, vita: n.vita, selenium: n.selenium,
  };
}

interface ReceiptItemRow {
  name: string | null;
  quantity: number | null;
  unit: string | null;
  is_provision: boolean | null;
  category: string | null;
  receipt_id: string;
}

/**
 * GET /api/nutrition-pulse?window=90&diet=all|veg|nonveg
 * Live family micronutrient dashboard driven by receipt_items.
 */
router.get(
  "/nutrition-pulse",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const userId = req.userId!;
    const window = Math.min(
      365,
      Math.max(7, Number(req.query.window) || DEFAULT_WINDOW),
    );
    const dietParam = String(req.query.diet ?? "all").toLowerCase();
    const diet: "all" | "veg" | "nonveg" =
      dietParam === "veg" ? "veg" : dietParam === "nonveg" ? "nonveg" : "all";

    const windowStartMs = Date.now() - window * DAY_MS;
    const windowStartIso = new Date(windowStartMs).toISOString();

    // ── Family daily RDA (Σ members, like family TDEE) ───────────────────────
    // Need the full TDEE inputs (not just age/gender): calcFamilyTDEE uses
    // weight/height/goal/conditions for adults — without them adults fall back
    // to the 2000 kcal default and the calorie/fat targets come out wrong.
    const { data: members } = await supabaseAdmin
      .from("household_members")
      .select("age,gender,weight_kg,height_cm,health_goal,health_conditions")
      .eq("user_id", userId);
    const memberList = members ?? [];
    const dailyTarget: PulseTargets = calcFamilyRDA(memberList);

    // Display currency from the account country (UAE → AED, etc.).
    const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(userId);
    const currency = currencyForCountry(
      (authUser?.user?.user_metadata?.country as string | undefined) ?? null,
    );

    // ── Receipts in window ───────────────────────────────────────────────────
    const { data: scans } = await supabaseAdmin
      .from("receipt_scans")
      .select("id,scanned_at")
      .eq("user_id", userId)
      .gte("scanned_at", windowStartIso)
      .order("scanned_at", { ascending: true });
    const scanIds = (scans ?? []).map((s) => s.id);

    // Days elapsed = span from the earliest receipt in the window to now (so a
    // user who started 10 days ago is paced against 10 days, not 90). Defaults
    // to the full window when there are no receipts yet.
    let daysElapsed = window;
    if (scans && scans.length > 0) {
      const earliest = Math.max(
        windowStartMs,
        new Date(scans[0]!.scanned_at as string).getTime(),
      );
      daysElapsed = Math.min(window, Math.max(1, Math.ceil((Date.now() - earliest) / DAY_MS)));
    }

    // ── Accumulate intake across provision food items ────────────────────────
    const intake = Object.fromEntries(
      PULSE_NUTRIENTS.map((n) => [n.key, 0]),
    ) as PulseTargets;
    // Secondary macro context (Calories / Protein / Fat) — informational, shown
    // alongside the six micros. Resolved from the same receipt ingredients.
    const macroIntake = { calories: 0, protein: 0, fat: 0 };
    let matchedItems = 0;
    let provisionLineItems = 0; // total food line items that counted (for the header)
    let sawNewMicro = false; // calcium/iron/zinc/vitc > 0 ⇒ pulse migration applied
    // Biggest purchases by waste-adjusted grams — the "what you actually bought"
    // breakdown.
    const purchases: Array<{ name: string; grams: number }> = [];

    if (scanIds.length > 0) {
      const { data: items } = await supabaseAdmin
        .from("receipt_items")
        .select("name,quantity,unit,is_provision,category,receipt_id")
        .in("receipt_id", scanIds);

      // Dedupe to unique ingredient names, summing grams per name. A 90-day
      // history repeats the same staples many times; contribution is linear in
      // grams, so summing grams first and resolving each food ONCE is identical
      // to per-item but turns hundreds of USDA calls into a few dozen.
      const gramsByName = new Map<string, number>();
      const displayByName = new Map<string, string>();
      for (const raw of (items ?? []) as ReceiptItemRow[]) {
        if (!raw.is_provision) continue;
        if (raw.category && NONFOOD_CATEGORIES.has(raw.category.toLowerCase())) continue;
        const name = (raw.name ?? "").trim();
        if (!name) continue;
        // Reuse parseIngredient for the unit→grams conversion, then apply waste.
        const qty = Number(raw.quantity ?? 1) || 1;
        const unit = (raw.unit ?? "").trim();
        const parsed = parseIngredient(`${name} ${qty} ${unit}`.trim());
        if (!parsed) continue;
        const grams = consumableGrams(parsed.grams);
        if (grams <= 0) continue;
        const k = parsed.name.toLowerCase();
        gramsByName.set(k, (gramsByName.get(k) ?? 0) + grams);
        if (!displayByName.has(k)) displayByName.set(k, parsed.name);
        provisionLineItems++;
      }

      // Resolve the unique ingredients in parallel (bounded). The first load for
      // an account warms food_nutrition_cache with the new micro columns; every
      // later load is a cache hit. Capped so a pathological history can't blow
      // the function's time budget.
      // Resolve the biggest contributors first, then cap — so an unusually long
      // history stays within the function's time budget and the only items
      // dropped are the smallest (negligible) contributors.
      const keys = [...gramsByName.keys()]
        .sort((a, b) => (gramsByName.get(b) ?? 0) - (gramsByName.get(a) ?? 0))
        .slice(0, MAX_UNIQUE_LOOKUPS);
      const resolved = await mapLimit(keys, LOOKUP_CONCURRENCY, async (k) => ({
        k,
        n: await lookupIngredient(displayByName.get(k)!, { needMicros: true }),
      }));
      for (const { k, n } of resolved) {
        if (!n) continue;
        matchedItems++;
        if (n.calcium > 0 || n.iron > 0 || n.zinc > 0 || n.vitc > 0) sawNewMicro = true;
        const grams = gramsByName.get(k)!;
        for (const { key } of PULSE_NUTRIENTS) {
          intake[key] += contribution((micros(n)[key] ?? 0), grams);
        }
        macroIntake.calories += contribution(n.kcal, grams);
        macroIntake.protein += contribution(n.protein, grams);
        macroIntake.fat += contribution(n.fat, grams);
      }

      // "What you actually bought" — aggregated by canonical PRODUCT so the same
      // item under different supermarket names shows once with the combined
      // grams (TOMATO JORDAN KGS + TOMATO JORDAN → Tomato; INDIAN ONION LOOSE +
      // ONION TURKEY → Onion; MANDARIN IMPORT → Orange) and cryptic SKUs get a
      // clean name (SOORYA BTTER MIX → Batter Mix). Reuses the same cached
      // Gemini canonicaliser Smart Shopping uses (so names are hit once, ever).
      const topEntries = [...gramsByName.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, MAX_UNIQUE_LOOKUPS);
      const canonMap = await resolveCanonical(
        topEntries.map(([k]) => displayByName.get(k) ?? k),
      );
      const byCanon = new Map<string, { name: string; grams: number }>();
      for (const [k, g] of topEntries) {
        const disp = displayByName.get(k) ?? k;
        const canon = canonMap.get(disp.toLowerCase()) ?? disp;
        const ck = canon.toLowerCase();
        const hit = byCanon.get(ck);
        if (hit) hit.grams += g;
        else byCanon.set(ck, { name: canon, grams: g });
      }
      for (const row of [...byCanon.values()]
        .sort((a, b) => b.grams - a.grams)
        .slice(0, 200)) {
        const grams = Math.round(row.grams);
        if (grams < 1) continue; // drop sub-gram noise (rounds to "· 0g")
        purchases.push({ name: row.name, grams });
      }
    }

    // ── Per-nutrient gap vs pace target ──────────────────────────────────────
    const nutrients = PULSE_NUTRIENTS.map((meta) => {
      const gap = nutrientGap(intake[meta.key], dailyTarget[meta.key], daysElapsed);
      return {
        key: meta.key,
        label: meta.label,
        unit: meta.unit,
        intake: Math.round(gap.intake),
        daily_family_target: Math.round(dailyTarget[meta.key]),
        pace_target: Math.round(gap.paceTarget),
        pct: Math.round(gap.pct * 100) / 100,
        status: gap.status,
        deficit: Math.round(gap.deficit),
      };
    });

    // Weakest nutrient (lowest pct, only among those with a real target) → hero.
    const weakest = nutrients
      .filter((n) => n.pace_target > 0)
      .reduce<(typeof nutrients)[number] | null>(
        (lo, n) => (lo === null || n.pct < lo.pct ? n : lo),
        null,
      );

    // Deficits for the currently-short nutrients only.
    const deficits: PartialNutrients = {};
    for (const n of nutrients) {
      if (n.status === "short" && n.deficit > 0) deficits[n.key as PulseNutrientKey] = n.deficit;
    }

    // ── Cost-effective food suggestions for the short nutrients ──────────────
    let suggestions: ReturnType<typeof rankSuggestions> = [];
    if (Object.keys(deficits).length > 0) {
      const pool = CANDIDATES.filter((c) =>
        diet === "all" ? true : diet === "veg" ? c.veg : !c.veg,
      );
      const book = await getPriceBookMap(userId);
      const resolved = await mapLimit(pool, LOOKUP_CONCURRENCY, async (c) => {
        const n = await lookupIngredient(c.food, { needMicros: true });
        if (!n) return null;
        const { cost, estimated } = bestWeeklyCost(c, book);
        return {
          food: c.food,
          veg: c.veg,
          emoji: c.emoji,
          tip: c.tip,
          per100g: micros(n),
          weeklyQtyG: c.weeklyQtyG,
          weeklyCostInr: cost == null ? null : Math.round(cost * 100) / 100,
          estimated,
        } as SuggestionInput;
      });
      const inputs = resolved.filter((x): x is SuggestionInput => x !== null);
      suggestions = rankSuggestions(inputs, deficits)
        .slice(0, 8)
        .map((s) => ({
          ...s,
          // Weekly cost converted into the account's display currency. Ranking
          // already happened in INR (stable base) so order is unaffected.
          weeklyCost:
            s.weeklyCostInr == null
              ? null
              : Math.round(inrToCurrency(s.weeklyCostInr, currency) * 100) / 100,
          closes: Object.fromEntries(
            Object.entries(s.closes).map(([k, v]) => [k, Math.round(v)]),
          ) as PartialNutrients,
        }));
    }

    // ── Secondary macro context: Calories / Protein / Fat ────────────────────
    // Informational (not red/green gaps). Calories vs family TDEE; protein vs
    // ICMR family protein RDA; fat vs 27% of energy (ICMR 20–30% range).
    const familyTdee = calcFamilyTDEE(memberList);
    const macroTargets = {
      calories: familyTdee * daysElapsed,
      protein: calcFamilyProteinRDA(memberList) * daysElapsed,
      fat: ((0.27 * familyTdee) / 9) * daysElapsed,
    };
    const macroMeta: Array<{ key: keyof typeof macroIntake; label: string; unit: string; emoji: string }> = [
      { key: "calories", label: "Calories", unit: "kcal", emoji: "🔥" },
      { key: "protein", label: "Protein", unit: "g", emoji: "🥚" },
      { key: "fat", label: "Fat", unit: "g", emoji: "🥑" },
    ];
    const secondary = macroMeta.map((m) => {
      const got = macroIntake[m.key];
      const target = macroTargets[m.key];
      return {
        key: m.key,
        label: m.label,
        unit: m.unit,
        emoji: m.emoji,
        intake: Math.round(got),
        target: Math.round(target),
        pct: target > 0 ? Math.round((got / target) * 100) / 100 : 0,
      };
    });

    const adults = memberList.filter(
      (m) => (Number((m as { age?: number | null }).age) || 0) >= 18,
    ).length;
    const children = memberList.length - adults;

    res.json({
      window_days: window,
      days_elapsed: daysElapsed,
      member_count: memberList.length,
      adults,
      children,
      items_matched: provisionLineItems,
      // false ⇒ nutrition_pulse_migration.sql not applied yet (micros read 0).
      cache_ready: matchedItems === 0 ? true : sawNewMicro,
      currency,
      nutrients,
      secondary,
      weakest: weakest?.key ?? null,
      diet,
      suggestions,
      purchases,
    });
  },
);

// ── Alternative for a refused suggestion ─────────────────────────────────────
// When the family won't eat a suggested food, return ONE alternative that
// covers the same short nutrients. Curated like-for-like swaps first (instant,
// free); Gemini only when nothing curated fits. `exclude` lets the client skip
// foods already on screen so repeated taps cycle through options.
router.get(
  "/nutrition-pulse/alternative",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const food = String(req.query.food ?? "").trim();
    if (!food) {
      res.status(400).json({ error: "food is required" });
      return;
    }
    const gaps = String(req.query.gaps ?? "")
      .split(",")
      .map((g) => g.trim())
      .filter(Boolean);
    const veg = String(req.query.veg ?? "") === "true";
    const diet = (String(req.query.diet ?? "all") as "all" | "veg" | "nonveg");
    const exclude = new Set(
      String(req.query.exclude ?? "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
    exclude.add(food.toLowerCase());

    const fitsDiet = (alt: Alternative) =>
      diet === "all" ? true : diet === "veg" ? alt.veg : !alt.veg;

    // 1) Curated swaps.
    const curated = (ALTERNATIVES[food.toLowerCase()] ?? []).filter(
      (a) => fitsDiet(a) && !exclude.has(a.food.toLowerCase()),
    );
    if (curated.length > 0) {
      const alt = curated[0];
      res.json({
        alternative: { ...alt, reason: `Same ${gapLabels(gaps)} as ${food}` },
        source: "curated",
      });
      return;
    }

    // 2) Gemini fallback (rare — only on a delete with no curated match).
    const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(req.userId!);
    const country = (authUser?.user?.user_metadata?.country as string | undefined) ?? null;
    const aiAlt = await geminiAlternative(food, gaps, diet === "all" ? veg : diet === "veg", country);
    if (aiAlt && !exclude.has(aiAlt.food.toLowerCase())) {
      res.json({
        alternative: { ...aiAlt, reason: `Similar ${gapLabels(gaps)} to ${food}` },
        source: "ai",
      });
      return;
    }

    res.json({ alternative: null, source: "none" });
  },
);

export default router;
