---
name: UAE grocery provider deep-links
description: Quirks of the "Buy all" deep-links into UAE grocery partners (Noon Minutes, Talabat, etc.) from the shopping/provision basket.
---

The basket "Buy all" opens a fullscreen ShoppingAssistant that, per item, tries
an iframe and then offers an "Open in <store>" fallback (window.open). Two URL
builders feed it: `buildProviderUrl` (UAE picks, src/lib/uaeProviders.ts) and
`buildPartnerUrl` (legacy per-item, src/pages/shopping.tsx).

Hard-won facts:
- **Every** UAE partner sends `x-frame-options: DENY`, so the in-app iframe is
  ALWAYS blank — the real hand-off is the "Open in store" fallback button. Don't
  chase "make the iframe render"; it can't.
- **Noon Minutes search needs a trailing slash before the query**:
  `minutes.noon.com/uae-en/search?q=...` 308-redirects to `.../search/?q=...`.
  Sandboxed iframes / in-app webviews don't reliably follow that 308, so the
  page "doesn't connect". Use `/search/?q=` directly. The canonical URL returns
  200 and shows products with NO location/GPS wall.
- Some partners (InstaShop, Talabat, Careem, elGrocer) DO gate results on a
  selected delivery area / GPS token, so their builders intentionally route to a
  landing page instead of a search URL that would 404 or drop the query. Noon is
  NOT in this group — its search works directly.

**How to apply:** when a partner deep-link "doesn't open", first curl the URL
for a 3xx redirect and for x-frame-options, and screenshot the final URL to see
whether search works without a location. Prefer the already-canonical (no-
redirect) URL; fall back to a landing page only when search is location-gated.
