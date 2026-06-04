// Clients send images as raw base64 + mime (never a `data:` URL) because the
// production WAF blocks any request body containing `data:image/...;base64,`
// at the edge (403) before it reaches us. Reconstruct a canonical data URL here.
//
// Legacy callers that still send a full data URL in `image_data_url` / `image`
// (e.g. an older cached PWA bundle) keep working when their request happens to
// bypass the WAF, so this is fully backward compatible.
interface ImageBody {
  image_base64?: unknown;
  image_mime?: unknown;
  image_data_url?: unknown;
  image?: unknown;
}

export function resolveImageDataUrl(body: unknown): string | null {
  const b = (body ?? {}) as ImageBody;

  if (typeof b.image_base64 === "string" && b.image_base64.length > 0) {
    const mime =
      typeof b.image_mime === "string" && /^image\/[a-zA-Z0-9.+-]+$/.test(b.image_mime)
        ? b.image_mime
        : "image/jpeg";
    const raw = b.image_base64.replace(/^data:[^,]*,/, "");
    return `data:${mime};base64,${raw}`;
  }

  const legacy =
    typeof b.image_data_url === "string"
      ? b.image_data_url
      : typeof b.image === "string"
        ? b.image
        : null;
  if (legacy && legacy.startsWith("data:image/")) return legacy;

  return null;
}
