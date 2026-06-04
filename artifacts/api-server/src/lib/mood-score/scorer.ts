/**
 * Mood scorer — combines resolved ingredients into a 1-10 mood score.
 * Faithful port of the Python scoring engine.
 *
 * Method (see methodology report): capped %RDA nutrient density (AFS / NRF9.3),
 * evidence-tier weights, three sub-scores combined as M = 0.60*A + 0.25*S + 0.15*D,
 * mapped to 1-10 by percentile vs the 558-food database and by a fixed scale.
 */
import META from "./data/nutrition-meta.json";
import DIST from "./data/distribution.json";
import { Food } from "./resolver";

const RDA = (META as any).RDA as Record<string, [number, number]>; // [man, woman]
const TIER = (META as any).TIER as Record<string, number>;
const DBM = DIST as number[]; // sorted ascending

const ANTIDEP = ["fol", "fe", "mg", "k", "se", "b1", "va", "b6", "vc", "zn", "fib", "vd"];
const SERO_COF = ["b6", "fol", "fe", "vd"];
const DOPA_COF = ["fe", "b6", "fol", "cu", "vc"];

// nutrient keys carried through the dish vector
const NUT_KEYS = [
  "prot", "fib", "b1", "b2", "b3", "b6", "fol", "vc", "va", "vd", "ve",
  "ca", "p", "mg", "k", "fe", "zn", "cu", "se", "cho", "kcal",
  "trp", "tyr", "phe", "lnaa",
];

export type NutrientVector = Record<string, number>;
type Sex = "m" | "w" | "avg";

function cappedPct(amount: number, rda: number): number {
  if (rda <= 0) return 0;
  return Math.min((amount / rda) * 100, 100);
}

function weightedCaps(nv: NutrientVector, sex: "m" | "w", keys: string[]): number {
  const si = sex === "m" ? 0 : 1;
  let num = 0, den = 0;
  for (const k of keys) {
    if (!RDA[k]) continue;
    const w = TIER[k] ?? 0.4;
    num += w * cappedPct(nv[k] ?? 0, RDA[k][si]);
    den += w;
  }
  return den ? num / den : 0;
}

function trpLnaa(nv: NutrientVector): number {
  return nv.lnaa > 0 ? nv.trp / nv.lnaa : 0;
}

// percentile of a value within a sorted array (0-100)
function pctRank(v: number, sorted: number[]): number {
  if (v <= 0) return 0;
  let lo = 0, hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < v) lo = mid + 1; else hi = mid;
  }
  return (lo / sorted.length) * 100;
}

// DB distributions for serotonin/dopamine precursor normalisation
import FOODS_RAW from "./data/foods.json";
const _FOODS = FOODS_RAW as unknown as Food[];
const DB_RATIO = _FOODS
  .map((f) => (f.lnaa > 0 ? f.trp / f.lnaa : 0))
  .filter((x) => x > 0)
  .sort((a, b) => a - b);
const DB_TYRPHE = _FOODS.map((f) => f.tyr + f.phe).sort((a, b) => a - b);

export interface SubScores { A: number; S: number; D: number; M: number; }

function scoreVector(nv: NutrientVector, sex: Sex): SubScores {
  if (sex === "avg") {
    const m = scoreVector(nv, "m");
    const w = scoreVector(nv, "w");
    return { A: (m.A + w.A) / 2, S: (m.S + w.S) / 2, D: (m.D + w.D) / 2, M: (m.M + w.M) / 2 };
  }
  const A = weightedCaps(nv, sex, ANTIDEP);
  const S = 0.5 * pctRank(trpLnaa(nv), DB_RATIO) + 0.5 * weightedCaps(nv, sex, SERO_COF);
  const D = 0.4 * pctRank(nv.tyr + nv.phe, DB_TYRPHE) + 0.6 * weightedCaps(nv, sex, DOPA_COF);
  const M = 0.6 * A + 0.25 * S + 0.15 * D;
  return { A, S, D, M };
}

// ---- 1-10 mappings ----
export function scoreToTen_percentile(M: number): { score: number; percentile: number } {
  const p = pctRank(M, DBM);
  return { score: Math.round((1 + (9 * p) / 100) * 10) / 10, percentile: Math.round(p) };
}
export function scoreToTen_fixed(M: number): number {
  return Math.round(Math.min(10, Math.max(1, 1 + (9 * M) / 45)) * 10) / 10;
}

// ---- vector helpers ----
export function scaleFood(food: Food, grams: number): NutrientVector {
  const f = grams / 100;
  const v: NutrientVector = {};
  for (const k of NUT_KEYS) v[k] = ((food[k] as number) ?? 0) * f;
  return v;
}
export function sumVectors(vectors: NutrientVector[]): NutrientVector {
  const t: NutrientVector = {};
  for (const k of NUT_KEYS) t[k] = 0;
  for (const v of vectors) for (const k of NUT_KEYS) t[k] += v[k] ?? 0;
  return t;
}
export function reAmount(total: NutrientVector, gramsTotal: number, target: number): NutrientVector {
  const o: NutrientVector = {};
  const r = gramsTotal > 0 ? target / gramsTotal : 0;
  for (const k of NUT_KEYS) o[k] = total[k] * r;
  return o;
}

export function trpLnaaPublic(nv: NutrientVector): number {
  return trpLnaa(nv);
}

// Top nutrient contributors for the "what's driving this score" UI panel.
export const NUTRIENT_LABELS: Record<string, string> = {
  fol: "Folate", fe: "Iron", mg: "Magnesium", k: "Potassium", se: "Selenium",
  b1: "Thiamine", va: "Vitamin A", b6: "Vitamin B6", vc: "Vitamin C",
  zn: "Zinc", fib: "Fibre", vd: "Vitamin D",
};

export interface Contributor {
  key: string; label: string; amount: number; pctRDA: number;
}

export function topContributors(nv: NutrientVector, n = 6): Contributor[] {
  return ANTIDEP.map((k) => {
    const rda = (RDA[k][0] + RDA[k][1]) / 2; // avg of man/woman
    const amount = nv[k] ?? 0;
    const pct = cappedPct(amount, rda);
    return {
      key: k,
      label: NUTRIENT_LABELS[k] ?? k,
      amount: Math.round(amount * 10) / 10,
      pctRDA: Math.round(pct),
      _w: (TIER[k] ?? 0.4) * pct,
    };
  })
    .sort((a, b) => (b as any)._w - (a as any)._w)
    .slice(0, n)
    .map(({ key, label, amount, pctRDA }) => ({ key, label, amount, pctRDA }));
}

export { scoreVector };
