---
name: Shopping-list quantities
description: Where the planner basket quantities come from and the toDisplay zero-floor trap.
---

# Planner basket quantities

The planner's basket (`currentList`) reads `provision_lists` rows. Those rows
(items with `qty_needed` / `qty_have` / `qty_to_buy` / `unit` / `category`) are
generated server-side by `POST /api/provision-lists` in
`api-server/src/routes/provision.ts`. The meal-plan generator
(`/meal-plans/inventory-generate` in inventoryPlanner.ts) returns the plan only,
NOT quantities — do not look there for shopping-list math.

Quantity model: ingredients are aggregated to grams (household-scaled), on-hand
stock from `kitchen_items` is subtracted **in grams** (`net = max(0, needed −
have)`), then converted to a friendly display unit.

**Trap — `toDisplay(0 grams)` returns a non-zero floor.** Its liquid branch
returns `0.05 L` and its small-mass branch returns `5 g` even for 0 grams. So
deriving `qty_have`/`qty_to_buy` straight from `toDisplay(grams)` made a
fully-stocked item show a non-zero buy qty and stay in the cart (the client only
filters `qty_to_buy > 0`). Compute net in grams and gate zero explicitly instead.

**Why:** users saw items they already had still in the cart, plus fractional
quantities like 0.13 kg that no store sells.

**How to apply:** purchase quantity uses `CATEGORY_MIN_PURCHASE` (per-category
minimum-order that doubles as the pack step, e.g. veg 0.25 / grains 1 / spices
0.05) — floor at the min, round UP to the next step → clean 0.25/0.5/1 values;
pieces round to whole units; the min is in kg/L and scaled ×1000 for tiny
"g"-unit rows. Keep the field name `qty_to_buy` (DB JSON + client contract); it
IS the final purchase quantity — do not rename.
