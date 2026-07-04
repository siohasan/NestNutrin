import { generateContentWithTimeout } from "../lib/geminiTimeout";

/**
 * Semantic matcher between a generated grocery list and the user's kitchen
 * stock. Plain string/canonical-name comparison misses cases where the same
 * ingredient is stored under a brand name, a regional name, or a generic
 * synonym (e.g. kitchen "Aashirvaad Atta" vs grocery "Wheat Flour",
 * "Sooji"/"Rava" vs "Semolina", "Curd" vs "Yogurt"). We ask Gemini to map each
 * unmatched kitchen item to the grocery ingredient it actually satisfies.
 *
 * Returns a Map keyed by the lower-cased, trimmed kitchen item name → the exact
 * grocery name it matches (one of `groceryNames`). Kitchen items with no
 * confident match are simply absent from the map. All failures are swallowed by
 * the caller so matching degrades gracefully to exact name comparison.
 */

function stripFences(s: string): string {
  return s
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
}

interface RawMatch {
  kitchen?: unknown;
  grocery?: unknown;
}

export async function matchKitchenToGrocery(
  groceryNames: string[],
  kitchenNames: string[],
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const grocery = groceryNames.map((g) => g.trim()).filter(Boolean);
  const kitchen = kitchenNames.map((k) => k.trim()).filter(Boolean);
  if (grocery.length === 0 || kitchen.length === 0) return result;

  // Exact grocery name lookup, case-insensitive, mapping back to the canonical
  // string the caller passed in.
  const groceryByLower = new Map(grocery.map((g) => [g.toLowerCase(), g]));

  const prompt = `You are matching a household's existing kitchen items against a grocery shopping list.

GROCERY LIST (ingredients the meal plan needs):
${grocery.map((g, i) => `${i + 1}. ${g}`).join("\n")}

KITCHEN ITEMS (what the user ALREADY has at home):
${kitchen.map((k, i) => `${i + 1}. ${k}`).join("\n")}

Task: For each KITCHEN item, decide whether it is the same ingredient as one of the GROCERY LIST items. Treat them as the same when they refer to the same food, even if the names differ by:
- brand name (e.g. "Aashirvaad Atta" = "Wheat Flour", "Amul Butter" = "Butter", "Fortune Oil" = "Sunflower Oil")
- regional / language name (e.g. "Atta" = "Wheat Flour", "Sooji"/"Rava" = "Semolina", "Jeera" = "Cumin", "Dhania" = "Coriander", "Curd" = "Yogurt", "Maida" = "All Purpose Flour", "Besan" = "Gram Flour")
- generic vs specific variety (e.g. "Basmati Rice" or "Raw Rice" satisfies "Rice"; "Toor Dal" satisfies "Dal" / "Lentils")
- packaging or descriptor words ("Fresh", "Organic", "1kg pack", etc.)

Only match when you are confident they are genuinely the same ingredient. Do NOT match merely related items (e.g. "Wheat Flour" is NOT "Maida/All Purpose Flour"; "Milk" is NOT "Curd"). Each kitchen item matches at most one grocery item; leave it out if there is no confident match.

Respond as JSON only — an array of objects, each: {"kitchen": "<exact kitchen item name>", "grocery": "<exact grocery list name>"}. Use the names exactly as written above. Return [] if nothing matches.`;

  const call = async (retry: boolean): Promise<string> => {
    const finalPrompt = retry
      ? `Return ONLY raw JSON array, no markdown, no backticks. ${prompt}`
      : prompt;
    const response = await generateContentWithTimeout({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: finalPrompt }] as never }],
      // gemini-2.5-flash is a "thinking" model: with thinking enabled the
      // hidden reasoning phase consumes the whole output budget and the JSON
      // comes back truncated (finishReason MAX_TOKENS) → empty match map. This
      // is a deterministic mapping task that needs no reasoning, so disable
      // thinking and give the JSON array a generous token budget.
      config: {
        maxOutputTokens: 8192,
        responseMimeType: "application/json",
        thinkingConfig: { thinkingBudget: 0 },
      },
    }, 30_000);
    return (response.text ?? "").trim();
  };

  const parse = (raw: string): boolean => {
    try {
      const arr = JSON.parse(stripFences(raw)) as unknown;
      if (!Array.isArray(arr)) return false;
      for (const entry of arr as RawMatch[]) {
        if (!entry || typeof entry !== "object") continue;
        const kRaw = String(entry.kitchen ?? "").trim();
        const gRaw = String(entry.grocery ?? "").trim();
        if (!kRaw || !gRaw) continue;
        const canonical = groceryByLower.get(gRaw.toLowerCase());
        if (!canonical) continue; // hallucinated grocery name → ignore
        result.set(kRaw.toLowerCase(), canonical);
      }
      return true;
    } catch {
      return false;
    }
  };

  if (!parse(await call(false))) {
    parse(await call(true));
  }
  return result;
}
