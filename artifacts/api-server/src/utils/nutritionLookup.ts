import { ai } from "@workspace/integrations-gemini-ai";

export type NutritionSource = "openfoodfacts" | "fallback_db" | "ai_estimate" | "unknown";

export interface NutritionPer100g {
  cal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  source: NutritionSource;
}

// ─── Hardcoded fallback per-100g table (kcal, p, c, f) ───────────────────────
const FALLBACK: Record<string, [number, number, number, number]> = {
  rice: [130, 2.7, 28, 0.3],
  "basmati rice": [121, 3.5, 25, 0.4],
  chicken: [165, 31, 0, 3.6],
  onion: [40, 1.1, 9.3, 0.1],
  tomato: [18, 0.9, 3.9, 0.2],
  potato: [77, 2, 17, 0.1],
  yogurt: [59, 10, 3.6, 0.4],
  ghee: [900, 0, 0, 100],
  oil: [884, 0, 0, 100],
  butter: [717, 0.9, 0.1, 81],
  milk: [42, 3.4, 5, 1],
  egg: [155, 13, 1.1, 11],
  eggs: [155, 13, 1.1, 11],
  paneer: [265, 18, 1.2, 21],
  dal: [116, 9, 20, 0.4],
  flour: [364, 10, 76, 1],
  sugar: [387, 0, 100, 0],
  spices: [250, 10, 50, 8],
  ginger: [80, 1.8, 18, 0.8],
  garlic: [149, 6.4, 33, 0.5],
  turmeric: [354, 8, 65, 10],
  cumin: [375, 18, 44, 22],
  "chilli powder": [282, 12, 50, 14],
  coriander: [23, 2.1, 3.7, 0.5],
  "green chilli": [40, 2, 9, 0.4],
  coconut: [354, 3.3, 15, 33],
};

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
    if (!Number.isFinite(cal) || cal <= 0) return null;
    return {
      cal_per_100g: cal,
      protein_per_100g: Number.isFinite(protein) ? protein : 0,
      carbs_per_100g: Number.isFinite(carbs) ? carbs : 0,
      fat_per_100g: Number.isFinite(fat) ? fat : 0,
      source: "openfoodfacts",
    };
  } catch {
    return null;
  }
}

function lookupFallback(name: string): NutritionPer100g | null {
  const k = key(name);
  // Direct match, then substring match (e.g. "basmati rice" matches "Basmati rice extra long")
  let row = FALLBACK[k];
  if (!row) {
    for (const fk of Object.keys(FALLBACK)) {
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
    source: "fallback_db",
  };
}

async function lookupAI(name: string): Promise<NutritionPer100g | null> {
  try {
    const prompt = `Estimate per-100g nutrition for "${name}" as a typical raw ingredient. Reply ONLY with JSON: {"cal":number,"protein":number,"carbs":number,"fat":number}. No markdown.`;
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { maxOutputTokens: 256, responseMimeType: "application/json" },
    });
    const txt = (response.text ?? "").trim().replace(/^```json\s*|```$/g, "");
    const obj = JSON.parse(txt) as { cal?: number; protein?: number; carbs?: number; fat?: number };
    const cal = Number(obj.cal);
    if (!Number.isFinite(cal) || cal < 0) return null;
    return {
      cal_per_100g: cal,
      protein_per_100g: Number(obj.protein) || 0,
      carbs_per_100g: Number(obj.carbs) || 0,
      fat_per_100g: Number(obj.fat) || 0,
      source: "ai_estimate",
    };
  } catch {
    return null;
  }
}

export async function lookupNutrition(name: string): Promise<NutritionPer100g> {
  return (
    (await lookupOFF(name)) ||
    lookupFallback(name) ||
    (await lookupAI(name)) || {
      cal_per_100g: 0,
      protein_per_100g: 0,
      carbs_per_100g: 0,
      fat_per_100g: 0,
      source: "unknown",
    }
  );
}
