import { GoogleGenAI, Modality } from "@google/genai";

// See ../client.ts: route through the Replit AI proxy when present, otherwise
// fall back to the public Google Generative Language API via GOOGLE_API_KEY.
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

export async function generateImage(
  prompt: string
): Promise<{ b64_json: string; mimeType: string }> {
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash-image",
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    config: {
      responseModalities: [Modality.TEXT, Modality.IMAGE],
    },
  });

  const candidate = response.candidates?.[0];
  const imagePart = candidate?.content?.parts?.find(
    (part: { inlineData?: { data?: string; mimeType?: string } }) => part.inlineData
  );

  if (!imagePart?.inlineData?.data) {
    throw new Error("No image data in response");
  }

  return {
    b64_json: imagePart.inlineData.data,
    mimeType: imagePart.inlineData.mimeType || "image/png",
  };
}
