// ─── Gemini-backed product canonicalisation (same product, different names) ──
//
// The rule-based standardiser (productNormalize) collapses brand/spelling/unit
// noise, but it can't know that "Indian Onion", "Egypt Onion" and "Turkey
// Onion" are one product, or that "Mandarin" and "Orange" are what a shopper
// treats as the same fruit. Supermarkets label the same item a dozen ways, so
// Smart Shopping ends up with several rows for one product, each with a slice
// of the real quantity.
//
// This module asks Gemini to map each (already standardised) name to ONE shared
// canonical product name, so the aggregation can club them into a single row
// with the summed quantity. Two caches keep the AI cost negligible:
//   • a module-level Map for the life of the server process, and
//   • a Supabase table (product_canonical_map) shared across requests/users.
// Gemini is only called for names neither cache has seen. The whole thing
// degrades gracefully: if the table is missing or Gemini fails, names fall back
// to themselves and Smart Shopping behaves exactly as before.

import { supabaseAdmin } from "./supabase";
import { generateContentWithTimeout } from "./geminiTimeout";

const TABLE = "product_canonical_map";
const TABLE_NOT_FOUND = "PGRST205";

// alias (lowercased standard name) → canonical product name. Persists for the
// server process lifetime so even without the DB table the AI is hit once.
const memCache = new Map<string, string>();

// Bound the prompt size; very long histories get resolved in a few calls.
const CHUNK = 60;

interface GeminiPair {
  name: string;
  canonical: string;
}

async function geminiCluster(names: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < names.length; i += CHUNK) {
    const chunk = names.slice(i, i + CHUNK);
    try {
      const prompt =
        "You are normalising grocery product names from supermarket receipts. " +
        "For EACH input name, return the canonical BASE product name a shopper " +
        "would use, so that different names for the SAME product map to the SAME " +
        "canonical. Strip everything that isn't the core food: country/region of " +
        "origin, brand, pack size, grade, AND cut/size/preparation words like " +
        "whole, boiled, fresh, raw, loose, import, small, large, medium. So " +
        "\"Indian Onion\", \"Egypt Onion\", \"Turkey Onion\" all -> \"Onion\"; " +
        "\"Chicken Whole Kgs\" and \"GF Fresh Chicken Kg\" both -> \"Chicken\"; " +
        "\"Prawns Small\" -> \"Prawns\"; \"Mandarin\", \"Orange Valencia\" -> " +
        "\"Orange\"; \"Brd Kng Slc Brd\" -> \"Bread\". Keep a qualifier ONLY when " +
        "it denotes a genuinely different food (e.g. \"Coconut Oil\" stays, not " +
        "\"Coconut\"; \"Sweet Potato\" stays, not \"Potato\"). Use a clean Title " +
        "Case English name. If you cannot tell what it is, repeat the input " +
        "cleaned up. Reply ONLY with a JSON array of " +
        '{"name":string,"canonical":string} for every input, no markdown.\n' +
        `Inputs: ${JSON.stringify(chunk)}`;
      const response = await generateContentWithTimeout({
        model: "gemini-2.5-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: {
          maxOutputTokens: 2048,
          responseMimeType: "application/json",
          thinkingConfig: { thinkingBudget: 0 },
        },
      }, 30_000);
      const txt = (response.text ?? "").trim().replace(/^```json\s*|```$/g, "");
      const arr = JSON.parse(txt) as GeminiPair[];
      if (Array.isArray(arr)) {
        for (const p of arr) {
          if (p && typeof p.name === "string" && typeof p.canonical === "string") {
            const canon = p.canonical.trim();
            if (canon) out.set(p.name.trim().toLowerCase(), canon);
          }
        }
      }
    } catch {
      // Leave this chunk unresolved; callers fall back to the original name.
    }
  }
  return out;
}

/**
 * Resolve a batch of standardised product names to shared canonical names.
 * Returns a Map keyed by the lowercased input name. Every input is present in
 * the result (missing ones map to a Title-cased version of themselves), so the
 * caller can always look up a canonical without a null check.
 */
export async function resolveCanonical(names: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const distinct = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  if (distinct.length === 0) return out;

  const pending: string[] = [];
  for (const n of distinct) {
    const lc = n.toLowerCase();
    const hit = memCache.get(lc);
    if (hit) out.set(lc, hit);
    else pending.push(n);
  }
  if (pending.length === 0) return out;

  // DB cache (shared across processes/users). Missing table is fine.
  const pendingLc = pending.map((n) => n.toLowerCase());
  const { data, error } = await supabaseAdmin
    .from(TABLE)
    .select("alias, canonical")
    .in("alias", pendingLc);
  if (!error && data) {
    for (const r of data as { alias: string; canonical: string }[]) {
      out.set(r.alias, r.canonical);
      memCache.set(r.alias, r.canonical);
    }
  }

  const unknown = pending.filter((n) => !out.has(n.toLowerCase()));
  if (unknown.length > 0) {
    const resolved = await geminiCluster(unknown);
    const rows: { alias: string; canonical: string }[] = [];
    for (const n of unknown) {
      const lc = n.toLowerCase();
      const canon = resolved.get(lc);
      if (canon) {
        out.set(lc, canon);
        memCache.set(lc, canon);
        rows.push({ alias: lc, canonical: canon });
      }
    }
    // Persist for future requests. Ignore a missing-table error (optional cache).
    if (rows.length > 0) {
      const { error: upErr } = await supabaseAdmin
        .from(TABLE)
        .upsert(rows, { onConflict: "alias" });
      if (upErr && upErr.code !== TABLE_NOT_FOUND) {
        // Non-fatal: caching just won't persist this round.
      }
    }
  }

  // Anything still unresolved (Gemini failed/skipped) maps to itself so the
  // product still appears — just un-merged, exactly like the old behaviour.
  for (const n of distinct) {
    const lc = n.toLowerCase();
    if (!out.has(lc)) out.set(lc, n);
  }
  return out;
}
