// Seeds nn_meals + nn_meal_ingredients from the NestNutrin catalog dataset via
// the Supabase PostgREST REST API (no SDK dependency).
// Usage:
//   node scripts/import_nn_meals.mjs attached_assets/nestnutrin_meals_full_1780827589448.json
// Requires VITE_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in the environment.
import { readFileSync } from 'node:fs';

const URL = process.env.VITE_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const FILE = process.argv[2] || 'attached_assets/nestnutrin_meals_full_1780827589448.json';
if (!URL || !KEY) { console.error('Set VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }

const meals = JSON.parse(readFileSync(FILE, 'utf8'));
console.log('Loaded', meals.length, 'meals');

const ps = (m) => (m.ps && m.ps[0] !== null) ? m.ps : [null, null, null, null, null, null, null];
const p1 = (m) => (m.p1 && m.p1[0] !== null) ? m.p1 : [null, null, null, null, null, null, null];
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const cleanArr = (a) => Array.isArray(a) ? a.filter((x) => x && x !== '-') : [];

const headers = {
  apikey: KEY,
  Authorization: `Bearer ${KEY}`,
  'Content-Type': 'application/json',
};

async function rest(path, init) {
  const res = await fetch(`${URL}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init?.headers ?? {}) } });
  if (!res.ok) {
    console.error('REST', init?.method ?? 'GET', path, '->', res.status, (await res.text()).slice(0, 300));
    process.exit(1);
  }
  return res;
}

const rows = meals.map((m) => {
  const s = ps(m);
  const h = p1(m);
  return {
    id: m.i,
    category: m.c,
    grp: m.g,
    name: m.n,
    type: m.t === 'N' ? 'Non-veg' : 'Veg',
    region: m.r || null,
    meal_type: m.b,
    serving_g: m.s,
    kcal_100: h[0], protein_100: h[1], carbs_100: h[2], fat_100: h[3],
    fibre_100: h[4], iron_100: h[5], calcium_100: h[6],
    kcal_serv: s[0], protein_serv: s[1], carbs_serv: s[2], fat_serv: s[3],
    fibre_serv: s[4], iron_serv: s[5], calcium_serv: s[6],
    health_score: m.hs, health_reason: m.hsr,
    mood_score: m.ms, mood_profile: m.mp, mood_reason: m.msr,
    calming: m.m3?.[0] ?? null, energizing: m.m3?.[1] ?? null, balanced: m.m3?.[2] ?? null,
    gi: m.gi, gl: m.gl,
    cost_per_serving: m.cps,
    diet_goal: Array.isArray(m.dg) ? m.dg : [],
    tip: m.tip || null,
    method: cleanArr(m.method),
    allergens: cleanArr(m.al),
    goal_fit: m.gfit ?? null,
  };
});

// Upsert meals (merge on the primary key id).
for (const c of chunk(rows, 500)) {
  await rest('nn_meals?on_conflict=id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(c),
  });
}
console.log('Upserted', rows.length, 'meals');

// Replace ingredients wholesale (idempotent re-runs).
await rest('nn_meal_ingredients?meal_id=neq.-1', { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
const ing = [];
for (const m of meals) (m.ingq || []).forEach((x, idx) =>
  ing.push({ meal_id: m.i, position: idx, name: x[0], grams: x[1], cost: x[2] }));
for (const c of chunk(ing, 1000)) {
  await rest('nn_meal_ingredients', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify(c),
  });
}
console.log('Inserted', ing.length, 'ingredient rows. Done.');
