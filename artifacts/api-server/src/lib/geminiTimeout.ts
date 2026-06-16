// The Google GenAI SDK has no default request timeout, so a stalled Gemini call
// (or a hung proxy) leaves the Express handler pending forever — the client
// spins on "Analyzing…" with no error and a worker is tied up. This wraps
// ai.models.generateContent in a hard timeout that rejects, so callers (which
// already surface json.error) return a readable failure instead of hanging.
import { ai } from "@workspace/integrations-gemini-ai";

type GenParams = Parameters<typeof ai.models.generateContent>[0];
type GenResult = Awaited<ReturnType<typeof ai.models.generateContent>>;

export async function generateContentWithTimeout(
  params: GenParams,
  timeoutMs = 30_000,
): Promise<GenResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Gemini request timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([ai.models.generateContent(params), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
