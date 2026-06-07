---
name: Per-member grocery merge
description: How member_meal_plans feed the grocery (provision) list without double-counting, and the clear-window rule.
---

# Per-member grocery merge (provision-list build)

The family `meal_plans` is the authoritative, user-editable plan; `member_meal_plans`
is supplementary per-member goal tailoring, (re)generated only on auto-generate.

## Grocery quantity rule — only baby goals add a delta
The provision list quantity is driven by the **family** meals scaled by householdSize.
Per-member meals are generated **independently** from the family headline dish, so an
adult member's dish usually is NOT in the family meal-name set.

- **Never** add every member-only meal as a grocery delta. Adults already eat (variants
  of) the family meals covered by householdSize scaling — adding their dishes again
  doubles adult groceries.
- **Only** Infant/Toddler member meals (`meal_goal` Infant|Toddler) get added as a
  quantity delta (genuinely separate baby food, e.g. ragi porridge), scaled by the
  number of baby servings, and only when not already in the family meal set.
- `needed_by` attribution (the "(Baby + Dad)" annotation) runs for **all** members —
  it's just labeling and has no quantity impact.

**Known limitation (accepted):** if the same dish name appears both in the family plan
and as baby-only food on another day, the baby occurrences are dropped (no double-count,
slight undercount). Acceptable given quantities are already approximate.

## member_meal_plans clear window
On generate, clear the **full 7-day window** (`week_start..week_start+6`) before
inserting, not just the generated day count. The planner always reads a 7-day window,
so a shorter regenerate would otherwise leave stale rows that resurface on reload.

## Duplicate member names
Unique key is `(user_id, plan_date, member_name)`. Households can have two members with
the same name → insert collision silently loses rows. Disambiguate duplicate names with
a numeric suffix ("Ravi", "Ravi 2") before persisting.
