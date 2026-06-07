// Shared canonical-key builder for grocery / ingredient names.
//
// Two consumers rely on this:
//   1. The price ledger (routes/ingredientPrices.ts) — groups receipt prices by
//      a stable key so "Organic Onion 1kg" and "onions" share one price entry.
//   2. kitchen_items dedup (routes/receipts.ts, routes/kitchen.ts) — every match
//      / insert keys on canonicalize(name) stored in kitchen_items.name_key, so
//      the same item never accumulates duplicate stocked rows.
//
// CRITICAL — do NOT over-merge. Some qualifiers are genuinely different
// ingredients (different price + nutrition) and MUST stay separate keys:
//   small onion / sambar onion / shallots / pearl onion  ≠  big onion / onion
//   green chilli ≠ red chilli ; raw banana ≠ ripe banana ;
//   full-fat milk ≠ skim milk ; brown rice ≠ white rice.
// The size/variety qualifiers below are therefore preserved as part of the key,
// while pure size GRADES (big / large / jumbo) collapse to the default form so
// "big onion" → "onion" but "small onion" stays "small onion".
//
// The frontend duplicates this logic in artifacts/kitchen-master/src/lib/mealCost.ts
// (`canon`). The two MUST stay in sync — the backend stores price/kitchen keys
// and the planner looks them up — so any change here must be mirrored there.

/**
 * Whole-name aliases: when matched, the ENTIRE name collapses to the
 * replacement. Used for cross-label synonyms of the same base ingredient.
 * MUST stay in sync with NAME_ALIASES in mealCost.ts.
 */
const NAME_ALIASES: Array<[RegExp, string]> = [
  // "Indian veal" / "ind veal boneless" → beef. In GCC supermarkets veal is
  // young beef and shoppers buy it interchangeably with beef.
  [/\b(?:ind|indian)?\s*veal(?:\s+(?:boneless|with\s+bone|cubes|mince))?\b/, "beef"],
  // Pathiri / pathiri powder / pathiri podi → rice flour (finely ground rice;
  // receipts and recipes label it both ways).
  [/\bpath?iri(?:\s+(?:powder|podi|flour))?\b/, "rice flour"],
];

/**
 * Variant aliases: different labels for the SAME meaningful variant collapse to
 * one canonical variant key. Applied AFTER plural-normalisation, so patterns are
 * written against singular head nouns. These intentionally keep small-onion
 * family distinct from plain/big onion.
 */
const VARIANT_ALIASES: Array<[RegExp, string]> = [
  // Small-onion family — sambar onion / chinna vengayam / madras onion / pearl
  // onion / shallot all mean the small, expensive onion. Distinct from the plain
  // big onion, which keys as "onion".
  [/\b(?:sambar onion|chinna vengayam|madras onion|pearl onion|shallot)\b/, "small onion"],
];

/**
 * Marketing / packaging / size-grade noise — carries no identity, always
 * stripped. Note: "small", "baby", "mini" are NOT here (they distinguish the
 * small-onion family); only default size grades (big/large/jumbo/xl) collapse so
 * "big onion" → "onion". "whole" is NOT here either — it is meaningful
 * (whole vs split dal, whole vs skim milk) and must stay in the key.
 */
const NOISE =
  /\b(?:organic|fresh|farm|farmfresh|premium|pack|packet|packed|brand|branded|loose|natural|imported|local|grade|quality|value|economy|family|combo|assorted|select|big|large|jumbo|xl|xxl|extra)\b/g;

/**
 * Number + measurement tokens (1kg, 500 g, 2l, 250ml, 6 pcs, 1 dozen) — stripped
 * so size never enters the key.
 */
const SIZE_TOKENS =
  /\b\d+(?:\.\d+)?\s?(?:kgs?|kilograms?|kilo|gm?s?|grams?|mg|ltrs?|litres?|liters?|l|millilitres?|milliliters?|ml|pcs?|pieces?|packs?|packets?|dozen|nos?)\b/g;

/**
 * Words that look plural but are not — never de-pluralised. (peas/oats/greens/
 * lentils plus a few generic -ss/-us/-is words handled in singularizeHead.)
 */
const PLURAL_GUARD = new Set([
  "peas",
  "oats",
  "greens",
  "lentils",
  "molasses",
  "hummus",
  "couscous",
  "asparagus",
  "watercress",
]);

/** Singularise the HEAD noun (last word) only, with guards. */
function singularizeHead(s: string): string {
  if (!s) return s;
  const parts = s.split(" ");
  const i = parts.length - 1;
  const w = parts[i];
  if (!w || w.length <= 3) return s;
  if (PLURAL_GUARD.has(w)) return s;
  if (/(?:ss|us|is)$/.test(w)) return s; // glass, citrus, axis...
  let sing = w;
  if (/ies$/.test(w)) sing = w.slice(0, -3) + "y"; // berries -> berry
  else if (/(?:ches|shes|xes|zes|ses)$/.test(w)) sing = w.slice(0, -2); // boxes->box, dishes->dish
  else if (/oes$/.test(w)) sing = w.slice(0, -2); // tomatoes->tomato, potatoes->potato
  else if (/s$/.test(w)) sing = w.slice(0, -1); // onions->onion, eggs->egg
  if (sing === w) return s;
  parts[i] = sing;
  return parts.join(" ");
}

/** Normalize an ingredient / grocery name to a stable canonical key. */
export function canonicalize(raw: string): string {
  let cleaned = (raw ?? "")
    .toLowerCase()
    .replace(/[®©™]/g, "")
    .replace(SIZE_TOKENS, " ")
    .replace(NOISE, " ")
    // Parens are turned into spaces here (not stripped with their contents) so
    // meaningful bracketed qualifiers survive: "Moong Dal (Split)" -> "moong dal
    // split" stays distinct from "Moong Dal (Whole)".
    .replace(/[^a-z0-9 ]/g, " ") // punctuation -> space (full-fat -> full fat)
    .replace(/\b\d+\b/g, " ") // leftover standalone numbers
    .replace(/\s+/g, " ")
    .trim();

  // Never return an empty key (pure size/noise names like "1kg") — fall back to
  // the raw lowercased name so the unique (user_id, name_key) index can't collide
  // on "".
  if (!cleaned) return (raw ?? "").toLowerCase().trim();

  // Whole-name aliases first (veal -> beef): they define the entire key.
  for (const [pat, repl] of NAME_ALIASES) {
    if (pat.test(cleaned)) return repl;
  }

  cleaned = singularizeHead(cleaned);

  // Variant aliases (shallots -> small onion): collapse synonymous variants.
  for (const [pat, repl] of VARIANT_ALIASES) {
    if (pat.test(cleaned)) return repl;
  }

  return cleaned;
}
