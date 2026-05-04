import { Router, type IRouter, type Request, type Response } from "express";
import { requireAuth } from "../middlewares/auth";
import { ai } from "@workspace/integrations-gemini-ai";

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

  const response = await ai.models.generateContent({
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
    config: { maxOutputTokens: 2048 },
  });

  const text = response.text?.trim() ?? "";
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();

  const parsed = JSON.parse(cleaned) as MealAnalysis & { error?: string };
  if (parsed.error) throw new Error(parsed.error);
  return parsed;
}

/**
 * POST /api/meal/analyze
 * Analyze a meal photo and return calorie + nutrition breakdown.
 */
router.post(
  "/meal/analyze",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const { image_data_url } = req.body as { image_data_url?: string };

    if (!image_data_url) {
      res.status(400).json({ error: "image_data_url is required" });
      return;
    }

    if (!image_data_url.startsWith("data:image/")) {
      res.status(400).json({ error: "image_data_url must be a base64 data URL" });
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
