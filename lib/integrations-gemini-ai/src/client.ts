import { GoogleGenAI } from "@google/genai";

// The Replit AI integration injects a proxy base URL (AI_INTEGRATIONS_GEMINI_BASE_URL)
// that only exists inside the Replit runtime. When that proxy is present we route
// through it; otherwise (local dev, CI, self-hosted) we fall back to talking to the
// public Google Generative Language API directly using GOOGLE_API_KEY.
const proxyBaseUrl = process.env.AI_INTEGRATIONS_GEMINI_BASE_URL;
const apiKey =
  process.env.AI_INTEGRATIONS_GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;

if (!apiKey) {
  throw new Error(
    "AI_INTEGRATIONS_GEMINI_API_KEY or GOOGLE_API_KEY must be set for Gemini access.",
  );
}

export const ai =
  proxyBaseUrl
    ? new GoogleGenAI({
        apiKey,
        httpOptions: { apiVersion: "", baseUrl: proxyBaseUrl },
      })
    : new GoogleGenAI({ apiKey });
