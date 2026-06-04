---
name: Prod WAF blocks data: URIs in request bodies
description: Why image scanning works in Replit preview but 403s in the deployed NestNutrin app, and the required client/server contract.
---

The production deployment sits behind Google Cloud Armor (WAF). It rejects **any
request body containing the literal `data:image/...;base64,` URI scheme**,
returning a generic **403 at the edge before the request reaches Express** (no
POST shows up in deployment logs — only the OPTIONS preflight). Confirmed by
curl against prod: `data:` scheme in body → 403 even on unrelated endpoints;
the same payload with the `data:` prefix stripped (plain base64) → 401 (passes
WAF, reaches Express). It is the `data:` scheme specifically that trips it — not
the path, not the size, not the word "base64".

**Why:** the Replit dev preview has no WAF, so anything that puts a data URL in
a JSON body works in preview and silently fails only in the published PWA /
native app. Easy to misdiagnose as auth/CORS/size.

**How to apply:** never send a `data:` URL in a request body to the prod API.
Clients split it into raw base64 + mime and send `{ image_base64, image_mime }`
(see `kitchen-master/src/lib/image-upload.ts` `splitDataUrl`). The API
reconstructs a canonical `data:<mime>;base64,<b64>` server-side via
`api-server/src/utils/imageInput.ts` `resolveImageDataUrl`, which also accepts
legacy `image_data_url`/`image` data URLs for back-compat. Any new image-upload
endpoint must follow this contract. Fixes only reach prod after a user-triggered
REPUBLISH.
