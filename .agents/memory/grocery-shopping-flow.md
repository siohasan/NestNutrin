---
name: Grocery / shopping flow invariants
description: Non-obvious constraints in the NestNutrin cart / provision-list / shopping-assistant flow.
---

## POST /api/provision-lists is a generator, not a plain create
The endpoint **requires `week_start`** and builds the item list by aggregating that
week's meal_plans — it ignores any `name`/`items` you pass. To create an arbitrary
cart (e.g. brand-new user with no plan), send `{ manual: true, week_start, items }`
which hits a dedicated branch that inserts the row verbatim and skips meal-plan logic.
**Why:** the UI needs a "no list yet → create on the fly" path; the generator branch
can't do empty/custom lists.

## "current" list is matched by today's date, not week Monday
planner.tsx computes `weekStart = format(today, 'yyyy-MM-dd')` (literally today) and
`currentList = lists.find(l => l.week_start === weekStart) ?? lists[0]`. shopping.tsx
uses `lists[0]`. So a manually-created list must use **today's date** as `week_start`
to be picked up as the active cart.

## Partner stores block iframes — never embed them
Instamart/Blinkit/Noon/etc. all send `X-Frame-Options: DENY`, so ShoppingAssistant
must NOT iframe the store. It shows an "Open in {store}" CTA that opens a new tab via a
programmatic `<a target=_blank>` click (window.open is unreliable in standalone iOS PWAs).

## Shopping-assistant "bought" set = OPENED items only
In ShoppingAssistant, only tapping **Open** marks an item (the `opened` set); stepping
past with **Next** must NOT. The finish/Done confirmation and `onShoppingComplete`
fire from `opened` so users never restock items they didn't actually open.

## On-the-fly cart creation must be idempotent
shopping.tsx serializes the single create call (createLockRef) and caches the new list
in newListRef so rapid adds merge into one cart instead of spawning duplicate lists.
