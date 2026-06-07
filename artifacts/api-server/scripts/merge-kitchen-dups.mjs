// One-time merge of duplicate kitchen_items rows that now share a (user_id,
// name_key). For each group:
//   - survivor = row with the largest qty (ties -> smallest id, stable).
//   - if every row in the group shares ONE normalised unit, the survivor's qty
//     becomes the sum (true restock total) and keeps that unit.
//   - if units are mixed (kg + pcs, etc.) summing would be meaningless, so the
//     survivor keeps its own qty + unit and the others are simply dropped.
// Non-survivors are deleted. Run AFTER the name_key backfill and BEFORE adding
// the unique index.
//
// Requires env: VITE_SUPABASE_URL, SUPABASE_ACCESS_TOKEN.

const url = process.env.VITE_SUPABASE_URL;
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!url || !token) {
  console.error("Missing VITE_SUPABASE_URL or SUPABASE_ACCESS_TOKEN");
  process.exit(1);
}
const ref = new URL(url).hostname.split(".")[0];

async function runSql(query) {
  const resp = await fetch(
    `https://api.supabase.com/v1/projects/${ref}/database/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query }),
    },
  );
  const text = await resp.text();
  if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${text}`);
  return text ? JSON.parse(text) : [];
}

function normUnit(u) {
  const s = (u ?? "").toString().trim().toLowerCase();
  if (!s) return "";
  if (/^(kg|kgs|kilo|kilogram|kilograms)$/.test(s)) return "kg";
  if (/^(g|gm|gms|gram|grams)$/.test(s)) return "g";
  if (/^(l|ltr|ltrs|litre|litres|liter|liters)$/.test(s)) return "l";
  if (/^(ml|millilitre|millilitres|milliliter|milliliters)$/.test(s)) return "ml";
  if (/^(pc|pcs|piece|pieces|no|nos)$/.test(s)) return "pcs";
  if (/^(pack|packs|packet|packets)$/.test(s)) return "pack";
  return s;
}

const rows = await runSql(
  "SELECT id, user_id, name_key, qty, qty_unit FROM kitchen_items WHERE name_key IS NOT NULL AND name_key <> '';",
);

const groups = new Map();
for (const r of rows) {
  const k = `${r.user_id}\u0000${r.name_key}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(r);
}

const updates = []; // { id, qty, unit }
const deletes = []; // id
let summed = 0;
let kept = 0;

for (const [, g] of groups) {
  if (g.length < 2) continue;
  const withQty = g.map((r) => ({
    ...r,
    n: Number(r.qty) || 0,
    nu: normUnit(r.qty_unit),
  }));
  // survivor: largest qty, then smallest id (stable)
  withQty.sort((a, b) => (b.n - a.n) || (a.id < b.id ? -1 : 1));
  const survivor = withQty[0];
  const units = new Set(withQty.map((r) => r.nu));
  const uniform = units.size === 1;
  let newQty = survivor.n;
  let newUnit = survivor.qty_unit;
  if (uniform) {
    newQty = withQty.reduce((s, r) => s + r.n, 0);
    newUnit = survivor.qty_unit;
    summed++;
  } else {
    kept++;
  }
  updates.push({ id: survivor.id, qty: newQty, unit: newUnit });
  for (const r of withQty.slice(1)) deletes.push(r.id);
  console.log(
    `${survivor.name_key} | rows=${g.length} | ${uniform ? `SUM=${newQty}` : `KEEP max=${newQty} ${newUnit ?? ""}`} | units=[${[...units].join(",")}]`,
  );
}

console.log(
  `\nGroups merged: ${updates.length} (summed=${summed}, kept-max=${kept}); rows to delete: ${deletes.length}`,
);

if (!process.argv.includes("--apply")) {
  console.log("\nDRY RUN. Re-run with --apply to execute.");
  process.exit(0);
}

// Apply survivor qty/unit updates first, then delete losers.
for (const u of updates) {
  const unit = u.unit == null ? "NULL" : `'${String(u.unit).replace(/'/g, "''")}'`;
  await runSql(
    `UPDATE kitchen_items SET qty = ${u.qty}, qty_unit = ${unit} WHERE id = '${u.id}'::uuid;`,
  );
}
const CHUNK = 200;
for (let i = 0; i < deletes.length; i += CHUNK) {
  const ids = deletes.slice(i, i + CHUNK).map((d) => `'${d}'::uuid`).join(",");
  await runSql(`DELETE FROM kitchen_items WHERE id IN (${ids});`);
}
console.log("Merge applied.");
