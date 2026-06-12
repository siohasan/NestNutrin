---
name: Affiliate clicks store ids
description: The affiliate_clicks.store value set must stay in sync across DB constraint, backend, and frontend, and UAE provider clicks must record the real provider.
---

# affiliate_clicks store ids

The set of valid `affiliate_clicks.store` values must stay in lockstep across THREE places, or clicks for a store are silently dropped:
1. DB CHECK constraint `affiliate_clicks_store_check` (supabase/affiliate_clicks_stores_migration.sql, applied via Management API).
2. Backend `Store` union + `VALID_STORES` in artifacts/api-server/src/routes/shopping.ts (`isStore` gates inserts → a missing id returns 400).
3. Frontend `UAEProvider` union in artifacts/kitchen-master/src/lib/uaeProviders.ts (the ids users can actually click).

Current set: instamart, blinkit, noon, instashop, talabat, amazonae, carrefour, careem, kibsons, lulu, nrtc, elgrocer.

**Why:** the original table CHECK only allowed ('instamart','blinkit'), so every UAE click (noon/talabat/…) was rejected by the DB even though the backend accepted noon — they never showed in admin "By Store".

**How to apply:**
- Adding a new UAE provider means editing all three lists + re-running the store-constraint migration.
- The UAE preferred-provider buy flow (`startBuyAllProvider` in shopping.tsx) sets the assistant's `store: 'noon'` for theming but MUST pass `trackStore: provider` so the click is attributed to the real provider, not noon. Tracking uses `assistant.trackStore ?? assistant.store`.
- Admin "By Store" (admin.tsx) renders dynamically via `storeRows()` + `STORE_LABELS`; core partners always show, others appear once they have clicks. Backend `byStore` aggregation is already dynamic, so new ids count automatically — only the display label map needs the new id.
- Backend `buildDeepLink` only builds URLs for instamart/blinkit/noon/instashop; other providers return "" and are stored as `deep_link_url: null` because the client owns those (often GPS-gated) deep links.
