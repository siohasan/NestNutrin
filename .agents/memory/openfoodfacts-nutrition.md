---
name: Open Food Facts nutrition normalization
description: How to extract reliable per-100g nutrition from OFF v2 products and decide when to fall through to a fallback source.
---

When pulling nutrition from Open Food Facts (`/api/v2/product/<barcode>`):

- Prefer the `*_100g` nutriment fields (already normalized). When only `*_serving`
  exists, convert with `serving_quantity` (grams): `per100 = perServing * 100 / servingG`.
- `sodium` is grams in OFF; multiply by 1000 for mg. If sodium is absent, derive
  from `salt`: `sodiumMg = salt_g / 2.5 * 1000`.
- Distinguish a **missing** field from a genuine **0**: check key presence
  (`nutriments[key] !== undefined/null/''`), not `value > 0`. A naive `kcal > 0`
  completeness check wrongly treats macro-less products as complete.

**Why:** many OFF products report energy but omit protein/carbs/fat, or only give
per-serving values. Treating those as complete persists zeroed/low-quality
nutrition and skips the curated-DB / AI-estimate fallback chain.

**How to apply:** only treat OFF data as complete when energy AND the core macros
(proteins, carbohydrates, fat) are actually present (per-100g or convertible
per-serving). Otherwise fall through to the next source.

## Unknown barcodes are genuinely unknown

OFF is one global database; regional subdomains are just language views of the
same data. A `status: 0` ("product not found") means the barcode exists nowhere
in OFF (common for regional GS1 prefixes, e.g. UAE `629`). There is no other
barcode source to try.

**Why:** you cannot estimate nutrition from a barcode number alone — only from a
product *name*. A not-found barcode is a dead-end unless the user supplies a name.

**How to apply:** on a not-found barcode, ask the user for the product name, run
the name through the nutrition fallback chain (curated DB → Gemini), and save the
result to the shared library with the scanned barcode attached so the next scan
resolves instantly.
