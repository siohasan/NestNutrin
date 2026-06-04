---
name: gemini-2.5-flash thinking budget
description: Why gemini-2.5-flash JSON calls in api-server must disable thinking, or they return empty/unparseable bodies.
---

Every `ai.models.generateContent` call using `model: "gemini-2.5-flash"` with
`responseMimeType: "application/json"` must set `thinkingConfig: { thinkingBudget: 0 }`
and a generous `maxOutputTokens` (8192 is the established value).

**Why:** gemini-2.5-flash is a "thinking" model. With thinking enabled (the default),
the reasoning tokens are drawn from the same `maxOutputTokens` budget. With a small
budget (e.g. 2048) the thinking can consume the entire allowance, leaving `response.text`
empty or truncated — which then fails JSON.parse and surfaces to users as
"Gemini returned an unparseable response" / 500 enrichment errors.

**How to apply:** When adding or debugging any gemini-2.5-flash JSON call (mealEnrich,
kitchenMatcher, recipeExtractor, nutritionLookup, ingredients, etc.), confirm both
`thinkingConfig.thinkingBudget: 0` and `maxOutputTokens: 8192` are present. The
reference implementation is `kitchenMatcher.ts`.
