// The Google GenAI SDK has no default request timeout and no retry, so:
//  1. a stalled Gemini call leaves the Express handler pending forever, and
//  2. Gemini's free/flash tier throws TRANSIENT errors constantly
//     (429 rate-limit, 500 internal, 503 "model overloaded",
//     RESOURCE_EXHAUSTED, UNAVAILABLE) — the single biggest cause of the app's
//     "AI works sometimes, fails other times" behaviour.
//
// This wraps ai.models.generateContent with a hard per-attempt timeout AND
// automatic exponential-backoff retry on transient failures, so a flaky call
// self-heals instead of surfacing a random error to the user.
import { ai } from "@workspace/integrations-gemini-ai";

type GenParams = Parameters<typeof ai.models.generateContent>[0];
type GenResult = Awaited<ReturnType<typeof ai.models.generateContent>>;

/** True for errors that are worth retrying (transient, not our fault). */
export function isTransientGeminiError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("timed out") ||
    msg.includes("429") ||
    msg.includes("500") ||
    msg.includes("502") ||
    msg.includes("503") ||
    msg.includes("504") ||
    msg.includes("resource_exhausted") ||
    msg.includes("unavailable") ||
    msg.includes("overloaded") ||
    msg.includes("rate limit") ||
    msg.includes("deadline") ||
    msg.includes("internal error") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("fetch failed")
  );
}

function runOnce(params: GenParams, timeoutMs: number): Promise<GenResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Gemini request timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
  });
  return Promise.race([ai.models.generateContent(params), timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Call Gemini with a hard per-attempt timeout and automatic retry on transient
 * errors. `retries` is the number of EXTRA attempts after the first, so
 * retries=2 means up to 3 tries. Backoff is 600ms, 1500ms, … with jitter.
 * Total worst-case time stays within a serverless budget for small `retries`.
 */
export async function generateContentWithTimeout(
  params: GenParams,
  timeoutMs = 30_000,
  retries = 2,
): Promise<GenResult> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await runOnce(params, timeoutMs);
    } catch (err) {
      lastErr = err;
      // Don't waste attempts on permanent errors (bad key, invalid request).
      if (attempt === retries || !isTransientGeminiError(err)) break;
      const base = 600 * Math.pow(2, attempt); // 600, 1200, 2400…
      await sleep(base + Math.floor(base * 0.4 * (attempt + 1) * 0.5));
    }
  }
  throw lastErr;
}
