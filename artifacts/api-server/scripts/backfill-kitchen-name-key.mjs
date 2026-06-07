// One-time backfill: populate kitchen_items.name_key = canonicalize(name) for
// every existing row. The canonical key is computed in JS (Postgres can't
// reproduce the TS logic), then written back via a single bulk UPDATE per chunk
// through the Supabase Management API.
//
// The canonicalize() below MUST mirror src/utils/canonicalize.ts. It is embedded
// (not imported) because this is a one-shot migration script and the api-server
// is authored in TypeScript. After running, runtime inserts keep name_key in
// sync via the shared util.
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
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}: ${text}`);
  }
  return JSON.parse(text);
}

// ── canonicalize() — mirror of src/utils/canonicalize.ts ────────────────────
const NAME_ALIASES = [
  [/\b(?:ind|indian)?\s*veal(?:\s+(?:boneless|with\s+bone|cubes|mince))?\b/, "beef"],
  [/\bpath?iri(?:\s+(?:powder|podi|flour))?\b/, "rice flour"],
];
const VARIANT_ALIASES = [
  [/\b(?:sambar onion|chinna vengayam|madras onion|pearl onion|shallot)\b/, "small onion"],
];
const NOISE =
  /\b(?:organic|fresh|farm|farmfresh|premium|pack|packet|packed|brand|branded|loose|natural|imported|local|grade|quality|value|economy|family|combo|assorted|select|big|large|jumbo|xl|xxl|extra)\b/g;
const SIZE_TOKENS =
  /\b\d+(?:\.\d+)?\s?(?:kgs?|kilograms?|kilo|gm?s?|grams?|mg|ltrs?|litres?|liters?|l|millilitres?|milliliters?|ml|pcs?|pieces?|packs?|packets?|dozen|nos?)\b/g;
const PLURAL_GUARD = new Set([
  "peas", "oats", "greens", "lentils", "molasses", "hummus", "couscous",
  "asparagus", "watercress",
]);
function singularizeHead(s) {
  if (!s) return s;
  const parts = s.split(" ");
  const i = parts.length - 1;
  const w = parts[i];
  if (!w || w.length <= 3) return s;
  if (PLURAL_GUARD.has(w)) return s;
  if (/(?:ss|us|is)$/.test(w)) return s;
  let sing = w;
  if (/ies$/.test(w)) sing = w.slice(0, -3) + "y";
  else if (/(?:ches|shes|xes|zes|ses)$/.test(w)) sing = w.slice(0, -2);
  else if (/oes$/.test(w)) sing = w.slice(0, -2);
  else if (/s$/.test(w)) sing = w.slice(0, -1);
  if (sing === w) return s;
  parts[i] = sing;
  return parts.join(" ");
}
function canonicalize(raw) {
  let cleaned = (raw ?? "")
    .toLowerCase()
    .replace(/[®©™]/g, "")
    .replace(SIZE_TOKENS, " ")
    .replace(NOISE, " ")
    // Parens -> spaces (contents kept) so "(Split)"/"(Whole)" stay distinct.
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return (raw ?? "").toLowerCase().trim();
  for (const [pat, repl] of NAME_ALIASES) if (pat.test(cleaned)) return repl;
  cleaned = singularizeHead(cleaned);
  for (const [pat, repl] of VARIANT_ALIASES) if (pat.test(cleaned)) return repl;
  return cleaned;
}

// ── backfill ────────────────────────────────────────────────────────────────
const rows = await runSql("SELECT id, name FROM kitchen_items;");
console.log(`Fetched ${rows.length} rows`);

const updates = rows
  .filter((r) => r.id && r.name != null)
  .map((r) => ({ id: r.id, key: canonicalize(r.name) }));

const CHUNK = 400;
let done = 0;
for (let i = 0; i < updates.length; i += CHUNK) {
  const chunk = updates.slice(i, i + CHUNK);
  // name_key values only contain [a-z0-9 ] (sanitised by canonicalize) and ids
  // are uuids, so embedding them directly is safe.
  const values = chunk
    .map((u) => `('${u.id}'::uuid, '${u.key.replace(/'/g, "''")}')`)
    .join(",");
  const sql = `UPDATE kitchen_items AS k SET name_key = v.nk
    FROM (VALUES ${values}) AS v(id, nk) WHERE k.id = v.id;`;
  await runSql(sql);
  done += chunk.length;
  console.log(`Updated ${done}/${updates.length}`);
}
console.log("Backfill complete.");
