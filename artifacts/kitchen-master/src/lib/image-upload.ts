// Production WAF (Google Cloud Armor, in front of the deployed API) rejects any
// request body containing a `data:image/...;base64,` URI scheme — it looks like
// a data-URI XSS/exfiltration payload — and returns a generic 403 at the edge
// before the request ever reaches our Express server. This is invisible in the
// Replit dev preview (no WAF in front of the dev server), which is why image
// scanning works there but fails in the published PWA / native app.
//
// The fix: never put a data URL in a request body. We split it into raw base64
// plus the mime type; the API reconstructs the data URL server-side. Plain
// base64 passes the WAF cleanly.
export interface ImageUploadFields {
  image_base64: string;
  image_mime: string;
}

export function splitDataUrl(dataUrl: string): ImageUploadFields {
  const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]*)$/.exec(dataUrl);
  if (m) return { image_mime: m[1], image_base64: m[2] };
  // Value is already raw base64 (or an unknown prefix) — strip any leading
  // `data:...,` and assume JPEG.
  return { image_mime: "image/jpeg", image_base64: dataUrl.replace(/^data:[^,]*,/, "") };
}
