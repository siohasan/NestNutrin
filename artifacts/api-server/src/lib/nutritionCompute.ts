import { supabaseAdmin } from "./supabase";
import { resolveGI, aliasQuery } from "./glycemicIndex";
import { lookupIfct } from "./ifctLookup";
import { generateContentWithTimeout } from "./geminiTimeout";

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
  // ─── Nutrition Pulse micronutrients — MILLIGRAMS per 100g ───────────────────
  // (fiber + magnesium above are reused; only these four are new columns.)
  calcium: number;    // calcium
  iron: number;       // iron
  zinc: number;       // zinc
  vitc: number;       // vitamin C
  // ─── Antioxidants ───────────────────────────────────────────────────────────
  vite: number;       // vitamin E, mg/100g
  vita: number;       // vitamin A (RAE), MICROGRAMS/100g
  selenium: number;   // selenium, MICROGRAMS/100g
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
  // Nutrition Pulse micros (mg per 100g) — added by nutrition_pulse_migration.sql
  calcium_mg_per_100g: number | null;
  iron_mg_per_100g: number | null;
  zinc_mg_per_100g: number | null;
  vitc_mg_per_100g: number | null;
  // Antioxidants — added by antioxidants_migration.sql (vita/selenium in µg).
  vite_mg_per_100g: number | null;
  vita_ug_per_100g: number | null;
  selenium_ug_per_100g: number | null;
}

const memCache = new Map<string, FoodNutrients | null>();
// Keys whose cached entry includes the happiness precursors. A row cached before
// the happiness migration has these columns NULL, so it must be re-fetched the
// first time amino data is actually needed.
const aminoLoaded = new Set<string>();
// Same idea for the Nutrition Pulse micros (calcium/iron/zinc/vitc): a row cached
// before nutrition_pulse_migration.sql has them NULL and must be re-fetched the
// first time micro data is needed.
const microLoaded = new Set<string>();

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
    calcium: Number(d.calcium_mg_per_100g ?? 0),
    iron: Number(d.iron_mg_per_100g ?? 0),
    zinc: Number(d.zinc_mg_per_100g ?? 0),
    vitc: Number(d.vitc_mg_per_100g ?? 0),
    vite: Number(d.vite_mg_per_100g ?? 0),
    vita: Number(d.vita_ug_per_100g ?? 0),
    selenium: Number(d.selenium_ug_per_100g ?? 0),
  };
}

// Adapt an IFCT food's nutrient block to the in-app FoodNutrients shape. IFCT
// already stores everything in the right units (kcal/g/mg; amino acids converted
// to mg/100g food); only the omega-3 fatty acids are absent (IFCT doesn't
// tabulate them) and come through as 0.
function ifctToFoodNutrients(n: Record<string, number>): FoodNutrients {
  return {
    kcal: n.kcal ?? 0, protein: n.protein ?? 0, fiber: n.fiber ?? 0, sodium: n.sodium ?? 0,
    carbs: n.carbs ?? 0, fat: n.fat ?? 0,
    trp: n.trp ?? 0, tyr: n.tyr ?? 0, phe: n.phe ?? 0, leu: n.leu ?? 0, ile: n.ile ?? 0, val: n.val ?? 0,
    b6: n.b6 ?? 0, magnesium: n.magnesium ?? 0, ala: n.ala ?? 0, epa: n.epa ?? 0, dha: n.dha ?? 0,
    calcium: n.calcium ?? 0, iron: n.iron ?? 0, zinc: n.zinc ?? 0, vitc: n.vitc ?? 0,
    vite: n.vite ?? 0, vita: n.vita ?? 0, selenium: n.selenium ?? 0,
  };
}

/** True when the cache row was written with the happiness precursor columns. */
function hasAminoColumns(d: CacheRow): boolean {
  return d.tryptophan_mg_per_100g != null;
}

/** True when the cache row was written with the Nutrition Pulse micro columns. */
function hasMicroColumns(d: CacheRow): boolean {
  return d.calcium_mg_per_100g != null;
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
  // Nutrition Pulse micro columns added by nutrition_pulse_migration.sql. Kept
  // in the optional block so an unapplied migration degrades the same way amino
  // does — retry with macros only, micros backfill once migrated.
  const micros = {
    calcium_mg_per_100g: nutrients?.calcium ?? null,
    iron_mg_per_100g: nutrients?.iron ?? null,
    zinc_mg_per_100g: nutrients?.zinc ?? null,
    vitc_mg_per_100g: nutrients?.vitc ?? null,
  };
  // Antioxidant columns added by antioxidants_migration.sql (vita/selenium µg).
  const antiox = {
    vite_mg_per_100g: nutrients?.vite ?? null,
    vita_ug_per_100g: nutrients?.vita ?? null,
    selenium_ug_per_100g: nutrients?.selenium ?? null,
  };

  const { error } = await supabaseAdmin
    .from("food_nutrition_cache")
    .upsert({ ...base, ...amino, ...micros, ...antiox }, { onConflict: "ingredient_key" });

  // If a migration (happiness/pulse/antioxidants) hasn't been applied yet, the
  // extra columns don't exist and PostgREST rejects the write. Retry without the
  // newest (antioxidant) block first so amino/micros still persist, then fall
  // back to macros only. Missing values backfill once migrated.
  if (error && isUnknownColumnError(error)) {
    const retry = await supabaseAdmin
      .from("food_nutrition_cache")
      .upsert({ ...base, ...amino, ...micros }, { onConflict: "ingredient_key" });
    if (retry.error && isUnknownColumnError(retry.error)) {
      await supabaseAdmin
        .from("food_nutrition_cache")
        .upsert(base, { onConflict: "ingredient_key" });
    }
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
  // Timeout so one slow USDA call can't blow the batch's serverless time budget
  // (the compute loop only checks its deadline between recipes, not mid-lookup).
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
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
    // Nutrition Pulse micros — USDA reports these in mg/100g already, no ×1000.
    calcium: findNutrient([1087], ["301"]),
    iron: findNutrient([1089], ["303"]),
    zinc: findNutrient([1095], ["309"]),
    vitc: findNutrient([1162], ["401"]),
    // Antioxidants. Vitamin E (mg α-toc), Vitamin A RAE (µg), Selenium (µg).
    vite: findNutrient([1109], ["323"]),
    vita: findNutrient([1106], ["320"]),
    selenium: findNutrient([1103], ["317"]),
  };

  return { fdcId: food.fdcId, description: food.description, nutrients };
}

export interface LookupOpts {
  needAmino?: boolean;
  needMicros?: boolean;
}

/** A cached entry is sufficient only if every requested extra has been loaded. */
function cacheSatisfies(key: string, opts: LookupOpts): boolean {
  if (opts.needAmino && !aminoLoaded.has(key)) return false;
  if (opts.needMicros && !microLoaded.has(key)) return false;
  return true;
}

export async function lookupIngredient(
  name: string,
  opts: LookupOpts = {},
): Promise<FoodNutrients | null> {
  // Indian ingredients (idli batter, toor dal, paneer…) rarely match a raw USDA
  // search. When an alias exists we (a) query USDA with the mapped term and
  // (b) cache under a distinct key so previously-cached "not found"/wrong rows
  // for the colloquial name don't block the improved lookup.
  const alias = aliasQuery(name);
  const key = alias ? `gi:${cacheKey(alias)}` : cacheKey(name);
  const usdaQuery = alias ?? key;
  if (!key) return null;

  // ── IFCT 2017 is the PRIMARY source ──────────────────────────────────────
  // If the food is in the Indian Food Composition Tables, use its authoritative
  // numbers and skip USDA entirely (USDA is only the fallback for foods absent
  // from IFCT). The match is an in-memory lookup (no network) and provides every
  // amino + micro field, so it always satisfies the caller's data needs. We
  // memoise into memCache so this key resolves instantly thereafter; IFCT is not
  // written to the Supabase USDA cache, so changing the matcher can't leave
  // stale rows behind.
  const ifct = lookupIfct(name);
  if (ifct) {
    const n = ifctToFoodNutrients(ifct.n);
    memCache.set(key, n);
    aminoLoaded.add(key);
    microLoaded.add(key);
    return n;
  }

  if (memCache.has(key)) {
    const m = memCache.get(key) ?? null;
    // Reuse in-memory entry unless the caller needs extra data it doesn't have.
    if (m === null || cacheSatisfies(key, opts)) return m;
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
      if (hasMicroColumns(row)) microLoaded.add(key);
      if (cacheSatisfies(key, opts)) return n;
      // extra data needed but missing from this row → fall through to USDA.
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
    // discard a successful USDA fetch (keeps compute paths working). A USDA
    // fetch returns every field, so both amino and micro data are now loaded.
    memCache.set(key, result.nutrients);
    aminoLoaded.add(key);
    microLoaded.add(key);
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
 * Estimated daily energy needs (kcal) for infants and children by age & sex.
 * USDA Dietary Guidelines "moderately active" EER reference values — identical
 * to pediatricCalories() on the frontend. Mifflin–St Jeor is adult-only, so
 * under-18s must use these instead of the 2000 kcal adult fallback.
 */
function tdeePediatricCalories(age: number, gender: string): number {
  const isFemale = gender.toLowerCase() === "female";
  const yr = Math.max(0, Math.floor(age)); // bucket fractional ages (e.g. 1.5 → 1)
  if (yr < 1) return 650;
  if (yr === 1) return 900;
  const male: Record<number, number> = {
    2: 1000, 3: 1200, 4: 1400, 5: 1400, 6: 1600, 7: 1600, 8: 1600, 9: 1800,
    10: 1800, 11: 2000, 12: 2200, 13: 2200, 14: 2400, 15: 2600, 16: 2800, 17: 2800,
  };
  const female: Record<number, number> = {
    2: 1000, 3: 1200, 4: 1200, 5: 1200, 6: 1400, 7: 1500, 8: 1500, 9: 1600,
    10: 1600, 11: 1800, 12: 1800, 13: 2000, 14: 2000, 15: 2000, 16: 2000, 17: 2000,
  };
  const table = isFemale ? female : male;
  return table[yr] ?? (isFemale ? 2000 : 2400);
}

/**
 * TDEE for a single household member.
 * Identical to calculateTDEE() in kitchen-master/src/lib/nutrition.ts — no clamping.
 */
export function calculateMemberTDEE(m: HouseholdMemberTDEE): number {
  const age = m.age || 0;
  const gender = m.gender || "male";

  let tdee: number;
  if (age < 18) {
    tdee = tdeePediatricCalories(age, gender);
  } else {
    const bmr = tdeeCalcBMR(m.weight_kg || 0, m.height_cm || 0, age, gender);
    if (bmr === 0) return 2000;
    tdee = Math.round(bmr * 1.4);
  }

  // Goal & condition adjustments apply only from age 13 up (teens + adults).
  if (age >= 13) {
    const goal = (m.health_goal || "").toLowerCase();
    if (goal === "weightloss" || goal === "weight loss") tdee -= 300;
    if (goal === "musclegain" || goal === "muscle gain") tdee += 300;
    const conds = (m.health_conditions || []).map((c) => c.toLowerCase());
    if (conds.includes("diabetic") || conds.includes("diabetes")) tdee -= 200;
  }
  return tdee;
}

/** Sum TDEE across all household members; defaults to 2000 when empty. */
export function calcFamilyTDEE(members: HouseholdMemberTDEE[]): number {
  if (!members.length) return 2000;
  return members.reduce((sum, m) => sum + calculateMemberTDEE(m), 0);
}

// ─── Nutrition Pulse — ICMR-NIN 2020 RDA tables ───────────────────────────────
// Daily Recommended Dietary Allowances for the six grocery-driven micronutrients,
// by age band × sex, from ICMR-NIN 2020 (RDA where defined, AI for infants).
// Iron, zinc and magnesium diverge by sex from age 10; calcium and vitamin C do
// not; fiber is energy-scaled (ICMR: ~40 g per 2000 kcal for adults). Family
// target = Σ members, exactly like family TDEE. Values are mg/day except fiber
// (g/day). Tune here if ICMR revises the tables.

export type PulseNutrientKey =
  | "calcium" | "iron" | "fiber" | "zinc" | "magnesium" | "vitc"
  | "omega3" | "vite" | "vita" | "selenium";

export interface PulseNutrientMeta {
  key: PulseNutrientKey;
  label: string;
  unit: "mg" | "g" | "ug";
}

export const PULSE_NUTRIENTS: PulseNutrientMeta[] = [
  { key: "calcium",   label: "Calcium",   unit: "mg" },
  { key: "iron",      label: "Iron",      unit: "mg" },
  { key: "fiber",     label: "Fiber",     unit: "g" },
  { key: "zinc",      label: "Zinc",      unit: "mg" },
  { key: "magnesium", label: "Magnesium", unit: "mg" },
  { key: "vitc",      label: "Vitamin C", unit: "mg" },
  // Healthy fats + antioxidants. Omega-3 (ALA+EPA+DHA) is sourced from USDA for
  // IFCT foods (IFCT doesn't tabulate fatty-acid fractions); vitamin E / A /
  // selenium come from IFCT (vitamin A as RAE, incl. plant carotene, via USDA).
  { key: "omega3",    label: "Omega-3",   unit: "g" },
  { key: "vite",      label: "Vitamin E", unit: "mg" },
  { key: "vita",      label: "Vitamin A", unit: "ug" },
  { key: "selenium",  label: "Selenium",  unit: "ug" },
];

/** Lower edge of the age band an age falls into. */
function ageBand(age: number): number {
  const a = Math.max(0, Math.floor(age));
  if (a < 1) return 0;
  if (a <= 3) return 1;
  if (a <= 6) return 4;
  if (a <= 9) return 7;
  if (a <= 12) return 10;
  if (a <= 15) return 13;
  if (a <= 17) return 16;
  return 18;
}

// [band0, 1, 4, 7, 10, 13, 16, 18+]. When a nutrient diverges by sex, the entry
// is [male, female]; a plain number applies to both.
type RdaCell = number | [number, number];
const RDA: Record<PulseNutrientKey, Record<number, RdaCell>> = {
  calcium:   { 0: 300, 1: 500, 4: 550, 7: 650, 10: 850, 13: 1000, 16: 1050, 18: 1000 },
  iron:      { 0: 5,   1: 8,   4: 11,  7: 15,  10: [16, 28], 13: [22, 30], 16: [26, 32], 18: [19, 29] },
  fiber:     { 0: 15,  1: 15,  4: 20,  7: 25,  10: 30, 13: [40, 35], 16: [40, 35], 18: [40, 30] },
  zinc:      { 0: 3,   1: 3.3, 4: 4.5, 7: 5.9, 10: 8.5, 13: [14.3, 12.8], 16: [17.6, 14.2], 18: [17, 13] },
  magnesium: { 0: 75,  1: 90,  4: 125, 7: 175, 10: 240, 13: [345, 340], 16: [440, 380], 18: [440, 370] },
  vitc:      { 0: 25,  1: 30,  4: 35,  7: 45,  10: 55, 13: 70, 16: 85, 18: 80 },
  // Omega-3 total n-3 (g/day, AI-style — ICMR sets it via fat ratios, not a
  // single RDA; these are reasonable adequate-intake targets), Vitamin E
  // (mg α-TE/day), Vitamin A (µg RAE/day), Selenium (µg/day) — ICMR-NIN 2020.
  omega3:    { 0: 0.5, 1: 0.7, 4: 0.9, 7: 1.0, 10: 1.2, 13: 1.3, 16: 1.6, 18: [1.6, 1.1] },
  vite:      { 0: 4,   1: 5,   4: 6,   7: 7,   10: 8,   13: 10, 16: 10, 18: [10, 8] },
  vita:      { 0: 350, 1: 390, 4: 510, 7: 630, 10: 600, 13: [750, 640], 16: [900, 860], 18: [1000, 840] },
  selenium:  { 0: 15,  1: 17,  4: 22,  7: 30,  10: 35,  13: 40, 16: 45, 18: 40 },
};

export type PulseTargets = Record<PulseNutrientKey, number>;

/** Daily RDA for one member across the six Nutrition Pulse nutrients. */
export function calcMemberRDA(m: { age?: number | null; gender?: string | null }): PulseTargets {
  const band = ageBand(m.age || 0);
  const isFemale = (m.gender || "male").toLowerCase() === "female";
  const out = {} as PulseTargets;
  for (const { key } of PULSE_NUTRIENTS) {
    const cell = RDA[key][band];
    out[key] = Array.isArray(cell) ? (isFemale ? cell[1] : cell[0]) : cell;
  }
  return out;
}

/** Sum daily RDA across all household members → the family daily target. */
export function calcFamilyRDA(
  members: Array<{ age?: number | null; gender?: string | null }>,
): PulseTargets {
  // Zero every nutrient up front (derived from PULSE_NUTRIENTS, not a hardcoded
  // list) so newly-added nutrients accumulate instead of starting undefined.
  const total = Object.fromEntries(
    PULSE_NUTRIENTS.map((n) => [n.key, 0]),
  ) as PulseTargets;
  for (const m of members) {
    const r = calcMemberRDA(m);
    for (const { key } of PULSE_NUTRIENTS) total[key] += r[key];
  }
  return total;
}

// ICMR-NIN 2020 protein RDA (g/day) by age band × sex — used for the secondary
// macro context (Calories / Protein / Fat) shown alongside the six micros.
const PROTEIN_RDA: Record<number, RdaCell> = {
  0: 10, 1: 12.5, 4: 16, 7: 23, 10: [32, 33], 13: [45, 43], 16: [55, 46], 18: [54, 46],
};

/** Daily protein RDA (g) for one member. */
export function calcMemberProteinRDA(m: { age?: number | null; gender?: string | null }): number {
  const c = PROTEIN_RDA[ageBand(m.age || 0)];
  const isFemale = (m.gender || "male").toLowerCase() === "female";
  return Array.isArray(c) ? (isFemale ? c[1] : c[0]) : c;
}

/** Sum daily protein RDA (g) across the household. */
export function calcFamilyProteinRDA(
  members: Array<{ age?: number | null; gender?: string | null }>,
): number {
  return members.reduce((s, m) => s + calcMemberProteinRDA(m), 0);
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
  servings: number | null = null,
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
  // Servings: use the recipe's count, or ESTIMATE from total weight
  // (~350g/serving) when missing. Otherwise null/0 servings makes the WHOLE
  // recipe's nutrition show as one (huge) serving — e.g. 3,000+ kcal "per serving".
  const s = servings && servings > 0
    ? servings
    : Math.max(1, Math.round(totalGrams / 350));
  const gramsPerServing = totalGrams / s;
  const gl = glTotal / s;
  // kcal per 100g: (total cal / total grams) * 100. Independent of servings.
  const calPer100g = totalGrams > 0 ? (cal / totalGrams) * 100 : 0;
  // Salt is usually listed "to taste" with no quantity, so it barely registers
  // and savory dishes read as near-0 sodium (→ a misleading 10/10 sodium score).
  // When salt IS listed, enforce a realistic per-serving floor (~500mg).
  const listsSalt = ingredients.some((i) => /\bsalt\b/i.test(i || ""));
  const sodiumPerServing = sodium / s;
  const finalSodium = listsSalt ? Math.max(sodiumPerServing, 500) : sodiumPerServing;
  return {
    cal: Math.round(cal / s),
    protein: Math.round((protein / s) * 10) / 10,
    fiber: Math.round((fiber / s) * 10) / 10,
    sodium: Math.round(finalSodium),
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


/**
 * Fallback nutrition estimate for a recipe whose ingredients couldn't be
 * parsed/matched (computeRecipeNutrition returned matched=0 / cal=0), or which
 * has no ingredient list at all. Estimates typical per-100g values from the
 * dish name via Gemini, then derives per-serving figures. Returns null if the
 * model can't produce a usable number. Keeps the same RecipeNutrition shape.
 */
export async function estimateRecipeNutritionByName(
  name: string,
  context?: string,
): Promise<RecipeNutrition | null> {
  const dish = (name || "").trim();
  if (dish.length < 2) return null;
  const prompt = `You are a nutritionist. Estimate the typical nutrition of this cooked dish PER 100g.
Dish: "${dish}"${context ? ` (${context})` : ""}.
Respond with ONLY a JSON object, numbers only (no text, no units):
{"cal_per_100g": <integer kcal>, "protein": <g per 100g>, "carbs": <g per 100g>, "fat": <g per 100g>, "fiber": <g per 100g>, "sodium": <mg per 100g>, "serving_g": <typical grams in one serving>}
Be realistic for home-cooked Indian food. Never return 0 for a real dish.`;
  try {
    const res = await generateContentWithTimeout({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        maxOutputTokens: 512,
        responseMimeType: "application/json",
        thinkingConfig: { thinkingBudget: 0 },
      },
    }, 12_000);
    const text = (res.text ?? "")
      .trim()
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```\s*$/, "")
      .trim();
    const p = JSON.parse(text) as Record<string, unknown>;
    const num = (v: unknown): number => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };
    const cal100 = num(p.cal_per_100g);
    if (cal100 <= 0) return null;
    const prot100 = num(p.protein);
    const carb100 = num(p.carbs);
    const fat100 = num(p.fat);
    const fib100 = num(p.fiber);
    const sod100 = num(p.sodium);
    const servingG = Math.min(1500, Math.max(50, num(p.serving_g) || 200));
    const f = servingG / 100;
    const carbsServ = carb100 * f;
    return {
      cal: Math.round(cal100 * f),
      protein: Math.round(prot100 * f * 10) / 10,
      fiber: Math.round(fib100 * f * 10) / 10,
      sodium: Math.round(sod100 * f),
      carbs: Math.round(carbsServ * 10) / 10,
      fat: Math.round(fat100 * f * 10) / 10,
      // Medium-GI estimate (GI≈50) since we have no per-ingredient breakdown.
      gl: Math.round(carbsServ * 0.5 * 10) / 10,
      cal_per_100g: Math.round(cal100),
      total_grams: Math.round(servingG),
      per_serving: true,
      matched: 0,
      total: 0,
    };
  } catch {
    return null;
  }
}
