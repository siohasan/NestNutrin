// ─── IFCT 2017 lookup — the PRIMARY nutrition source ─────────────────────────
//
// The Indian Food Composition Tables 2017 (ICMR-NIN) are the authoritative
// composition data for Indian foods. We match an ingredient name to one IFCT
// food and use its numbers; only when nothing matches confidently does the
// caller fall back to USDA. Matching is deliberately CONSERVATIVE — a wrong
// in-DB match would silently corrupt nutrition/health/mood numbers, so when we
// aren't sure we return null and let USDA handle it.
//
// Two layers:
//   1. CURATED — pins the right representative entry for common staples and maps
//      Indian/colloquial names (toor dal → "Red gram, dal", atta → wheat flour,
//      mutton → goat, beetroot → "Beet root"). A value of null means "this food
//      is intentionally NOT taken from IFCT" (e.g. curd, sugar, oil aren't in
//      IFCT) so we skip straight to USDA instead of risking a bad token match.
//   2. SCORER — token overlap against IFCT names, preferring a head-word match
//      and the most generic (raw/whole/fresh/ripe) form over processed variants.

import { IFCT_FOODS, type IfctFood } from "../data/ifct2017";

// The "Milk & Milk Products" rows (L001 Buffalo milk, L002 Cow milk, L003
// Paneer, L004 Khoa) are CORRUPT in the source spreadsheet: their energy,
// protein, fat, carbohydrate and moisture are mis-scaled (e.g. cow milk reads
// 1.2 kcal / 0.68 g protein instead of ~62 kcal / 3.3 g, with fat & carbs
// blank), though the minerals are fine. Using them would badly skew calories
// and protein, so we exclude these four entirely and let USDA supply dairy
// (which has correct values). Remove from this set once the spreadsheet is
// fixed. NOTE: surfaced to the user — the source file needs correcting.
const BLOCKED_CODES = new Set(["L001", "L002", "L003", "L004"]);
const FOODS: IfctFood[] = IFCT_FOODS.filter((f) => !BLOCKED_CODES.has(f.code));

const byCode = new Map<string, IfctFood>(FOODS.map((f) => [f.code, f]));

// Words that carry no identity — origin, grade, size, packaging, units. Dropped
// from the query before matching so "indian onion loose 1kg" → "onion".
const STOPWORDS = new Set([
  "fresh", "raw", "organic", "natural", "pure", "whole", "loose", "import", "imported",
  "big", "large", "small", "medium", "baby", "tender", "ripe", "local", "hybrid", "country",
  "indian", "india", "egypt", "egyptian", "turkey", "turkish", "oman", "omani", "qatar",
  "qatari", "jordan", "uae", "kg", "kgs", "kg.", "g", "gm", "gms", "gram", "grams", "pcs",
  "pc", "pack", "packet", "piece", "pieces", "premium", "quality", "grade", "a", "the",
]);

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z ]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

function normKey(s: string): string {
  return tokenize(s).join(" ");
}

// query (normalised, space-joined) → IFCT code, or null = "force USDA".
const CURATED: Record<string, string | null> = {
  // ── Cereals & flours ──
  rice: "A015", // raw, milled
  "boiled rice": "A014", // parboiled, milled
  "parboiled rice": "A014",
  "basmati rice": "A015",
  "ponni rice": "A014",
  "brown rice": "A013",
  "raw rice": "A015",
  "rice flakes": "A011",
  poha: "A011",
  "puffed rice": "A012",
  wheat: "A020",
  "wheat flour": "A019",
  atta: "A019",
  "wheat atta": "A019",
  maida: "A018",
  "refined flour": "A018",
  "all purpose flour": "A018",
  suji: "A022",
  rava: "A022",
  semolina: "A022",
  vermicelli: "A023",
  // ── Dals / legumes ──
  "toor dal": "B021",
  "tur dal": "B021",
  "arhar dal": "B021",
  toor: "B021",
  "red gram": "B021",
  "red gram dal": "B021",
  "moong dal": "B010",
  moong: "B010",
  "green gram": "B010",
  "green gram dal": "B010",
  "chana dal": "B001",
  "bengal gram": "B001",
  "bengal gram dal": "B001",
  "kabuli chana": "B002",
  chickpea: "B002",
  chickpeas: "B002",
  chana: "B002",
  "urad dal": "B003",
  "black gram": "B003",
  "black gram dal": "B003",
  "masoor dal": "B013",
  masoor: "B013",
  lentil: "B013",
  lentils: "B013",
  "red lentil": "B013",
  rajma: "D050", // kidney beans → french beans approx (USDA better; left as a close veg legume)
  // ── Dairy ── IFCT's milk/paneer rows (L001-L004) are corrupt (see
  // BLOCKED_CODES), so these map to null = "use USDA" explicitly. Encoding the
  // intent here (rather than a dead code that BLOCKED_CODES nulls out) keeps it
  // from silently resurrecting if the block list ever changes.
  milk: null,
  "cow milk": null,
  "buffalo milk": null,
  paneer: null,
  "cottage cheese": null,
  curd: null, // not in IFCT → USDA
  dahi: null,
  yogurt: null,
  yoghurt: null,
  buttermilk: null,
  butter: null,
  ghee: null,
  cheese: null,
  cream: null,
  // ── Eggs / poultry / meat ──
  egg: "M001",
  eggs: "M001",
  "hen egg": "M001",
  chicken: "N001", // leg, skinless (representative)
  "chicken breast": "N003",
  "chicken thigh": "N002",
  "chicken leg": "N001",
  "chicken liver": null, // not separately in IFCT → USDA
  mutton: "O001", // goat, shoulder
  goat: "O001",
  lamb: "O001",
  "mutton liver": "O008",
  "goat liver": "O008",
  beef: "O025",
  veal: "O037", // calf, chops
  calf: "O037",
  buffalo: "O025",
  pork: "O049",
  // ── Vegetables ──
  onion: "G017",
  tomato: "D075",
  potato: "F006",
  beetroot: "F001",
  "beet root": "F001",
  beet: "F001",
  carrot: "F002",
  cabbage: "C015",
  cauliflower: "D036",
  cucumber: "D044",
  brinjal: "D010",
  eggplant: "D010",
  aubergine: "D010",
  capsicum: "D033",
  "bell pepper": "D033",
  "green chilli": "G001",
  "green chillies": "G001",
  chilli: "G001",
  chillies: "G001",
  garlic: "G011",
  ginger: "G014",
  spinach: "C033",
  palak: "C033",
  "fenugreek leaves": "C020",
  methi: "C020",
  drumstick: "D046",
  "french beans": "D049",
  beans: "D049",
  peas: "D061",
  "green peas": "D061",
  pumpkin: "D066",
  radish: "F012",
  // ── Fruits ──
  mango: "E036",
  orange: "E047",
  mandarin: "E047",
  apple: "E001",
  banana: "E009",
  grapes: "E022",
  grape: "E022",
  pomegranate: "E055",
  papaya: "E049",
  guava: "E029",
  watermelon: "E065",
  lemon: "E033",
  lime: "E034",
  pineapple: "E053",
  // ── Nuts / coconut ──
  coconut: "H007",
  "scraped coconut": "H007",
  "grated coconut": "H007",
  almonds: "H001",
  almond: "H001",
  walnut: "H021",
  walnuts: "H021",
  flax: "H014",
  flaxseed: "H014",
  "flax seeds": "H014",
  linseed: "H014",
  linseeds: "H014",
  soybean: "B024",
  soya: "B024",
  soy: "B024",
  "mustard seeds": "H013",
  "sunflower seeds": "H020",
  // ── Seafood ──
  prawns: "S009",
  prawn: "S009",
  shrimp: "S009",
  mackerel: "P034",
  sardine: "P071",
  sardines: "P071",
  tuna: "P084",
  // ── Not in IFCT → USDA ──
  sugar: null,
  salt: null,
  oil: null,
  "sunflower oil": null,
  "olive oil": null,
};

// Markers that make a candidate MORE generic (preferred) or processed (avoided).
const GENERIC = ["raw", "whole", "fresh", "ripe", "milled", "big"];
const PROCESSED = ["flakes", "puffed", "fried", "powder", "pickle", "juice", "paste", "dry", "roasted", "omlet", "omelette", "boiled", "salted"];

function scoreFood(qtokens: string[], food: IfctFood): number {
  const ftokens = food.s.split(/[\s,]+/).filter(Boolean);
  if (ftokens.length === 0) return -1;
  const fset = new Set(ftokens);
  let overlap = 0;
  for (const q of qtokens) if (fset.has(q)) overlap++;
  if (overlap === 0) return -1;
  // Require that ALL query tokens are present — avoids matching "onion" to a food
  // that merely contains "stalk" etc. Single-token queries just need their word.
  if (overlap < qtokens.length) return -1;
  let score = overlap * 10;
  if (qtokens.includes(ftokens[0])) score += 30; // head-word match — strongest signal
  for (const g of GENERIC) if (fset.has(g)) score += 4;
  for (const p of PROCESSED) if (fset.has(p) && !qtokens.includes(p)) score -= 12;
  score -= ftokens.length; // fewer extra words = more generic
  return score;
}

const memo = new Map<string, IfctFood | null>();

/** Best IFCT food for an ingredient name, or null when nothing matches confidently. */
export function lookupIfct(name: string): IfctFood | null {
  const key = normKey(name);
  if (!key) return null;
  if (memo.has(key)) return memo.get(key)!;

  // 1) Curated (incl. explicit null = "use USDA").
  if (key in CURATED) {
    const code = CURATED[key];
    const food = code ? byCode.get(code) ?? null : null;
    memo.set(key, food);
    return food;
  }

  // 2) Scorer.
  const qtokens = key.split(" ");
  let best: IfctFood | null = null;
  let bestScore = 0; // require a positive, head-matched score
  for (const food of FOODS) {
    const sc = scoreFood(qtokens, food);
    if (sc > bestScore) {
      bestScore = sc;
      best = food;
    }
  }
  // Only accept a match that included a head-word hit (score ≥ 30 from that bonus).
  const accepted = best && bestScore >= 30 ? best : null;
  memo.set(key, accepted);
  return accepted;
}
