---
name: Kitchen ↔ grocery-list ingredient matching
description: How "already in kitchen" is decided for the Meal Planner provision list, and why an AI matcher backstops exact-name matching.
---

# Provision list "already in kitchen" matching

The Meal Planner grocery list (`POST /api/provision-lists` in
`artifacts/api-server/src/routes/provision.ts`) decides what to buy by
subtracting kitchen stock from required ingredients. Stock attribution is keyed
by `canonicalName()` (lowercase, noise-word-stripped). Pure canonical equality
misses real stock when the kitchen item uses a **brand name** ("Aashirvaad
Atta"), a **regional/generic synonym** ("Atta"↔"Wheat Flour", "Sooji"/"Rava"↔
"Semolina", "Curd"↔"Yogurt", "Jeera"↔"Cumin"), or a **variety** ("Basmati
Rice" satisfies "Rice"). Symptom: items the user clearly owns still appear in
the buy list.

**Rule:** exact canonical match is the fast path; kitchen items that don't match
any required ingredient's canon are passed to `matchKitchenToGrocery()`
(`utils/kitchenMatcher.ts`, Gemini `gemini-2.5-flash`) which maps them onto the
grocery ingredient they satisfy. Matched grams are then subtracted normally.

**Why:** users store staples under brand/regional names, so literal matching
under-counts stock and over-buys. **How to apply:** matching happens only at
list **generation** time — an existing saved list won't change until the user
regenerates it. The AI step is wrapped in try/catch and validates returned
grocery names against the actual list (hallucinations ignored), so any AI
failure degrades silently to exact-name matching — never block list creation on it.

# gemini-2.5-flash thinking budget silently truncates JSON (CRITICAL gotcha)
`gemini-2.5-flash` is a *thinking* model: the hidden reasoning phase consumes
output tokens BEFORE the visible answer. For a long structured output (e.g. a
match array over ~90 grocery + ~200 kitchen names) `maxOutputTokens: 2048`
returned `finishReason: MAX_TOKENS` with empty/truncated text → `response.text`
unparseable → the matcher silently returned 0 matches and everything fell back
to exact-name matching (symptom: "AI matching not implemented", owned items
still in buy list). Even bumping to 8192 with thinking ON still hit MAX_TOKENS.
**Fix:** for deterministic, no-reasoning tasks set
`config.thinkingConfig.thinkingBudget = 0` AND a generous `maxOutputTokens`
(8192). With thinking off the same prompt returned `finishReason: STOP` and 74
matches. **Apply this to any large-output gemini-2.5-flash JSON call** (the
existing mealEnrich/recipeExtractor calls survive on 2048 only because their
output is small).
