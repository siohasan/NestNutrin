import { generateContentWithTimeout } from "../lib/geminiTimeout";

export type NutritionSource = "openfoodfacts" | "fallback_db" | "ai_estimate" | "unknown";

export interface NutritionPer100g {
  cal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  fiber_per_100g: number;   // grams of dietary fiber per 100g
  sodium_per_100g: number;  // milligrams of sodium per 100g
  source: NutritionSource;
}

// ─── Hardcoded fallback per-100g table ───────────────────────────────────────
// Tuple order: [kcal, protein(g), carbs(g), fat(g), fiber(g), sodium(mg)].
// Order matters — longer/more-specific keys are checked first so
// "basmati rice" wins over "rice", "chilli powder" wins over "chilli".
const FALLBACK: Record<string, [number, number, number, number, number, number]> = {
  // Grains & flours
  rice: [130, 2.7, 28, 0.3, 0.4, 1],
  "basmati rice": [121, 3.5, 25, 0.4, 0.6, 1],
  "brown rice": [123, 2.7, 26, 1, 1.8, 4],
  "white rice": [130, 2.7, 28, 0.3, 0.4, 1],
  flour: [364, 10, 76, 1, 2.7, 2],
  "wheat flour": [340, 13, 72, 2.5, 10.7, 2],
  "all purpose flour": [364, 10, 76, 1, 2.7, 2],
  maida: [364, 10, 76, 1, 2.7, 2],
  "rice flour": [366, 6, 80, 1.4, 2.4, 0],
  besan: [387, 22, 58, 6.7, 11, 64],
  "gram flour": [387, 22, 58, 6.7, 11, 64],
  oats: [389, 17, 66, 7, 10.6, 2],
  semolina: [360, 13, 73, 1, 3.9, 1],
  rava: [360, 13, 73, 1, 3.9, 1],
  sooji: [360, 13, 73, 1, 3.9, 1],
  bread: [265, 9, 49, 3.2, 2.7, 491],
  pasta: [371, 13, 75, 1.5, 3.2, 6],

  // Proteins — meat / poultry
  chicken: [165, 31, 0, 3.6, 0, 74],
  "chicken breast": [165, 31, 0, 3.6, 0, 74],
  "chicken thigh": [209, 26, 0, 11, 0, 86],
  mutton: [294, 25, 0, 21, 0, 72],
  lamb: [294, 25, 0, 21, 0, 72],
  goat: [143, 27, 0, 3, 0, 86],
  beef: [250, 26, 0, 15, 0, 72],
  pork: [242, 27, 0, 14, 0, 62],
  turkey: [189, 29, 0, 7, 0, 103],

  // Proteins — seafood
  fish: [206, 22, 0, 12, 0, 61],
  sardine: [208, 25, 0, 12, 0, 307],
  sardines: [208, 25, 0, 12, 0, 307],
  "sardines (cleaned)": [208, 25, 0, 12, 0, 307],
  mackerel: [205, 19, 0, 14, 0, 90],
  tuna: [144, 30, 0, 1, 0, 39],
  salmon: [208, 20, 0, 13, 0, 59],
  prawn: [99, 24, 0.2, 0.3, 0, 111],
  prawns: [99, 24, 0.2, 0.3, 0, 111],
  shrimp: [99, 24, 0.2, 0.3, 0, 111],
  crab: [97, 19, 0, 1.5, 0, 293],
  squid: [92, 16, 3, 1.4, 0, 44],

  // Eggs & dairy
  egg: [155, 13, 1.1, 11, 0, 124],
  eggs: [155, 13, 1.1, 11, 0, 124],
  milk: [42, 3.4, 5, 1, 0, 44],
  yogurt: [59, 10, 3.6, 0.4, 0, 36],
  curd: [98, 11, 3.4, 4.3, 0, 36],
  paneer: [265, 18, 1.2, 21, 0, 18],
  cheese: [402, 25, 1.3, 33, 0, 621],
  cream: [340, 2, 3, 36, 0, 38],
  butter: [717, 0.9, 0.1, 81, 0, 11],
  ghee: [900, 0, 0, 100, 0, 0],

  // Pulses & legumes
  dal: [116, 9, 20, 0.4, 7.9, 2],
  lentils: [116, 9, 20, 0.4, 7.9, 2],
  "toor dal": [343, 22, 63, 1.5, 15, 30],
  "moong dal": [347, 24, 63, 1.2, 16, 15],
  "masoor dal": [352, 25, 63, 1.1, 11, 7],
  "chana dal": [364, 22, 63, 6, 17, 24],
  chickpeas: [378, 20, 63, 6, 12, 24],
  rajma: [333, 24, 60, 1.5, 15, 12],
  "kidney beans": [333, 24, 60, 1.5, 15, 12],

  // Fats & oils
  oil: [884, 0, 0, 100, 0, 0],
  "coconut oil": [892, 0, 0, 100, 0, 0],
  "mustard oil": [884, 0, 0, 100, 0, 0],
  "olive oil": [884, 0, 0, 100, 0, 0],
  "sesame oil": [884, 0, 0, 100, 0, 0],

  // Vegetables
  onion: [40, 1.1, 9.3, 0.1, 1.7, 4],
  "small onions": [40, 1.1, 9.3, 0.1, 1.7, 4],
  shallots: [72, 2.5, 17, 0.1, 3.2, 12],
  tomato: [18, 0.9, 3.9, 0.2, 1.2, 5],
  potato: [77, 2, 17, 0.1, 2.2, 6],
  carrot: [41, 0.9, 10, 0.2, 2.8, 69],
  cabbage: [25, 1.3, 6, 0.1, 2.5, 18],
  cauliflower: [25, 1.9, 5, 0.3, 2, 30],
  spinach: [23, 2.9, 3.6, 0.4, 2.2, 79],
  brinjal: [25, 1, 6, 0.2, 3, 2],
  eggplant: [25, 1, 6, 0.2, 3, 2],
  okra: [33, 2, 7, 0.2, 3.2, 7],
  capsicum: [20, 0.9, 4.6, 0.2, 1.7, 3],
  "bell pepper": [20, 0.9, 4.6, 0.2, 1.7, 3],
  beans: [31, 1.8, 7, 0.2, 2.7, 6],
  peas: [81, 5.4, 14, 0.4, 5.7, 5],

  // Aromatics, herbs & spices
  ginger: [80, 1.8, 18, 0.8, 2, 13],
  garlic: [149, 6.4, 33, 0.5, 2.1, 17],
  "green chilli": [40, 2, 9, 0.4, 1.5, 7],
  "green chillies": [40, 2, 9, 0.4, 1.5, 7],
  "green chilies": [40, 2, 9, 0.4, 1.5, 7],
  "red chilli": [282, 12, 50, 14, 28, 30],
  "chilli powder": [282, 12, 50, 14, 28, 30],
  "chili powder": [282, 12, 50, 14, 28, 30],
  "kashmiri chili powder": [282, 12, 50, 14, 28, 30],
  "kashmiri chilli powder": [282, 12, 50, 14, 28, 30],
  turmeric: [354, 8, 65, 10, 21, 38],
  cumin: [375, 18, 44, 22, 11, 168],
  "cumin seeds": [375, 18, 44, 22, 11, 168],
  "cumin powder": [375, 18, 44, 22, 11, 168],
  coriander: [298, 12, 55, 18, 42, 35],
  "coriander seeds": [298, 12, 55, 18, 42, 35],
  "coriander powder": [298, 12, 55, 18, 42, 35],
  "coriander leaves": [23, 2.1, 3.7, 0.5, 2.8, 46],
  cilantro: [23, 2.1, 3.7, 0.5, 2.8, 46],
  "mustard seeds": [508, 26, 28, 36, 12, 13],
  mustard: [508, 26, 28, 36, 12, 13],
  fenugreek: [323, 23, 58, 6, 25, 67],
  "fenugreek seeds": [323, 23, 58, 6, 25, 67],
  "fenugreek powder": [323, 23, 58, 6, 25, 67],
  methi: [49, 4.4, 6, 0.9, 1.1, 76],
  fennel: [345, 16, 52, 15, 40, 88],
  "fennel seeds": [345, 16, 52, 15, 40, 88],
  cardamom: [311, 11, 68, 7, 28, 18],
  cinnamon: [247, 4, 81, 1.2, 53, 10],
  cloves: [274, 6, 66, 13, 34, 277],
  "bay leaf": [313, 8, 75, 8, 26, 23],
  asafoetida: [297, 4, 68, 1, 4, 50],
  hing: [297, 4, 68, 1, 4, 50],
  peppercorns: [251, 10, 64, 3.3, 25, 20],
  "black pepper": [251, 10, 64, 3.3, 25, 20],
  "white pepper": [296, 10, 69, 2, 26, 5],
  pepper: [251, 10, 64, 3.3, 25, 20],
  "curry leaves": [108, 6, 19, 1, 6, 50],
  "curry powder": [325, 13, 56, 14, 33, 52],
  "garam masala": [379, 14, 50, 15, 25, 80],
  "rasam powder": [350, 14, 55, 12, 25, 300],
  "sambar powder": [350, 14, 55, 12, 25, 300],

  // Sour / souring agents
  tamarind: [239, 2.8, 63, 0.6, 5.1, 28],
  "tamarind paste: ": [239, 2.8, 63, 0.6, 5.1, 28],
  "lemon juice": [22, 0.4, 7, 0.2, 0.3, 1],
  "lime juice": [25, 0.4, 8, 0.1, 0.4, 1],
  vinegar: [21, 0, 0.9, 0, 0, 5],
  "kokum": [200, 2, 50, 1, 5, 30],

  // Sweeteners
  sugar: [387, 0, 100, 0, 0, 1],
  jaggery: [383, 0.4, 98, 0.1, 0, 30],
  honey: [304, 0.3, 82, 0, 0.2, 4],

  // Nuts & seeds
  cashew: [553, 18, 30, 44, 3.3, 12],
  almond: [579, 21, 22, 50, 12.5, 1],
  peanut: [567, 26, 16, 49, 8.5, 18],
  walnut: [654, 15, 14, 65, 6.7, 2],
  "sesame seeds": [573, 18, 23, 50, 11.8, 11],

  // Coconut
  coconut: [354, 3.3, 15, 33, 9, 20],
  "grated coconut": [354, 3.3, 15, 33, 9, 20],
  "coconut milk": [230, 2.3, 6, 24, 2.2, 15],
  "coconut cream": [330, 3.6, 6, 35, 2.2, 4],

  // Zero-calorie / negligible (salt is the main dietary sodium source)
  water: [0, 0, 0, 0, 0, 0],
  salt: [0, 0, 0, 0, 0, 38758],
  "rock salt": [0, 0, 0, 0, 0, 38758],
  "sea salt": [0, 0, 0, 0, 0, 38758],
  "to taste": [0, 0, 0, 0, 0, 0],
  ice: [0, 0, 0, 0, 0, 0],

  // Catch-all
  spices: [250, 10, 50, 8, 15, 50],
};

// Sorted longest-first so multi-word keys win the substring match.
const FALLBACK_KEYS = Object.keys(FALLBACK).sort((a, b) => b.length - a.length);

function key(name: string): string {
  return name.toLowerCase().trim();
}

// ─── Open Food Facts ────────────────────────────────────────────────────────
async function lookupOFF(name: string): Promise<NutritionPer100g | null> {
  try {
    const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
      name,
    )}&search_simple=1&action=process&json=1&page_size=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { products?: Array<{ nutriments?: Record<string, unknown> }> };
    const n = data.products?.[0]?.nutriments;
    if (!n) return null;
    const cal = Number(n["energy-kcal_100g"] ?? n["energy-kcal"] ?? 0);
    const protein = Number(n["proteins_100g"] ?? 0);
    const carbs = Number(n["carbohydrates_100g"] ?? 0);
    const fat = Number(n["fat_100g"] ?? 0);
    const fiber = Number(n["fiber_100g"] ?? 0);
    // OFF reports sodium in grams/100g; convert to mg. Fall back to salt
    // (salt = sodium × 2.5) when sodium is absent.
    const sodiumG = Number(n["sodium_100g"] ?? 0);
    const saltG = Number(n["salt_100g"] ?? 0);
    const sodiumMg =
      Number.isFinite(sodiumG) && sodiumG > 0
        ? sodiumG * 1000
        : Number.isFinite(saltG) && saltG > 0
          ? (saltG / 2.5) * 1000
          : 0;
    if (!Number.isFinite(cal) || cal <= 0) return null;
    return {
      cal_per_100g: cal,
      protein_per_100g: Number.isFinite(protein) ? protein : 0,
      carbs_per_100g: Number.isFinite(carbs) ? carbs : 0,
      fat_per_100g: Number.isFinite(fat) ? fat : 0,
      fiber_per_100g: Number.isFinite(fiber) && fiber > 0 ? fiber : 0,
      sodium_per_100g: Number.isFinite(sodiumMg) && sodiumMg > 0 ? sodiumMg : 0,
      source: "openfoodfacts",
    };
  } catch {
    return null;
  }
}

export function lookupFallback(name: string): NutritionPer100g | null {
  const k = key(name);
  // Direct match, then longest-first substring match so e.g. "basmati rice"
  // beats "rice", and "kashmiri chili powder" beats "chili powder" beats "chilli".
  let row = FALLBACK[k];
  if (!row) {
    for (const fk of FALLBACK_KEYS) {
      if (k.includes(fk)) {
        row = FALLBACK[fk];
        break;
      }
    }
  }
  if (!row) return null;
  return {
    cal_per_100g: row[0],
    protein_per_100g: row[1],
    carbs_per_100g: row[2],
    fat_per_100g: row[3],
    fiber_per_100g: row[4],
    sodium_per_100g: row[5],
    source: "fallback_db",
  };
}

async function lookupAI(name: string): Promise<NutritionPer100g | null> {
  try {
    const prompt = `Estimate per-100g nutrition for "${name}" as a typical raw ingredient. fiber is grams, sodium is milligrams. Reply ONLY with JSON: {"cal":number,"protein":number,"carbs":number,"fat":number,"fiber":number,"sodium":number}. No markdown.`;
    const response = await generateContentWithTimeout({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { maxOutputTokens: 256, responseMimeType: "application/json" },
    }, 12_000);
    const txt = (response.text ?? "").trim().replace(/^```json\s*|```$/g, "");
    const obj = JSON.parse(txt) as {
      cal?: number; protein?: number; carbs?: number; fat?: number; fiber?: number; sodium?: number;
    };
    const cal = Number(obj.cal);
    if (!Number.isFinite(cal) || cal < 0) return null;
    return {
      cal_per_100g: cal,
      protein_per_100g: Number(obj.protein) || 0,
      carbs_per_100g: Number(obj.carbs) || 0,
      fat_per_100g: Number(obj.fat) || 0,
      fiber_per_100g: Math.max(0, Number(obj.fiber) || 0),
      sodium_per_100g: Math.max(0, Number(obj.sodium) || 0),
      source: "ai_estimate",
    };
  } catch {
    return null;
  }
}

// Priority: curated fallback → Gemini AI → Open Food Facts.
// Rationale: OFF is a branded barcode database and very often returns a
// random low-calorie product (e.g. a sauce or beverage) for generic raw
// ingredient names like "sardines" or "chili powder", which trashes the
// recipe's macro totals. The curated fallback table covers most common
// cooking ingredients; AI handles the long tail competently for raw
// ingredients; OFF is the last resort and only accepted when the result
// looks plausible (cal >= 10 kcal/100g, since most raw ingredients aren't
// water).
export async function lookupNutrition(name: string): Promise<NutritionPer100g> {
  const fb = lookupFallback(name);
  if (fb) return fb;
  const ai = await lookupAI(name);
  if (ai) return ai;
  const off = await lookupOFF(name);
  if (off && off.cal_per_100g >= 10) return off;
  return {
    cal_per_100g: 0,
    protein_per_100g: 0,
    carbs_per_100g: 0,
    fat_per_100g: 0,
    fiber_per_100g: 0,
    sodium_per_100g: 0,
    source: "unknown",
  };
}
