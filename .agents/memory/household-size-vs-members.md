---
name: householdSize must match the members summed into familyTdee
description: Why the planner per-person kcal target and portion factors broke, and the invariant that prevents it.
---

The planner shows a per-person calorie target = `familyTdee / householdSize` and
sizes each meal's portion factor against that per-person target. `familyTdee` is
the SUM of `calculateTDEE` over the actual `household_members` rows.

**Invariant:** `householdSize` MUST equal the number of members summed into
`familyTdee`. If it doesn't, per-person math and every portion factor are wrong.

**The bug:** the planner also had a profile-prefill effect that set
`householdSize = profile.household_size`. That profile field is separate and
frequently stale (defaults to 1). When it ran after the member-fetch effect it
overwrote the real member count, so per-person = familyTdee / 1 = the whole-
family total (e.g. a family of 4 showed "6,948 kcal/person · 1 member"). The
inflated per-person target then pushed every meal's portion factor to its cap
(MAX_PORTION_FACTOR=3), so per-person cost showed 3× the per-serving cost.

**Fix / how to apply:** householdSize is owned ONLY by the sources that also
produce familyTdee — the on-mount household-members fetch
(`setHouseholdSize(members.length)`) and the generate response
(`genData.household_size`). Do NOT set householdSize from profile.household_size
in the planner. If you ever need a separate "cooking for N" count, keep it in a
different variable so it never divides familyTdee.
