// Run arbitrary SQL against the project's Supabase via the Management API.
// (Direct Postgres routes don't work from this container — see
//  .agents/memory/supabase-ddl-from-replit.md.)
//
// Usage:
//   node scripts/supabase-sql.mjs "ALTER TABLE ..."
//   node scripts/supabase-sql.mjs --file path/to/query.sql
//   echo "SELECT 1" | node scripts/supabase-sql.mjs
//
// Requires env: VITE_SUPABASE_URL, SUPABASE_ACCESS_TOKEN.

import { readFileSync } from "node:fs";

const url = process.env.VITE_SUPABASE_URL;
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!url || !token) {
  console.error("Missing VITE_SUPABASE_URL or SUPABASE_ACCESS_TOKEN");
  process.exit(1);
}
const ref = new URL(url).hostname.split(".")[0];

async function readStdin() {
  let d = "";
  for await (const c of process.stdin) d += c;
  return d;
}

let sql;
const args = process.argv.slice(2);
if (args[0] === "--file") sql = readFileSync(args[1], "utf8");
else if (args.length) sql = args.join(" ");
else sql = await readStdin();

if (!sql || !sql.trim()) {
  console.error("No SQL provided");
  process.exit(1);
}

const resp = await fetch(
  `https://api.supabase.com/v1/projects/${ref}/database/query`,
  {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: sql }),
  },
);
const text = await resp.text();
console.log("HTTP", resp.status);
console.log(text);
if (!resp.ok) process.exit(1);
