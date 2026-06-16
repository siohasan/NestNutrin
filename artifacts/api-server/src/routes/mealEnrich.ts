import { Router, type IRouter, type Request, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { generateContentWithTimeout } from "../lib/geminiTimeout";

const router: IRouter = Router();

interface EnrichedIngredient {
  name: string;
  grams: number;
  display_qty: string;
}

interface EnrichResult {
  isComplete: boolean;
  suggestedName: string;
  reason: string;
  ingredients: EnrichedIngredient[];
  steps: string[];
  servings: number;
}

const STAPLES_HINT =
  "Standalone staples that are NOT complete meals on their own: chappathi, chapathi, " +
  "chapati, roti, phulka, naan, paratha (plain), dosa (plain), idli (plain), rice (plain), " +
  "pulao (plain), bread (plain). They need a curry/gravy/dal/sabzi/chutney/sambar/raita " +
  "as a side. Composite names like 'Chappathi & Dal', 'Idli & Sambar', 'Paneer Butter Masala & Roti' " +
  "ARE complete.";

function stripFences(s: string): string {
  return s
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
}

function tryParse(raw: string): EnrichResult | null {
  try {
    const obj = JSON.parse(stripFences(raw)) as Partial<EnrichResult>;
    if (!obj || typeof obj !== "object") return null;
    if (typeof obj.suggestedName !== "string" || !Array.isArray(obj.ingredients)) return null;
    const rawSteps = Array.isArray((obj as { steps?: unknown }).steps)
      ? ((obj as { steps: unknown[] }).steps)
      : [];
    return {
      isComplete: Boolean(obj.isComplete),
      suggestedName: String(obj.suggestedName).trim(),
      reason: String(obj.reason ?? "").trim(),
      servings: Math.max(1, Math.min(20, Number(obj.servings) || 2)),
      ingredients: obj.ingredients
        .filter((i): i is EnrichedIngredient => !!i && typeof i === "object")
        .map((i) => ({
          name: String((i as { name: unknown }).name ?? "").trim(),
          grams: Math.max(0, Number((i as { grams: unknown }).grams) || 0),
          display_qty: String((i as { display_qty: unknown }).display_qty ?? "").trim(),
        }))
        .filter((i) => i.name.length > 0),
      steps: rawSteps
        .map((s) => String(s ?? "").trim())
        .filter((s) => s.length > 0),
    };
  } catch {
    return null;
  }
}

async function callGemini(prompt: string, retry = false): Promise<EnrichResult> {
  const finalPrompt = retry
    ? `Return ONLY raw JSON, no markdown, no backticks. ${prompt}`
    : prompt;
  const response = await generateContentWithTimeout({
    model: "gemini-2.5-flash",
    contents: [{ role: "user", parts: [{ text: finalPrompt }] as never }],
    // gemini-2.5-flash is a "thinking" model: with thinking enabled the
    // reasoning tokens consume the maxOutputTokens budget, leaving an empty
    // or truncated body that fails to parse. Disable thinking and give the
    // JSON response a generous token budget (ingredients + steps).
    config: {
      maxOutputTokens: 8192,
      thinkingConfig: { thinkingBudget: 0 },
      responseMimeType: "application/json",
    },
  });
  const text = (response.text ?? "").trim();
  const parsed = tryParse(text);
  if (parsed) return parsed;
  if (!retry) return callGemini(prompt, true);
  throw new Error("Gemini returned an unparseable response.");
}

router.post(
  "/meals/enrich",
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const _user = (req as AuthenticatedRequest).userId!;
    void _user;
    const body = req.body as {
      mealName?: string;
      course?: string;
      culture?: string;
      diet?: string;
    };
    const mealName = (body.mealName ?? "").trim();
    if (!mealName) {
      res.status(400).json({ error: "mealName is required" });
      return;
    }
    const course = body.course ?? "Lunch";
    const culture = body.culture ?? "Indian";
    const diet = body.diet ?? "Vegetarian";

    const prompt = `You are a meal planner that ensures every dish is a complete, satisfying meal.
${STAPLES_HINT}

Input meal: "${mealName}"
Course: ${course}
Cultural preference: ${culture}
Dietary preference: ${diet}

Task:
1. Decide if "${mealName}" is a complete meal on its own (set isComplete=true if YES).
2. If it is NOT complete (e.g. just chappathi, plain rice, plain dosa), suggest a culturally appropriate combo by pairing it with the most common side (e.g. "Chappathi with Dal Tadka", "Chappathi with Aloo Sabzi", "Dosa with Coconut Chutney & Sambar"). Pick ONE good combo, not many.
3. Provide a realistic ingredient list for 2 servings of the suggested (or original if already complete) meal, with grams and a human display_qty for each item.
4. Provide a short, practical cooking method as 4-8 numbered steps (each step is a single sentence).

Respond as JSON only:
{
  "isComplete": boolean,
  "suggestedName": string,
  "reason": string (1 short sentence),
  "servings": 2,
  "ingredients": [ { "name": string, "grams": number, "display_qty": string } ],
  "steps": [ "step 1 sentence", "step 2 sentence", ... ]
}
No markdown, no backticks.`;

    try {
      const result = await callGemini(prompt);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Enrichment failed";
      res.status(500).json({ error: msg });
    }
  },
);

export default router;
