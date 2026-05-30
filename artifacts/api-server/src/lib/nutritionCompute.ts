import { supabaseAdmin } from "./supabase";
import {
  scoreHappiness,
  type HappinessIngredient,
  type HappinessScoreResult,
  type MoodTarget,
} from "./happiness-score/score";
import { resolveGI, aliasQuery } from "./glycemicIndex";

const USDA_API_KEY = process.env.USDA_API_KEY;
const USDA_BASE = "https://api.nal.usda.gov/fdc/v1";

// Approximate gram weight per common cooking unit/measure.
// Values are intentionally conservative averages tuned for Indian cooking.
const UNIT_TO_GRAMS: Record<string, number> = {
  g: 1,
  gm: 1,
  gms: 1,
  gram: 1,
  grams: 1,
  kg: 1000,
  kgs: 1000,
  ml: 1, // approximate water-equivalent
  l: 1000,
  litre: 1000,
  liter: 1000,
  tsp: 5,
  teaspoon: 5,
  teaspoons: 5,
  tbsp: 15,
  tablespoon: 15,
  tablespoons: 15,
  cup: 240,
  cups: 240,
  pinch: 0.3,
  dash: 0.5,
  pc: 60, // generic small piece (tomato/onion ~ 60–100g)
  pcs: 60,
  piece: 60,
  pieces: 60,
  slice: 25,
  slices: 25,
  clove: 4,
  cloves: 4,
  small: 50,
  medium: 100,
  large: 150,
};

// Pieces of common produce (overrides generic "pc").
// IMPORTANT: every pattern must match BOTH singular and plural spellings.
// Recipe ingredients are frequently plural ("2 Bay leaves", "4 Cloves",
// "6 Dry Red Chillies") and a `\bsingular\b` pattern silently misses them,
// dropping the item back to the generic 60g/piece and inflating light spices
// into kilograms on the grocery list.
const PIECE_OVERRIDES: { match: RegExp; grams: number }[] = [
  { match: /\b(tomato|onion|potato)e?s?\b/i, grams: 110 },
  // Dried red chilli is a light, shrivelled spice (~2g each) — keep it ahead of
  // the fresh-chilli rule so it isn't weighed like a fresh green chilli.
  { match: /\b(dry red chill(?:i|ies)|red chill(?:i|ies))\b/i, grams: 2 },
  { match: /\b(green chill(?:i|ies)|chill(?:i|ies)|chil(?:i|ies))\b/i, grams: 5 },
  { match: /\b(garlic cloves?|garlic)\b/i, grams: 4 },
  { match: /\b(ginger)\b/i, grams: 15 },
  { match: /\b(curry leaves?|coriander leaves?|mint leaves?)\b/i, grams: 5 },
  { match: /\b(lemons?|limes?)\b/i, grams: 60 },
  { match: /\b(eggs?)\b/i, grams: 50 },
  { match: /\b(bananas?)\b/i, grams: 120 },
  { match: /\b(apples?|oranges?)\b/i, grams: 180 },
  { match: /\b(carrots?|cucumbers?|capsicums?|bell peppers?)\b/i, grams: 100 },
  { match: /\b(coconuts?)\b/i, grams: 400 },
  // Whole dry spices counted by the piece are ~1g each (clove/laung, cardamom,
  // bay leaf/tej patta, cinnamon stick, star anise) — singular OR plural.
  { match: /\b(cardamoms?|cloves?|cinnamon sticks?|bay leaf|bay leaves|star anise)\b/i, grams: 1 },
];

// Leafy herbs are extremely light. Volume and piece measures wildly overstate
// them — a loosely packed cup of mint/coriander leaves is ~20g (not the generic
// 240g/cup), and a single leaf is well under a gram. Used to re-weigh these
// herbs regardless of the measure the recipe used.
const LEAFY_HERB_RE =
  /\b(mint|coriander|cilantro|curry|spinach|fenugreek|methi|pudina|basil|parsley|dill|amaranth)\s+leaves?\b/i;

export interface ParsedIngredient {
  raw: string;
  name: string;          // cleaned name for lookup
  grams: number;         // resolved gram weight
  qty: number;
  unit: string | null;
}

/**
 * Parse a single ingredient string (e.g. "Toor Dal 100g", "Tomato 1 pc",
 * "2 tbsp Oil", "1/2 cup rice") into name + grams.
 */
export function parseIngredient(raw: string): ParsedIngredient | null {
  if (!raw || typeof raw !== "string") return null;
  const original = raw.trim();
  if (!original) return null;

  // Strip parentheticals like "(chopped)" — they don't affect quantity
  let s = original.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();

  // Convert mixed/fraction qty like "1/2", "1 1/2" into decimals
  s = s.replace(/(\d+)\s+(\d+)\/(\d+)/g, (_, a, b, c) => String(Number(a) + Number(b) / Number(c)));
  s = s.replace(/(\d+)\/(\d+)/g, (_, b, c) => String(Number(b) / Number(c)));

  // Collapse numeric ranges like "8 to 10", "2-3", "1 or 2" to the upper bound
  // so the leftover words ("to 10", "or 2", "-3") don't leak into the name
  // (e.g. "8 to 10 curry leaves" must become "10 curry leaves", not
  // "to 10 curry leaves").
  s = s
    .replace(/(\d+(?:\.\d+)?)\s*(?:to|or)\s*(\d+(?:\.\d+)?)/gi, (_, _a, b) => String(b))
    .replace(/(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)/g, (_, _a, b) => String(b))
    .replace(/\s+/g, " ")
    .trim();

  // Common qty+unit patterns. Either at start or end of string.
  const unitWord = "(?:kg|kgs|g|gm|gms|grams?|ml|l|litres?|liters?|tsp|teaspoons?|tbsp|tablespoons?|cups?|pcs?|pieces?|slices?|cloves?|pinch|dash|small|medium|large)";
  const qtyNum = "(\\d+(?:\\.\\d+)?)";

  let qty = 0;
  let unit: string | null = null;
  let name = s;

  // pattern: "Name 100g" or "Name 2 pcs"
  // NOTE: capture qty AND unit directly — extracting the unit by re-matching
  // m[0] is unsafe because ingredient names like "Toor dal" or "Garlic" end
  // with letters ("l", "g") that match unit alternatives, leading to wrong
  // unit picks (e.g. "200g" parsed as "200 L" because "l" in "dal" matches
  // first). Capturing in-place avoids that ambiguity.
  let m = s.match(new RegExp(`^(.+?)\\s+${qtyNum}\\s*(${unitWord})\\b\\.?\\s*$`, "i"));
  if (m) {
    name = m[1];
    qty = Number(m[2]);
    unit = m[3] ? m[3].toLowerCase() : null;
  } else {
    // pattern: "2 tbsp Oil" or "100 g Onion"
    m = s.match(new RegExp(`^${qtyNum}\\s*(${unitWord})\\s+(.+)$`, "i"));
    if (m) {
      qty = Number(m[1]);
      unit = m[2] ? m[2].toLowerCase() : null;
      name = m[3] ?? "";
    } else {
      // pattern: "1 Onion" (qty + bare name, no unit)
      m = s.match(new RegExp(`^${qtyNum}\\s+(.+)$`));
      if (m) {
        qty = Number(m[1]);
        name = m[2];
        unit = "pc";
      }
    }
  }

  // Default: if nothing matched, treat as a vague "to taste" / 1 pinch
  if (qty === 0) {
    qty = 1;
    unit = "pinch";
  }

  // Normalize unit aliases
  if (unit) {
    unit = unit.toLowerCase().replace(/s$/, "");
  }

  // Compute grams
  let grams: number;
  if (unit && UNIT_TO_GRAMS[unit] !== undefined) {
    grams = qty * UNIT_TO_GRAMS[unit];
  } else if (unit && UNIT_TO_GRAMS[unit + "s"] !== undefined) {
    grams = qty * UNIT_TO_GRAMS[unit + "s"];
  } else {
    grams = qty * 60;
  }

  // Apply piece overrides for common produce
  if (unit === "pc" || unit === "piece") {
    for (const o of PIECE_OVERRIDES) {
      if (o.match.test(name)) {
        grams = qty * o.grams;
        break;
      }
    }
  }

  // Re-weigh leafy herbs for ANY measure — they are far lighter than the
  // generic per-unit conversions (a cup of mint leaves is ~20g, not 240g; a
  // single leaf well under 1g). Runs after the piece override so it wins.
  if (LEAFY_HERB_RE.test(name)) {
    const perLeafUnit: Record<string, number> = {
      cup: 20,
      tbsp: 2,
      tablespoon: 2,
      tsp: 1,
      teaspoon: 1,
      pc: 0.5,
      piece: 0.5,
    };
    if (unit && perLeafUnit[unit] !== undefined) grams = qty * perLeafUnit[unit];
  }

  // Strip leading qty residue and clean name
  name = name
    .replace(/^[-–—]+/, "")
    .replace(/\b(of|a|an|the)\b/gi, "")
    .replace(/[,;]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  // Strip leading numbers and measure/descriptor words that aren't real units
  // ("1 inch ginger" -> "ginger", "sprig curry leaves" -> "curry leaves",
  // "to 10 curry leaves" -> "curry leaves"). Never empty the name: stop if the
  // remaining text would be blank (so a lone "cloves"/"sprig" stays intact).
  const LEADING_JUNK =
    /^(?:to|or|few|some|sprigs?|inch(?:es)?|knobs?|stalks?|sticks?|handfuls?|bunch(?:es)?|pieces?|pinch(?:es)?|cloves?|nos?|count)\s+/i;
  let prevName = "";
  while (name !== prevName) {
    prevName = name;
    const noNum = name.replace(/^\d+(?:\.\d+)?\s+/, "");
    if (noNum.trim()) name = noNum;
    const noJunk = name.replace(LEADING_JUNK, "");
    if (noJunk.trim()) name = noJunk.trim();
  }

  if (!name) return null;
  return { raw: original, name, grams, qty, unit };
}

/** Cleans an ingredient name into a stable cache key. */
function cacheKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface FoodNutrients {
  kcal: number;     // per 100g
  protein: number;  // g per 100g
  fiber: number;    // g per 100g
  sodium: number;   // mg per 100g
  carbs: number;    // g per 100g
  fat: number;      // g per 100g
  // ─── HappinessScore precursors — all MILLIGRAMS per 100g ───────────────────
  trp: number;        // tryptophan
  tyr: number;        // tyrosine
  phe: number;        // phenylalanine
  leu: number;        // leucine
  ile: number;        // isoleucine
  val: number;        // valine
  b6: number;         // vitamin B6
  magnesium: number;  // magnesium
  ala: number;        // alpha-linolenic acid (omega-3)
  epa: number;        // eicosapentaenoic acid (omega-3)
  dha: number;        // docosahexaenoic acid (omega-3)
}

interface CacheRow {
  ingredient_key: string;
  fdc_id: number | null;
  fdc_description: string | null;
  kcal_per_100g: number | null;
  protein_per_100g: number | null;
  fiber_per_100g: number | null;
  sodium_per_100mg: number | null;
  carbs_per_100g: number | null;
  fat_per_100g: number | null;
  not_found: boolean;
  // HappinessScore precursors (mg per 100g) — added by happiness_nutrition_migration.sql
  tryptophan_mg_per_100g: number | null;
  tyrosine_mg_per_100g: number | null;
  phenylalanine_mg_per_100g: number | null;
  leucine_mg_per_100g: number | null;
  isoleucine_mg_per_100g: number | null;
  valine_mg_per_100g: number | null;
  b6_mg_per_100g: number | null;
  magnesium_mg_per_100g: number | null;
  ala_mg_per_100g: number | null;
  epa_mg_per_100g: number | null;
  dha_mg_per_100g: number | null;
}

const memCache = new Map<string, FoodNutrients | null>();
// Keys whose cached entry includes the happiness precursors. A row cached before
// the happiness migration has these columns NULL, so it must be re-fetched the
// first time amino data is actually needed.
const aminoLoaded = new Set<string>();

function rowToNutrients(d: CacheRow): FoodNutrients {
  return {
    kcal: Number(d.kcal_per_100g ?? 0),
    protein: Number(d.protein_per_100g ?? 0),
    fiber: Number(d.fiber_per_100g ?? 0),
    sodium: Number(d.sodium_per_100mg ?? 0),
    carbs: Number(d.carbs_per_100g ?? 0),
    fat: Number(d.fat_per_100g ?? 0),
    trp: Number(d.tryptophan_mg_per_100g ?? 0),
    tyr: Number(d.tyrosine_mg_per_100g ?? 0),
    phe: Number(d.phenylalanine_mg_per_100g ?? 0),
    leu: Number(d.leucine_mg_per_100g ?? 0),
    ile: Number(d.isoleucine_mg_per_100g ?? 0),
    val: Number(d.valine_mg_per_100g ?? 0),
    b6: Number(d.b6_mg_per_100g ?? 0),
    magnesium: Number(d.magnesium_mg_per_100g ?? 0),
    ala: Number(d.ala_mg_per_100g ?? 0),
    epa: Number(d.epa_mg_per_100g ?? 0),
    dha: Number(d.dha_mg_per_100g ?? 0),
  };
}

/** True when the cache row was written with the happiness precursor columns. */
function hasAminoColumns(d: CacheRow): boolean {
  return d.tryptophan_mg_per_100g != null;
}

async function getCacheRow(key: string): Promise<CacheRow | undefined> {
  const { data } = await supabaseAdmin
    .from("food_nutrition_cache")
    .select("*")
    .eq("ingredient_key", key)
    .maybeSingle<CacheRow>();
  return data ?? undefined;
}

async function saveToDbCache(
  key: string,
  fdcId: number | null,
  description: string | null,
  nutrients: FoodNutrients | null,
): Promise<void> {
  // Legacy macro columns that exist regardless of the happiness migration.
  const base = {
    ingredient_key: key,
    fdc_id: fdcId,
    fdc_description: description,
    kcal_per_100g: nutrients?.kcal ?? null,
    protein_per_100g: nutrients?.protein ?? null,
    fiber_per_100g: nutrients?.fiber ?? null,
    sodium_per_100mg: nutrients?.sodium ?? null,
    carbs_per_100g: nutrients?.carbs ?? null,
    fat_per_100g: nutrients?.fat ?? null,
    not_found: nutrients === null,
  };
  // Amino/fatty-acid columns added by happiness_nutrition_migration.sql.
  const amino = {
    tryptophan_mg_per_100g: nutrients?.trp ?? null,
    tyrosine_mg_per_100g: nutrients?.tyr ?? null,
    phenylalanine_mg_per_100g: nutrients?.phe ?? null,
    leucine_mg_per_100g: nutrients?.leu ?? null,
    isoleucine_mg_per_100g: nutrients?.ile ?? null,
    valine_mg_per_100g: nutrients?.val ?? null,
    b6_mg_per_100g: nutrients?.b6 ?? null,
    magnesium_mg_per_100g: nutrients?.magnesium ?? null,
    ala_mg_per_100g: nutrients?.ala ?? null,
    epa_mg_per_100g: nutrients?.epa ?? null,
    dha_mg_per_100g: nutrients?.dha ?? null,
  };

  const { error } = await supabaseAdmin
    .from("food_nutrition_cache")
    .upsert({ ...base, ...amino }, { onConflict: "ingredient_key" });

  // If the happiness migration hasn't been applied yet, the amino columns don't
  // exist and PostgREST rejects the write. Retry with macros only so the cache
  // still persists (no regression). The amino values backfill once migrated.
  if (error && isUnknownColumnError(error)) {
    await supabaseAdmin
      .from("food_nutrition_cache")
      .upsert(base, { onConflict: "ingredient_key" });
  }
}

function isUnknownColumnError(error: { code?: string; message?: string }): boolean {
  // PGRST204 = column not found in schema cache; message also names the column.
  return (
    error.code === "PGRST204" ||
    /column .* (does not exist|of relation)|schema cache/i.test(error.message ?? "")
  );
}

interface UsdaSearchFood {
  fdcId: number;
  description: string;
  dataType?: string;
  foodNutrients?: { nutrientId?: number; nutrientNumber?: string; value?: number }[];
}

async function fetchFromUsda(query: string): Promise<{ fdcId: number; description: string; nutrients: FoodNutrients } | null> {
  if (!USDA_API_KEY) {
    throw new Error("USDA_API_KEY not configured");
  }
  const url = `${USDA_BASE}/foods/search?query=${encodeURIComponent(query)}&pageSize=5&api_key=${USDA_API_KEY}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`USDA API ${res.status}: ${await res.text().catch(() => "")}`);
  }
  const json = (await res.json()) as { foods?: UsdaSearchFood[] };
  const foods = json.foods ?? [];
  if (foods.length === 0) return null;

  // Prefer SR Legacy / Foundation / Survey (FNDDS) over Branded entries (more reliable).
  const ranked = foods.slice().sort((a, b) => {
    const order = (t?: string) => {
      switch (t) {
        case "SR Legacy": return 0;
        case "Foundation": return 1;
        case "Survey (FNDDS)": return 2;
        case "Branded": return 4;
        default: return 3;
      }
    };
    return order(a.dataType) - order(b.dataType);
  });
  const food = ranked[0];

  const findNutrient = (ids: number[], numbers: string[]): number => {
    for (const n of food.foodNutrients ?? []) {
      if (n.nutrientId && ids.includes(n.nutrientId)) return Number(n.value ?? 0);
      if (n.nutrientNumber && numbers.includes(n.nutrientNumber)) return Number(n.value ?? 0);
    }
    return 0;
  };

  const nutrients: FoodNutrients = {
    kcal: findNutrient([1008, 2047, 2048], ["208"]),
    protein: findNutrient([1003], ["203"]),
    fiber: findNutrient([1079], ["291"]),
    sodium: findNutrient([1093], ["307"]),
    carbs: findNutrient([1005], ["205"]),
    fat: findNutrient([1004], ["204"]),
    // Happiness precursors. USDA reports amino acids and fatty acids in GRAMS
    // per 100g → convert to mg (×1000). B6 and magnesium are already mg/100g.
    trp: findNutrient([1210], ["501"]) * 1000,
    tyr: findNutrient([1218], ["509"]) * 1000,
    phe: findNutrient([1217], ["508"]) * 1000,
    leu: findNutrient([1213], ["504"]) * 1000,
    ile: findNutrient([1212], ["503"]) * 1000,
    val: findNutrient([1219], ["510"]) * 1000,
    b6: findNutrient([1175], ["415"]),
    magnesium: findNutrient([1090], ["304"]),
    ala: findNutrient([1404], ["851"]) * 1000,
    epa: findNutrient([1278], ["629"]) * 1000,
    dha: findNutrient([1272], ["621"]) * 1000,
  };

  return { fdcId: food.fdcId, description: food.description, nutrients };
}

async function lookupIngredient(
  name: string,
  opts: { needAmino?: boolean } = {},
): Promise<FoodNutrients | null> {
  // Indian ingredients (idli batter, toor dal, paneer…) rarely match a raw USDA
  // search. When an alias exists we (a) query USDA with the mapped term and
  // (b) cache under a distinct key so previously-cached "not found"/wrong rows
  // for the colloquial name don't block the improved lookup.
  const alias = aliasQuery(name);
  const key = alias ? `gi:${cacheKey(alias)}` : cacheKey(name);
  const usdaQuery = alias ?? key;
  if (!key) return null;

  if (memCache.has(key)) {
    const m = memCache.get(key) ?? null;
    // Reuse in-memory entry unless the caller needs amino data it doesn't have.
    if (m === null || !opts.needAmino || aminoLoaded.has(key)) return m;
    // else fall through to enrich this entry from USDA.
  } else {
    const row = await getCacheRow(key);
    if (row) {
      if (row.not_found) {
        memCache.set(key, null);
        return null;
      }
      const n = rowToNutrients(row);
      memCache.set(key, n);
      if (hasAminoColumns(row)) aminoLoaded.add(key);
      if (!opts.needAmino || aminoLoaded.has(key)) return n;
      // amino data needed but missing from this row → fall through to USDA.
    }
  }

  try {
    const result = await fetchFromUsda(usdaQuery);
    if (!result) {
      // Preserve any macros we already cached; only mark not_found when nothing exists.
      const existing = memCache.get(key);
      if (existing) return existing;
      await saveToDbCache(key, null, null, null);
      memCache.set(key, null);
      return null;
    }
    // Cache the result in memory first so a DB persistence failure can never
    // discard a successful USDA fetch (keeps compute paths working).
    memCache.set(key, result.nutrients);
    aminoLoaded.add(key);
    await saveToDbCache(key, result.fdcId, result.description, result.nutrients);
    return result.nutrients;
  } catch (err) {
    console.error(`[nutritionCompute] USDA lookup failed for "${name}":`, err);
    return memCache.get(key) ?? null;
  }
}

// ─── TDEE helpers (mirrored from kitchen-master/src/lib/nutrition.ts) ─────────
// Keep these two files in sync if the formula changes.

export interface HouseholdMemberTDEE {
  age?: number | null;
  gender?: string | null;
  weight_kg?: number | null;
  height_cm?: number | null;
  health_goal?: string | null;
  health_conditions?: string[] | null;
}

/** Mifflin-St Jeor BMR — identical to calcBMR() on the frontend. */
function tdeeCalcBMR(w: number, h: number, age: number, gender: string): number {
  if (!w || !h || !age) return 0;
  const isFemale = gender.toLowerCase() === "female";
  return isFemale
    ? Math.round(10 * w + 6.25 * h - 5 * age - 161)
    : Math.round(10 * w + 6.25 * h - 5 * age + 5);
}

/**
 * TDEE for a single household member.
 * Identical to calculateTDEE() in kitchen-master/src/lib/nutrition.ts — no clamping.
 */
export function calculateMemberTDEE(m: HouseholdMemberTDEE): number {
  const bmr = tdeeCalcBMR(m.weight_kg || 0, m.height_cm || 0, m.age || 0, m.gender || "male");
  if (bmr === 0) return 2000;
  let tdee = Math.round(bmr * 1.4);
  const goal = (m.health_goal || "").toLowerCase();
  if (goal === "weightloss" || goal === "weight loss") tdee -= 300;
  if (goal === "musclegain" || goal === "muscle gain") tdee += 300;
  const conds = (m.health_conditions || []).map((c) => c.toLowerCase());
  if (conds.includes("diabetic") || conds.includes("diabetes")) tdee -= 200;
  return tdee;
}

/** Sum TDEE across all household members; defaults to 2000 when empty. */
export function calcFamilyTDEE(members: HouseholdMemberTDEE[]): number {
  if (!members.length) return 2000;
  return members.reduce((sum, m) => sum + calculateMemberTDEE(m), 0);
}

// ─────────────────────────────────────────────────────────────────────────────

export interface RecipeNutrition {
  cal: number;
  protein: number;
  fiber: number;
  sodium: number;
  carbs: number;
  fat: number;
  gl: number;            // glycemic load per serving (Σ carbs×GI/100, see glycemicIndex.ts)
  cal_per_100g: number;  // calories per 100g of total recipe weight
  total_grams: number;   // total weight per serving
  per_serving: boolean;
  matched: number;       // ingredients matched
  total: number;         // total ingredients
}

/**
 * Compute aggregate nutrition for a recipe.
 * Sums per-100g values × grams/100 across all ingredients,
 * then divides by `servings` so the returned numbers are per-serving.
 */
export async function computeRecipeNutrition(
  ingredients: string[],
  servings: number = 1,
): Promise<RecipeNutrition> {
  let cal = 0, protein = 0, fiber = 0, sodium = 0, carbs = 0, fat = 0;
  let glTotal = 0;          // Σ over ingredients of carbs(g) × GI/100 (whole recipe)
  let matched = 0;
  let total = 0;
  let totalGrams = 0;       // sum of grams across all matched ingredients
  for (const raw of ingredients) {
    const parsed = parseIngredient(raw);
    if (!parsed) continue;
    total++;
    const n = await lookupIngredient(parsed.name);
    if (!n) continue;
    matched++;
    const factor = parsed.grams / 100;
    cal += n.kcal * factor;
    protein += n.protein * factor;
    fiber += n.fiber * factor;
    sodium += n.sodium * factor;
    const ingCarbs = n.carbs * factor;
    carbs += ingCarbs;
    fat += n.fat * factor;
    // Real glycemic load: each ingredient's carbs weighted by its glycemic
    // index. Falls back to a medium GI for foods missing from the table — far
    // more accurate than the old blanket carbs/2 (which assumed GI=50 for all).
    glTotal += ingCarbs * (resolveGI(parsed.name) / 100);
    totalGrams += parsed.grams;
  }
  const s = Math.max(1, servings || 1);
  const gramsPerServing = totalGrams / s;
  const gl = glTotal / s;
  // kcal per 100g: (total cal / total grams) * 100. Independent of servings.
  const calPer100g = totalGrams > 0 ? (cal / totalGrams) * 100 : 0;
  return {
    cal: Math.round(cal / s),
    protein: Math.round((protein / s) * 10) / 10,
    fiber: Math.round((fiber / s) * 10) / 10,
    sodium: Math.round(sodium / s),
    carbs: Math.round((carbs / s) * 10) / 10,
    fat: Math.round((fat / s) * 10) / 10,
    gl: Math.round(gl * 10) / 10,
    cal_per_100g: Math.round(calPer100g),
    total_grams: Math.round(gramsPerServing),
    per_serving: true,
    matched,
    total,
  };
}

// ─── HappinessScore (mood) compute ────────────────────────────────────────────

/** One recipe ingredient with an already-resolved gram weight. */
export interface HappinessIngredientInput {
  name: string;
  grams: number;
}

export interface RecipeHappiness extends HappinessScoreResult {
  matched: number; // ingredients matched against USDA
  total: number;   // ingredients considered
}

/** Turn a TEXT[] ingredient list (catalog / community) into gram-resolved inputs. */
export function ingredientsToHappinessInputs(
  ingredients: string[],
): HappinessIngredientInput[] {
  const out: HappinessIngredientInput[] = [];
  for (const raw of ingredients ?? []) {
    const parsed = parseIngredient(raw);
    if (parsed && parsed.grams > 0) out.push({ name: parsed.name, grams: parsed.grams });
  }
  return out;
}

/**
 * Compute the HappinessScore for a recipe. Looks up each ingredient's amino-acid
 * precursors from the USDA cache (fetching + back-filling as needed), derives the
 * per-serving carb/protein context for the carb gate, and runs the scorer.
 */
export async function computeRecipeHappiness(
  items: HappinessIngredientInput[],
  servings: number = 1,
  mood: MoodTarget = "balanced",
): Promise<RecipeHappiness> {
  const ingredients: HappinessIngredient[] = [];
  let carbsTotal = 0;
  let proteinTotal = 0;
  let matched = 0;
  let total = 0;
  for (const it of items) {
    const grams = Number(it.grams);
    if (!it.name || !(grams > 0)) continue;
    total++;
    const n = await lookupIngredient(it.name, { needAmino: true });
    if (!n) continue;
    matched++;
    const factor = grams / 100;
    carbsTotal += n.carbs * factor;
    proteinTotal += n.protein * factor;
    ingredients.push({
      grams,
      tryptophan_mg_per_100g: n.trp,
      tyrosine_mg_per_100g: n.tyr,
      phenylalanine_mg_per_100g: n.phe,
      leucine_mg_per_100g: n.leu,
      isoleucine_mg_per_100g: n.ile,
      valine_mg_per_100g: n.val,
      b6_mg_per_100g: n.b6,
      magnesium_mg_per_100g: n.magnesium,
      ala_mg_per_100g: n.ala,
      epa_mg_per_100g: n.epa,
      dha_mg_per_100g: n.dha,
    });
  }
  const s = Math.max(1, servings || 1);
  const result = scoreHappiness({
    ingredients,
    servings: s,
    serving_carbs_g: carbsTotal / s,
    serving_protein_g: proteinTotal / s,
    mood,
  });
  return { ...result, matched, total };
}
