---
name: Ingredient lookup cache namespacing
description: Changing how a cached lookup is canonicalized requires a fresh cache-key namespace.
---

The api-server caches USDA ingredient lookups. Indian ingredients (idli batter,
toor dal, paneer, ghee) failed to match USDA and were under-counted; a canonical
alias map now rewrites the search term before lookup.

**Why:** The cache already held `not_found` / wrong rows keyed by the raw
colloquial name. If the improved (aliased) lookup reused the same cache key, those
stale negative results would keep serving and the fix would appear to do nothing.

**How to apply:** Whenever you change the *meaning* of a cached lookup (different
query, different matching logic), write/read under a new cache-key namespace
(e.g. prefix `gi:`) so previously cached misses can't block the improvement.
