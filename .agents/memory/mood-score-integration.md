---
name: Mood-score engine integration
description: How the pre-built mood-scoring engine is wired into recipe-write paths and what constraints govern it.
---

# Mood-score engine

A user-provided TypeScript scoring engine lives, copied byte-identical, at
`artifacts/api-server/src/lib/mood-score/`. **Never modify it** (especially
`src/data/` JSON + scoring). A thin wrapper `lib/moodColumns.ts` exposes
`computeMoodColumns(ingredients, servings)` → 8 `mood_*` columns, plus
`EMPTY_MOOD_COLUMNS` (all null).

**Dual copy (drift risk):** the same frozen engine is ALSO duplicated into the
frontend at `artifacts/kitchen-master/src/lib/mood-score/` so the client-side
`MoodScoreStudio` calculator can score live without an API round-trip. When the
user ships a new engine zip, update BOTH copies in lockstep. The 558-food data
JSON must stay identical across copies; only re-sync from the user's official
package, never hand-edit. **Why:** there's no shared workspace package — the
backend integration predates the frontend calculator and a refactor to a shared
`lib/*` package would destabilise the working backend + backfill bundling.
Updates so far have been purely additive (e.g. the `topContributors()` /
`Contributor` "what's driving this score" feature added on top of unchanged
scoring math).

**Rule:** any new recipe-write path must score ingredients and persist `mood_*`.
Currently wired in `imports.ts` (POST /imports/save, PATCH /imports/recipes/:id,
share-to-community) and `community.ts` (POST + PUT /community/recipes).

**Display:** the recipe Mood Score card reads `GET /api/recipes/:id/mood`, which
scores live via `scoreRecipe` (resolving the id across the 3 tables) rather than
reading persisted columns — so it works even for rows predating the backfill.
The old "happiness" mood system (`lib/happiness-score/`, `/happiness` route,
`computeRecipeHappiness`) was **removed entirely**; do not reintroduce it.
**Why:** there were two parallel mood systems and the UI showed the old one's
scores. Only the new engine should drive both persistence and display.

**Why EMPTY_MOOD_COLUMNS exists:** on UPDATE paths, `computeMoodColumns([])`
returns null; spreading `... ?? {}` would leave *stale* scores when a user clears
ingredients. Update paths must spread `EMPTY_MOOD_COLUMNS` instead so cleared
recipes get nulled. Create paths can safely skip (new row, nothing stale).

**Engine behavior:** zero-safe — empty/unmatched ingredients → score 1.0,
matched_ratio 0; servings clamped to >=1 internally. `_with_mood` trusted views
filter `mood_matched_ratio >= 0.70`. Engine accepts
`(string | {text,grams} | {code,grams})[]` — imported uses `{text,grams}`,
community + backfill use plain strings.

**Backfill:** `pnpm dlx tsx artifacts/api-server/scripts/backfill.ts` (npx tsx
unavailable). Must include `name` in the upsert payload — `recipes.name` is
NOT NULL and PostgREST upsert checks it on the insert-path even for existing ids.
esbuild bundles the engine + JSON fine (resolveJsonModule + esModuleInterop in
tsconfig).
