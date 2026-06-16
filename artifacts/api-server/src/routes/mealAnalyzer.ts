import { Router, type IRouter, type Request, type Response } from "express";
import { requireAuth } from "../middlewares/auth";
import { resolveImageDataUrl } from "../utils/imageInput";
import { generateContentWithTimeout } from "../lib/geminiTimeout";

const router: IRouter = Router();

interface NutritionItem {
  name: string;
  portion: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

interface MealAnalysis {
  dish_name: string;
  emoji: string;
  description: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sugar_g: number;
  sodium_mg: number;
  items: NutritionItem[];
  health_note: string;
}

async function analyzeMealWithGemini(imageDataUrl: string): Promise<MealAnalysis> {
  const base64 = imageDataUrl.replace(/^data:image\/(\w+);base64,/, "");
  const mimeMatch = imageDataUrl.match(/^data:(image\/\w+);base64,/);
  const mimeType = (mimeMatch?.[1] ?? "image/jpeg") as
    | "image/jpeg"
    | "image/png"
    | "image/webp";

  const prompt = `You are an expert nutritionist. Analyze this food/meal photo and respond with ONLY a JSON object — no markdown, no explanation.

If the image does NOT contain food, respond with:
{"error": "No food detected in this image"}

If food is detected, respond with:
{
  "dish_name": "<main dish name, be specific e.g. 'Butter Chicken with Basmati Rice'>",
  "emoji": "<single most relevant food emoji>",
  "description": "<1-2 sentences describing the meal>",
  "calories": <estimated total kcal as integer>,
  "protein_g": <grams as decimal>,
  "carbs_g": <grams as decimal>,
  "fat_g": <grams as decimal>,
  "fiber_g": <grams as decimal>,
  "sugar_g": <grams as decimal>,
  "sodium_mg": <milligrams as integer>,
  "items": [
    {
      "name": "<food item name>",
      "portion": "<e.g. '1 cup', '200g', '2 pieces'>",
      "calories": <kcal>,
      "protein_g": <g>,
      "carbs_g": <g>,
      "fat_g": <g>
    }
  ],
  "health_note": "<one short encouraging or informative sentence about this meal for Indian families>"
}

Rules:
- Estimate based on typical Indian household serving sizes
- Be realistic with calorie counts
- Items array should list each distinct food component visible
- All numeric values must be numbers (not strings)`;

  const response = await generateContentWithTimeout({
    model: "gemini-2.5-flash",
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType, data: base64 } },
          { text: prompt },
        ],
      },
    ],
    config: {
      // Keep 8192 — lowering it risks truncating large meals and gives no
      // latency benefit; the speed win comes from disabling thinking (which is
      // also required so reasoning tokens don't consume the whole allowance).
      maxOutputTokens: 8192,
      responseMimeType: "application/json",
      thinkingConfig: { thinkingBudget: 0 },
    },
  });

  const text = response.text?.trim() ?? "";
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();

  const parsed = safeParseMealJson(cleaned);
  if (parsed.error) throw new Error(parsed.error);
  // Coerce every numeric field so a partial/empty Gemini object can't render
  // as NaN in the frontend nutrition card (Math.round(undefined) = NaN). If the
  // model gave us nothing usable, treat it as a failed analysis.
  const n = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
  const result: MealAnalysis = {
    dish_name: typeof parsed.dish_name === "string" && parsed.dish_name.trim() ? parsed.dish_name : "Meal",
    emoji: typeof parsed.emoji === "string" && parsed.emoji ? parsed.emoji : "🍽️",
    description: typeof parsed.description === "string" ? parsed.description : "",
    calories: n(parsed.calories),
    protein_g: n(parsed.protein_g),
    carbs_g: n(parsed.carbs_g),
    fat_g: n(parsed.fat_g),
    fiber_g: n(parsed.fiber_g),
    sugar_g: n(parsed.sugar_g),
    sodium_mg: n(parsed.sodium_mg),
    items: Array.isArray(parsed.items) ? parsed.items : [],
    health_note: typeof parsed.health_note === "string" ? parsed.health_note : "",
  };
  if (result.calories === 0 && result.items.length === 0) {
    throw new Error("Couldn't read the nutrition from this photo — try a clearer shot.");
  }
  return result;
}

/**
 * Parse the model's JSON output. If the response was truncated mid-string
 * (e.g. token-limit cut-off in the middle of an item name), try a
 * brace-balanced trim that drops the unfinished trailing item so the user
 * still sees results for everything that fit in the response.
 */
function safeParseMealJson(raw: string): Partial<MealAnalysis> & { error?: string } {
  try {
    return JSON.parse(raw) as Partial<MealAnalysis> & { error?: string };
  } catch {
    // fall through to repair
  }

  // Walk the string tracking quote state and brace depth, remembering the
  // last position where we were at depth 0 outside a string. Trim to the
  // last fully-closed object and try again.
  let inStr = false;
  let escape = false;
  let depth = 0;
  let lastGoodEnd = -1;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) lastGoodEnd = i;
    }
  }

  if (lastGoodEnd > 0) {
    try {
      return JSON.parse(raw.slice(0, lastGoodEnd + 1)) as
        Partial<MealAnalysis> & { error?: string };
    } catch {
      // fall through
    }
  }

  // Last resort: try trimming to the last closed item in the items[] array
  // and synthesising a minimal valid object so the user still gets the
  // top-level totals when the items list is what got cut off.
  const itemsStart = raw.indexOf('"items"');
  if (itemsStart > 0) {
    const head = raw.slice(0, itemsStart - 1).replace(/,\s*$/, "");
    const candidate = head + "}";
    try {
      const partial = JSON.parse(candidate) as Partial<MealAnalysis>;
      return { ...partial, items: [] };
    } catch {
      // fall through
    }
  }

  throw new Error(
    "Could not analyze this photo — the response was incomplete. Please try a clearer or simpler photo.",
  );
}

interface ItemEstimate {
  name: string;
  emoji: string;
  kcal: number;
  cost: number;
  note: string;
}

const CURRENCY_LABEL: Record<string, string> = {
  INR: "Indian Rupees (₹)",
  AED: "UAE Dirhams (AED)",
  USD: "US Dollars ($)",
};

/**
 * Estimate calories + cost for a free-text everyday food item the user types
 * (e.g. "tea with sugar", "2 boiled eggs", "handful of almonds"). Returns a
 * single per-person serving estimate so it can be stored as a meal add-on.
 */
async function estimateItemWithGemini(
  description: string,
  currency: string,
): Promise<ItemEstimate> {
  const currencyLabel = CURRENCY_LABEL[currency] ?? CURRENCY_LABEL.INR;
  const prompt = `You are a nutritionist and grocery-cost expert for Indian households. A family member describes one everyday food/drink item they eat as an extra (snack, beverage, fruit, nuts, eggs, biscuits, etc). Estimate it for ONE typical single-person serving exactly as described.

Item described: "${description}"

Respond with ONLY a JSON object — no markdown, no explanation:
{
  "name": "<short clean label, max ~30 chars, include the variation, e.g. 'Tea with sugar', 'Omelette (2 eggs)', 'Almonds (handful)'>",
  "emoji": "<single most relevant food emoji>",
  "kcal": <estimated calories for ONE serving as an integer>,
  "cost": <estimated ingredient cost of ONE serving in ${currencyLabel}, as a number, max 2 decimals>,
  "note": "<very short note, max ~8 words, e.g. 'with milk & 1 tsp sugar'>"
}

Rules:
- Respect the exact variation described (with/without sugar, boiled vs omelette, egg white only, etc).
- Calories and cost must reflect a realistic single serving for an Indian home.
- All numeric values must be numbers, not strings. Never return 0 for a real food item.`;

  const response = await generateContentWithTimeout({
    model: "gemini-2.5-flash",
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    config: { maxOutputTokens: 2048, responseMimeType: "application/json", thinkingConfig: { thinkingBudget: 0 } },
  });

  const text = response.text?.trim() ?? "";
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();

  let parsed: Partial<ItemEstimate> & { error?: string };
  try {
    parsed = JSON.parse(cleaned) as Partial<ItemEstimate> & { error?: string };
  } catch {
    throw new Error("Could not estimate this item — please try rephrasing it.");
  }
  if (parsed.error) throw new Error(parsed.error);

  const name = String(parsed.name ?? description).slice(0, 40).trim();
  const kcal = Math.max(0, Math.round(Number(parsed.kcal) || 0));
  const costRaw = Number(parsed.cost) || 0;
  const cost = Math.max(0, Math.round(costRaw * 100) / 100);
  return {
    name: name || description.slice(0, 40),
    emoji: typeof parsed.emoji === "string" && parsed.emoji ? parsed.emoji : "🍽️",
    kcal,
    cost,
    note: typeof parsed.note === "string" ? parsed.note.slice(0, 60) : "",
  };
}

/**
 * POST /api/meal/estimate-item
 * Estimate kcal + cost for a free-text everyday food/drink item.
 */
router.post(
  "/meal/estimate-item",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const { description, currency } = req.body as {
      description?: string;
      currency?: string;
    };

    if (!description || !description.trim()) {
      res.status(400).json({ error: "description is required" });
      return;
    }

    try {
      const result = await estimateItemWithGemini(
        description.trim().slice(0, 200),
        typeof currency === "string" ? currency.toUpperCase() : "INR",
      );
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: msg });
    }
  },
);

/**
 * POST /api/meal/analyze
 * Analyze a meal photo and return calorie + nutrition breakdown.
 */
router.post(
  "/meal/analyze",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const image_data_url = resolveImageDataUrl(req.body);

    if (!image_data_url) {
      res.status(400).json({ error: "image_base64 is required" });
      return;
    }

    try {
      const result = await analyzeMealWithGemini(image_data_url);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === "No food detected in this image") {
        res.status(422).json({ error: msg });
      } else {
        res.status(500).json({ error: msg });
      }
    }
  },
);

export default router;
