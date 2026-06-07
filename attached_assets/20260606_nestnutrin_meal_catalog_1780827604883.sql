// scripts/import_meals.mjs
// Seeds nn_meals + nn_meal_ingredients from the dataset.
// Usage:
//   SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node scripts/import_meals.mjs ./data/nestnutrin_meals_full.json
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_KEY;           // service_role key (server only)
const FILE = process.argv[2] || './data/nestnutrin_meals_full.json';
if (!URL || !KEY) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_KEY'); process.exit(1); }

const db = createClient(URL, KEY, { auth: { persistSession: false } });
const meals = JSON.parse(readFileSync(FILE, 'utf8'));
console.log('Loaded', meals.length, 'meals');

const ps = m => (m.ps && m.ps[0] !== null) ? m.ps : [null,null,null,null,null,null,null];
const chunk = (a,n)=>Array.from({length:Math.ceil(a.length/n)},(_,i)=>a.slice(i*n,i*n+n));

// ---- upsert meals ----
const rows = meals.map(m => {
  const s = ps(m);
  return {
    id: m.i, category: m.c, grp: m.g, name: m.n,
    type: m.t === 'N' ? 'Non-veg' : 'Veg', region: m.r || null, meal_type: m.b, serving_g: m.s,
    kcal_100: m.p1[0], protein_100: m.p1[1], carbs_100: m.p1[2], fat_100: m.p1[3],
    fibre_100: m.p1[4], iron_100: m.p1[5], calcium_100: m.p1[6],
    kcal_serv: s[0], protein_serv: s[1], carbs_serv: s[2], fat_serv: s[3],
    fibre_serv: s[4], iron_serv: s[5], calcium_serv: s[6],
    health_score: m.hs, health_reason: m.hsr, mood_score: m.ms, mood_profile: m.mp, mood_reason: m.msr,
    calming: m.m3[0], energizing: m.m3[1], balanced: m.m3[2],
    gi: m.gi, gl: m.gl, cost_per_serving: m.cps, diet_goal: m.dg, tip: m.tip
  };
});
for (const c of chunk(rows, 500)) {
  const { error } = await db.from('nn_meals').upsert(c, { onConflict: 'id' });
  if (error) { console.error('meals upsert', error); process.exit(1); }
}
console.log('Upserted meals');

// ---- replace ingredients ----
await db.from('nn_meal_ingredients').delete().neq('meal_id', -1);
const ing = [];
for (const m of meals) (m.ingq || []).forEach((x, idx) =>
  ing.push({ meal_id: m.i, position: idx, name: x[0], grams: x[1], cost: x[2] }));
for (const c of chunk(ing, 1000)) {
  const { error } = await db.from('nn_meal_ingredients').insert(c);
  if (error) { console.error('ingredients insert', error); process.exit(1); }
}
console.log('Inserted', ing.length, 'ingredient rows. Done.');
