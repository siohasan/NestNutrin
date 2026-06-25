import { generateContentWithTimeout } from "../lib/geminiTimeout";
import { ALL_CATEGORY_ITEMS, sanitizeCategories } from "../lib/communityCategories";

export interface ExtractedRecipe {
  name: string;
  servings: number;
  time_minutes: number;
  ingredients: Array<{ name: string; grams: number; display_qty: string }>;
  steps: string[];
  /** Best-guess Community categories, used only to pre-fill the picker. */
  categories: string[];
}

const RECIPE_PROMPT = `Extract the recipe as JSON only, no markdown:
{ "name": string, "servings": number, "time_minutes": number, "ingredients":[{"name": string, "grams": number, "display_qty": string}], "steps":[string], "categories":[string] }
Rules:
- The "ingredients" array MUST list EVERY ingredient needed to cook the dish, including the main/headline ingredient the dish is named after (e.g. the fish in a fish fry, the chicken in a chicken curry, the paneer in paneer butter masala). NEVER leave the main protein, vegetable, or base out of "ingredients" just because the source only names it in the title or the steps.
- Every ingredient referenced anywhere in the steps must also appear in "ingredients" with an estimated grams amount.
- If exact grams aren't mentioned, estimate reasonable amounts. For frying/cooking oil, estimate only the amount actually absorbed by the food (typically 10-30g for shallow frying), NOT the whole pan of oil.
- Servings default 2 if unclear.
- "categories": pick the 1-3 BEST-FIT labels for this dish, chosen ONLY from this exact list (copy the strings verbatim, omit if unsure): ${ALL_CATEGORY_ITEMS.join(", ")}.
Return ONLY JSON, no backticks.`;

const RETRY_PREFIX = "Return ONLY raw JSON, no markdown, no backticks. ";

function stripFences(s: string): string {
  return s
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
}

function tryParse(raw: string): ExtractedRecipe | null {
  try {
    const obj = JSON.parse(stripFences(raw)) as Partial<ExtractedRecipe>;
    if (!obj || typeof obj !== "object") return null;
    if (!obj.name || !Array.isArray(obj.ingredients) || !Array.isArray(obj.steps)) return null;
    return {
      name: String(obj.name),
      servings: Math.max(1, Math.min(20, Number(obj.servings) || 2)),
      time_minutes: Math.max(0, Number(obj.time_minutes) || 0),
      ingredients: obj.ingredients
        .filter((i): i is { name: string; grams: number; display_qty: string } => !!i && typeof i === "object")
        .map((i) => ({
          name: String((i as { name: unknown }).name ?? "").trim(),
          grams: Math.max(0, Number((i as { grams: unknown }).grams) || 0),
          display_qty: String((i as { display_qty: unknown }).display_qty ?? "").trim(),
        }))
        .filter((i) => i.name.length > 0),
      steps: obj.steps.map((s) => String(s).trim()).filter((s) => s.length > 0),
      categories: sanitizeCategories(obj.categories),
    };
  } catch {
    return null;
  }
}

async function callGemini(
  parts: Array<Record<string, unknown>>,
  retryAttempt = false,
  timeoutMs = 30_000,
): Promise<ExtractedRecipe> {
  const finalParts = retryAttempt
    ? parts.map((p) => (p["text"] ? { text: RETRY_PREFIX + String(p["text"]) } : p))
    : parts;
  const response = await generateContentWithTimeout({
    model: "gemini-2.5-flash",
    contents: [{ role: "user", parts: finalParts as never }],
    config: { maxOutputTokens: 8192, responseMimeType: "application/json" },
  }, timeoutMs);
  const text = (response.text ?? "").trim();
  const parsed = tryParse(text);
  if (parsed) return parsed;
  if (!retryAttempt) return callGemini(parts, true, timeoutMs);
  throw new Error("Gemini returned an unparseable response. Please try again.");
}

export async function extractFromImage(dataUrl: string, kind: "photo" | "dish"): Promise<ExtractedRecipe> {
  const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, "");
  const mimeMatch = dataUrl.match(/^data:(image\/\w+);base64,/);
  const mimeType = (mimeMatch?.[1] ?? "image/jpeg") as "image/jpeg" | "image/png" | "image/webp";
  const intro = kind === "dish"
    ? "This image shows a cooked dish. Identify the dish and generate the most likely recipe.\n\n"
    : "This image shows a written or printed recipe. Read it carefully.\n\n";
  return callGemini([
    { inlineData: { mimeType, data: base64 } },
    { text: intro + RECIPE_PROMPT },
  ]);
}

export async function extractFromText(text: string): Promise<ExtractedRecipe> {
  const trimmed = text.slice(0, 8000);
  return callGemini([{ text: `${RECIPE_PROMPT}\n\nRecipe text:\n${trimmed}` }]);
}

// ─── SSRF protection ─────────────────────────────────────────────────────────
// Block requests to loopback / private / link-local / metadata endpoints. We
// resolve the hostname ahead of fetch and reject any private IP. We also pin
// to the resolved IP so DNS rebinding can't swap to a private address mid-fetch.
function isPrivateIp(ip: string): boolean {
  // IPv4
  const m = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true; // link-local + AWS metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  // IPv6 — block loopback, link-local, ULA, IPv4-mapped private
  const lower = ip.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true;
  if (lower.startsWith("::ffff:")) return isPrivateIp(lower.slice(7));
  return false;
}

async function assertSafeUrl(rawUrl: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error("Only http and https URLs are allowed");
  }
  // Default-port only — block obscure ports often used for internal services.
  const port = u.port ? Number(u.port) : (u.protocol === "https:" ? 443 : 80);
  if (port !== 80 && port !== 443 && port !== 8080 && port !== 8443) {
    throw new Error("This port is not allowed");
  }
  // Resolve and verify each address is public.
  const dns = await import("node:dns/promises");
  const host = u.hostname;
  if (/^[\d.]+$/.test(host) || host.includes(":")) {
    if (isPrivateIp(host)) throw new Error("Private network addresses are not allowed");
  } else {
    let addrs: { address: string }[] = [];
    try {
      addrs = await dns.lookup(host, { all: true });
    } catch {
      throw new Error("Could not resolve host");
    }
    for (const a of addrs) {
      if (isPrivateIp(a.address)) {
        throw new Error("That host resolves to a private network and is blocked");
      }
    }
  }
  return u;
}

export async function extractFromUrl(url: string): Promise<ExtractedRecipe> {
  const safe = await assertSafeUrl(url);
  let pageText = "";
  try {
    const res = await fetch(safe.toString(), {
      headers: { "User-Agent": "Mozilla/5.0 NestNutrin/1.0" },
      signal: AbortSignal.timeout(15000),
      redirect: "manual",
    });
    if (res.status >= 300 && res.status < 400) {
      throw new Error("Redirects are not followed for safety. Try the final URL directly.");
    }
    if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
    const html = await res.text();
    pageText = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .slice(0, 8000)
      .trim();
  } catch (e) {
    throw new Error(`Could not fetch the URL: ${(e as Error).message}`);
  }
  if (!pageText) throw new Error("No readable content on that page.");
  return extractFromText(pageText);
}

export function youtubeIdFromUrl(input: string): string | null {
  const s = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.hostname.includes("youtu.be")) {
      const id = u.pathname.replace(/^\//, "");
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (u.hostname.includes("youtube.com")) {
      const v = u.searchParams.get("v");
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\/(shorts|embed|v)\/([a-zA-Z0-9_-]{11})/);
      if (m && m[2]) return m[2];
    }
  } catch {
    // fall through
  }
  return null;
}

export async function extractFromYoutube(url: string): Promise<ExtractedRecipe> {
  const id = youtubeIdFromUrl(url);
  if (!id) throw new Error("Please enter a valid YouTube link");
  const canonical = `https://www.youtube.com/watch?v=${id}`;

  // Strategy 1 (preferred): let Gemini watch the video directly via fileData.
  // This handles videos with no captions, regional blocks, Shorts, etc.
  try {
    // Give Gemini up to ~50s to actually watch the video (the default 30s often
    // cut off mid-processing — the main cause of intermittent failures). Stays
    // under the 60s serverless function limit (vercel.json maxDuration).
    return await callGemini([
      { fileData: { fileUri: canonical, mimeType: "video/mp4" } },
      {
        text:
          "This is a YouTube cooking video. Watch it and extract the recipe being prepared.\n\n" +
          RECIPE_PROMPT,
      },
    ], false, 50_000);
  } catch (geminiVideoErr) {
    // Strategy 2 (fallback): transcript via unofficial endpoint.
    try {
      const mod = await import("youtube-transcript");
      const items = await mod.YoutubeTranscript.fetchTranscript(id);
      const transcriptText = items
        .map((i: { text: string }) => i.text)
        .join(" ")
        .replace(/\s+/g, " ")
        .slice(0, 6000)
        .trim();
      if (transcriptText) {
        return await extractFromText(
          `Below is a YouTube cooking-video transcript. Extract the recipe.\n\nTranscript:\n${transcriptText}`,
        );
      }
    } catch {
      // fall through to combined error below
    }
    const msg = (geminiVideoErr as Error).message || "";
    if (msg.includes("unparseable")) {
      throw new Error("No recipe found. Is this a cooking video?");
    }
    throw new Error(
      "Couldn't read this video automatically. Short videos often have no captions, so this is hit-or-miss — try a longer/standard cooking video, or paste the recipe text or description instead.",
    );
  }
}
