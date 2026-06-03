/**
 * Ingredient resolver — turns a free-text ingredient line into { code, grams }.
 * Faithful TypeScript port of the Python resolver used to score the recipe database.
 *
 * Pipeline:
 *   1. parseIngredient()  -> { qty, unit, name, nameClean }  (qty-before & qty-after, fractions)
 *   2. matchIfct()        -> IFCT/USDA food code           (alias exact -> alias substring -> fuzzy)
 *   3. toGrams()          -> grams                          (unit tables + per-ingredient weights)
 */
import FOODS from "./data/foods.json";
import ALIAS from "./data/aliases.json";
import UNITS from "./data/units.json";

export interface Food {
  code: string;
  name: string;
  group: string;
  kcal: number;
  prot: number; fib: number; b1: number; b2: number; b3: number; b6: number;
  fol: number; vc: number; va: number; vd: number; ve: number; ca: number;
  p: number; mg: number; k: number; fe: number; zn: number; cu: number; se: number;
  cho: number;
  trp: number; tyr: number; phe: number; lnaa: number; // amino acids, g per 100g FOOD
  [key: string]: string | number;
}

export const FOOD_LIST = FOODS as unknown as Food[];
export const BY_CODE: Record<string, Food> = Object.fromEntries(
  FOOD_LIST.map((f) => [f.code, f])
);
const ALIAS_MAP = ALIAS as Record<string, string>;

// ---- unit tables (loaded from data) ----
const U = UNITS as {
  TSP: number; TBSP: number; CUP_DEFAULT: number;
  PINCH_G: number; HANDFUL_G: number; BUNCH_G: number; SPRIG_G: number;
  LEAF_G: number; CLOVE_G: number;
  CUP_G: Record<string, number>; TBSP_G: Record<string, number>;
  TSP_G: Record<string, number>; PIECE_G: Record<string, number>;
  INCH_G: Record<string, number>; UNIT_WORDS: Record<string, string>;
};

const CODE_RE = /^[A-Z]\d{3}$/; // not used here but documents the food-code shape
const VAL_RE = /^\d+(?:\.\d+)?(?:±\d+(?:\.\d+)?)?$/;

export interface Parsed {
  raw: string;
  qty: number | null;
  unit: string | null;
  name: string;
  nameClean: string;
  note: string;
}

function parseFraction(tok: string): number | null {
  tok = tok.trim();
  let m = tok.match(/^(\d+)-(\d+)\/(\d+)$/); // 1-1/2
  if (m) return +m[1] + +m[2] / +m[3];
  m = tok.match(/^(\d+)\/(\d+)$/); // 1/2
  if (m) return +m[1] / +m[2];
  m = tok.match(/^(\d+)\.(\d+)$/); // 1.5
  if (m) return parseFloat(tok);
  m = tok.match(/^(\d+)$/); // 3
  if (m) return parseInt(tok, 10);
  return null;
}

function cleanName(s: string): string {
  s = s.split(",")[0];
  s = s.replace(/\t+/g, " ");
  s = s.replace(/\(.*?\)/g, " ");
  s = s.toLowerCase();
  s = s.replace(
    /\b(whole|fresh|dry|dried|ripe|raw|cooked|chopped|sliced|grated|slit|thinly|coarsely|pounded|washed|soaked|or any|finely|to taste|optional|powder|paste)\b/g,
    " "
  );
  s = s.replace(/[^a-z ]/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

export function parseIngredient(raw: string): Parsed {
  let s = raw.replace(/\t/g, " ").trim();
  let note = "";
  if (s.includes(",")) {
    const idx = s.indexOf(",");
    note = s.slice(idx + 1).trim();
    s = s.slice(0, idx).trim();
  }
  const toks = s.split(/\s+/);
  let qty: number | null = null;
  let unit: string | null = null;
  let name = s;

  // qty-before? first token numeric/fraction
  if (toks.length) {
    const q = parseFraction(toks[0]);
    if (q !== null) {
      qty = q;
      const rest = toks.slice(1);
      if (rest.length && U.UNIT_WORDS[rest[0].toLowerCase()]) {
        unit = U.UNIT_WORDS[rest[0].toLowerCase()];
        name = rest.slice(1).join(" ");
      } else {
        name = rest.join(" ");
      }
    }
  }
  // qty-after? trailing "<num><unit>" e.g. 200g
  if (qty === null) {
    const m = s.match(
      /(\d+(?:[-/.]\d+)*)\s*(g|kg|ml|l|tbsp|tsp|cup|cups|pc|pcs|pieces?|nos?|cloves?|inch|pinch|handful|bunch|sprigs?|leaf|leaves)\b/i
    );
    if (m) {
      const numTok = m[1];
      qty =
        numTok.includes("/") || numTok.includes("-")
          ? parseFraction(numTok)
          : parseFloat(numTok.replace(/[^0-9.]/g, "")) || 0;
      unit = U.UNIT_WORDS[m[2].toLowerCase()] ?? null;
      name = (s.slice(0, m.index) + " " + s.slice((m.index ?? 0) + m[0].length)).trim();
    }
  }
  const nameClean = cleanName(name || s);
  return { raw, qty, unit, name: (name || "").trim(), nameClean, note };
}

export interface MatchResult {
  code: string | null;
  confidence: number;
  how: string;
}

// simple ratio similarity (SequenceMatcher-style) good enough for fallback fuzzy
function ratio(a: string, b: string): number {
  if (!a.length && !b.length) return 1;
  const aw = a.split(" ");
  const bw = b.split(" ");
  const common = aw.filter((w) => w.length > 2 && bw.includes(w)).length;
  let r = common / Math.max(aw.length, 1);
  if (b.includes(a)) r += 0.5;
  return r;
}

const IFCT_SIMPLE: Record<string, string> = Object.fromEntries(
  FOOD_LIST.map((f) => [
    f.code,
    f.name
      .toLowerCase()
      .replace(/\(.*?\)/g, " ")
      .replace(/[^a-z0-9 ]/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  ])
);

export function matchIfct(nameClean: string): MatchResult {
  if (!nameClean) return { code: null, confidence: 0, how: "empty" };
  // 1 exact alias
  if (ALIAS_MAP[nameClean]) return { code: ALIAS_MAP[nameClean], confidence: 1, how: "alias" };
  // 2 alias substring (longest key contained)
  const cand = Object.keys(ALIAS_MAP).filter(
    (k) => nameClean.includes(k) || k.includes(nameClean)
  );
  if (cand.length) {
    cand.sort((a, b) => b.length - a.length);
    return { code: ALIAS_MAP[cand[0]], confidence: 0.9, how: "alias~" + cand[0] };
  }
  // 3 fuzzy vs simplified IFCT names
  let best: string | null = null;
  let bestR = 0;
  for (const [code, sn] of Object.entries(IFCT_SIMPLE)) {
    const r = ratio(nameClean, sn);
    if (r > bestR) {
      bestR = r;
      best = code;
    }
  }
  if (bestR >= 0.5) return { code: best, confidence: Math.min(bestR, 0.85), how: "fuzzy" };
  return { code: null, confidence: 0, how: "nomatch" };
}

export function toGrams(p: Parsed): { grams: number; method: string } {
  let qty = p.qty;
  const unit = p.unit;
  const nm = p.nameClean;
  if (qty === null && unit && ["g", "kg", "ml", "l", "tbsp", "tsp", "cup"].includes(unit)) qty = 1;
  const Q = qty ?? null;

  const byKeyword = (table: Record<string, number>): [number, string] | null => {
    for (const [key, w] of Object.entries(table)) {
      if (nm.includes(key)) return [w, key];
    }
    return null;
  };

  switch (unit) {
    case "g": return { grams: Q ?? 0, method: "explicit g" };
    case "kg": return { grams: (Q ?? 0) * 1000, method: "kg" };
    case "ml": return { grams: Q ?? 0, method: "ml~g" };
    case "l": return { grams: (Q ?? 0) * 1000, method: "l" };
    case "tbsp": return { grams: (Q ?? 1) * (U.TBSP_G[nm] ?? U.TBSP), method: "tbsp" };
    case "tsp": return { grams: (Q ?? 1) * (U.TSP_G[nm] ?? U.TSP), method: "tsp" };
    case "cup": return { grams: (Q ?? 1) * (U.CUP_G[nm] ?? U.CUP_DEFAULT), method: "cup" };
    case "pc": {
      const hit = byKeyword(U.PIECE_G);
      if (hit) return { grams: (Q ?? 1) * hit[0], method: "piece:" + hit[1] };
      return { grams: (Q ?? 1) * 30, method: "piece:generic" };
    }
    case "clove": return { grams: (Q ?? 1) * U.CLOVE_G, method: "clove" };
    case "inch": {
      const hit = byKeyword(U.INCH_G);
      if (hit) return { grams: (Q ?? 1) * hit[0], method: "inch:" + hit[1] };
      return { grams: (Q ?? 1) * (U.INCH_G["default"] ?? 5), method: "inch" };
    }
    case "pinch": return { grams: (Q ?? 1) * U.PINCH_G, method: "pinch" };
    case "handful": return { grams: (Q ?? 1) * U.HANDFUL_G, method: "handful" };
    case "bunch": return { grams: (Q ?? 1) * U.BUNCH_G, method: "bunch" };
    case "sprig": return { grams: (Q ?? 1) * U.SPRIG_G, method: "sprig" };
    case "leaf": return { grams: (Q ?? 1) * U.LEAF_G, method: "leaf" };
  }
  // no unit: bare count or unknown
  if (Q !== null) {
    const hit = byKeyword(U.PIECE_G);
    if (hit) return { grams: Q * hit[0], method: "count:" + hit[1] };
    return { grams: Q * 50, method: "barenum" };
  }
  return { grams: 30, method: "default30" };
}

/** Resolve one free-text ingredient string into a scored-ready record. */
export function resolveIngredient(raw: string) {
  const parsed = parseIngredient(raw);
  const { grams, method } = toGrams(parsed);
  const match = matchIfct(parsed.nameClean);
  const food = match.code ? BY_CODE[match.code] : null;
  return {
    raw,
    name: parsed.nameClean,
    grams: Math.round(grams * 10) / 10,
    gramMethod: method,
    code: match.code,
    matchHow: match.how,
    confidence: match.confidence,
    hasNutrient: !!food,
    food,
  };
}
