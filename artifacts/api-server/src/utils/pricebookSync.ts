import { generateContentWithTimeout } from "../lib/geminiTimeout";
import { supabaseAdmin } from "../lib/supabase";

export interface PricebookEntry {
  raw_name: string;
  price?: number | null;
  unit?: string | null;
  currency?: string | null;
}

const VALID_UNIT_RE = /^[a-z0-9][a-z0-9 .\-\/]{0,29}$/i;
function normalizeUnit(u: string | null | undefined): string {
  const v = (u ?? "kg").toString().trim().toLowerCase();
  if (!v) return "kg";
  if (v === "pcs" || v === "pc") return "piece";
  if (!VALID_UNIT_RE.test(v)) return "piece";
  return v;
}

/**
 * Ask Gemini to map each raw grocery name to a short canonical key.
 * Brand prefixes / sizes are stripped: "Al Ain Eggs Brown XL" → "egg".
 * Returns a map from lowercased-raw → canonical_key.
 * On any failure, falls back to identity (lowercased raw).
 */
async function canonicalizeNames(names: string[]): Promise<Record<string, string>> {
  const uniq = [...new Set(names.map((n) => n.toLowerCase().trim()).filter(Boolean))];
  if (uniq.length === 0) return {};
  const prompt = `You are normalizing grocery ingredient names so duplicates collapse to one row.

For each input name, return a short canonical key (lowercase, max 30 chars, English).

Rules:
- Strip brand prefixes: "Al Ain Eggs Brown XL" → "egg"; "Amul Butter 500g" → "butter".
- Strip pack sizes / weights / qualifiers: "Basmati Rice 5kg" → "basmati rice".
- Use singular form: "eggs" → "egg", "tomatoes" → "tomato".
- Merge well-known synonyms: "atta" + "wheat flour" → "wheat flour"; "curd" + "yogurt" → "yogurt"; "capsicum" + "bell pepper" → "bell pepper".
- For unknown items, return a cleaned lowercased name (no brand, no size).
- Two semantically same items MUST get the SAME canonical key.

Input (JSON array):
${JSON.stringify(uniq)}

Return ONLY a JSON object mapping each input string → canonical_key, e.g.:
{"al ain eggs brown xl":"egg","eggs":"egg","amul butter 500g":"butter"}`;
  try {
    const resp = await generateContentWithTimeout({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { responseMimeType: "application/json", maxOutputTokens: 4096 },
    }, 30_000);
    const text = (resp.text ?? "").trim();
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k !== "string" || typeof v !== "string") continue;
      const canon = v.toLowerCase().trim().slice(0, 60);
      if (canon) out[k.toLowerCase().trim()] = canon;
    }
    for (const n of uniq) if (!out[n]) out[n] = n;
    return out;
  } catch {
    const out: Record<string, string> = {};
    for (const n of uniq) out[n] = n;
    return out;
  }
}

/**
 * Upsert price book entries with Gemini-powered name de-duplication.
 *
 * Behaviour:
 * - Names that map to the same canonical key share a single (user_id, ingredient_key)
 *   row — newer scans REPLACE older ones (display name + price + unit + currency).
 * - Entries without a usable price (provision-list mode) write a sentinel price=0
 *   ONLY when no existing priced row is present; if a price already exists for that
 *   canonical key it's preserved.
 * - Non-fatal: errors are swallowed so callers (receipt save, provision-list build)
 *   never break.
 */
export async function upsertPricebookEntries(
  userId: string,
  entries: PricebookEntry[],
): Promise<void> {
  const valid = entries.filter((e) => e.raw_name && e.raw_name.trim().length > 0);
  if (valid.length === 0) return;

  const canonMap = await canonicalizeNames(valid.map((e) => e.raw_name));

  // Collapse multiple raw entries onto the same canonical — the LAST one wins,
  // unless it has no price and an earlier one did.
  const byCanon = new Map<string, PricebookEntry & { canon: string }>();
  for (const e of valid) {
    const raw = e.raw_name.toLowerCase().trim();
    const canon = (canonMap[raw] ?? raw).slice(0, 60);
    const prev = byCanon.get(canon);
    const hasPrice = Number.isFinite(e.price) && (e.price ?? 0) > 0;
    if (!prev) {
      byCanon.set(canon, { ...e, canon });
    } else {
      const prevHasPrice = Number.isFinite(prev.price) && (prev.price ?? 0) > 0;
      // Always take newer display name + unit; keep a real price over a missing one.
      byCanon.set(canon, {
        canon,
        raw_name: e.raw_name,
        unit: e.unit ?? prev.unit,
        currency: e.currency ?? prev.currency,
        price: hasPrice ? e.price : prevHasPrice ? prev.price : e.price ?? 0,
      });
    }
  }

  for (const e of byCanon.values()) {
    try {
      const newPrice = Number.isFinite(e.price) && (e.price ?? 0) > 0 ? Number(e.price) : null;
      let priceToWrite = newPrice ?? 0;
      let unitToWrite = normalizeUnit(e.unit);
      let currencyToWrite = (e.currency ?? "INR").toString().trim().toUpperCase() || "INR";

      if (newPrice == null) {
        // Provision-list mode — keep an existing price/unit/currency if present.
        const { data: existing } = await supabaseAdmin
          .from("price_book")
          .select("price, unit, currency")
          .eq("user_id", userId)
          .eq("ingredient_key", e.canon)
          .maybeSingle();
        if (existing && Number(existing.price) > 0) {
          priceToWrite = Number(existing.price);
          unitToWrite = existing.unit;
          currencyToWrite = existing.currency;
        }
      }

      await supabaseAdmin.from("price_book").upsert(
        {
          user_id: userId,
          ingredient_name: e.raw_name.trim(),
          ingredient_key: e.canon,
          price: priceToWrite,
          unit: unitToWrite,
          currency: currencyToWrite,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,ingredient_key" },
      );
    } catch {
      // Swallow per-row errors so one bad row doesn't break the whole batch.
    }
  }
}
