---
name: TDEE / daily-calorie calc is duplicated FE+BE
description: calculateTDEE (frontend) and calculateMemberTDEE (backend) must stay byte-for-byte equivalent in behavior; includes an age-banded pediatric branch.
---

The per-member daily calorie target is computed by two hand-synced copies:
- Frontend: `artifacts/kitchen-master/src/lib/nutrition.ts` — `calculateTDEE` + `calcBMR` + `pediatricCalories`.
- Backend: `artifacts/api-server/src/lib/nutritionCompute.ts` — `calculateMemberTDEE` + `tdeeCalcBMR` + `tdeePediatricCalories` (and `calcFamilyTDEE`).

Logic both must share:
- `age < 18` → age-banded pediatric reference (USDA "moderately active" EER). Age is floored (`Math.floor`) before table lookup so fractional ages (1.5) bucket correctly. Infant (<1)=650, age 1=900, table covers 2–17 by sex.
- `age >= 18` → Mifflin–St Jeor BMR × 1.4; returns hardcoded 2000 only when adult weight/height/age is missing.
- Goal/condition deltas (+300 muscle gain, −300 weight loss, −200 diabetic) apply ONLY for `age >= 13`.

**Why:** Mifflin–St Jeor is an adult-only formula; for an infant (age 0) `calcBMR`'s `!age` guard returned 0, so TDEE fell back to the 2000 adult default — a 0-yr-old showed 2000 kcal. Children also got understated adult-formula numbers.

**How to apply:** Any change to the bands, multiplier, fallback, or adjustment thresholds MUST be mirrored in BOTH files or FE display and BE meal generation silently diverge. There is no shared helper across the two artifacts (separate packages). A separate Harris–Benedict estimate in `api-server/src/routes/admin.ts` is admin-only and unrelated.
