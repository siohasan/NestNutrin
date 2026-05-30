---
name: UAE grocery providers
description: Two parallel provider systems in kitchen-master; which one the basket/shopping UI must use.
---

# Two competing provider systems in kitchen-master

There are TWO grocery-provider systems and they are easy to confuse:

1. LEGACY — `src/lib/region.ts` `availableStores()` + `Store` type (instamart/blinkit/noon/instashop) + `buildPartnerUrl`/`STORE_LABEL` (in shopping.tsx). For UAE it hardcodes `['noon','instashop']`. This is India-centric and does NOT respect what UAE users pick.

2. CORRECT (multi-region) — `src/lib/uaeProviders.ts` (and 10 parallel country modules: ksaProviders, qatarProviders, omanProviders, …). UAE API: `usePreferredProviders()` → `{ picks, toggle, setPicks }` (localStorage key `nestnutrin.preferredProviders`, exactly 2 picks, defaults to `['noon','instashop']` so picks is NEVER empty); `getProviderMeta(id)` → `{ label, chipClass }` (chipClass = full "bg-x hover:bg-y text-white"); `buildProviderUrl(provider, name)`; type `UAEProvider`.

**Rule:** Any basket / "Buy all" / shopping-destination UI must read the user's `picks` from the preferred-provider system, not `availableStores()`. The per-item chip components (PreferredProviderChips etc.) exist and are the reference usage pattern.

**Why:** A UAE user who picked Talabat+Noon saw the legacy hardcoded InstaShop+Noon with a stale deep link, because the footer used `availableStores()`. noUnusedLocals=false hides the dead chip imports, so the legacy path silently wins.

**How to apply:** `ShoppingAssistant.tsx` is provider-agnostic via optional props `storeLabel`/`accentClass`/`buildUrl` (falls back to legacy maps when omitted, so India callers are unaffected). For UAE callers, pass meta.label/meta.chipClass/buildProviderUrl. Backend `/api/shopping/clicks` only accepts instamart/blinkit/noon — tracking is fire-and-forget so a 400 on other providers is harmless (UAE buy-all uses store:'noon' as a tracking stand-in; provider-level analytics is collapsed to Noon).
