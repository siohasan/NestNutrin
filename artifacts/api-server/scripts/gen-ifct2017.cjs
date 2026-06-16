// Regenerate src/data/ifct2017.ts from the IFCT 2017 source spreadsheet.
//
//   node scripts/gen-ifct2017.cjs <path-to-IFCT2017_NestNutrin_Database.xlsx>
//
// Reads the "IFCT2017_Database" sheet (528 Indian foods, ICMR-NIN 2017) and
// emits the bundled lookup table in the app's FoodNutrients units:
//   • macros/minerals/vitamins copied as-is (kcal, g, mg)
//   • amino acids converted from IFCT's g/100g-protein to mg/100g-food (×protein×10)
//   • omega-3 (ala/epa/dha) = 0 — IFCT does not tabulate fatty-acid fractions
//   • Energy recomputed via Atwater (4/4/9) when the source value is missing or
//     deviates >30% from the macros (catches stray data-entry errors)
// Requires the `xlsx` package on the resolution path (run from the monorepo).

const path = require("path");
const fs = require("fs");
const XLSX = require("xlsx");

const src = process.argv[2];
if (!src) {
  console.error("usage: node scripts/gen-ifct2017.cjs <xlsx>");
  process.exit(1);
}

const wb = XLSX.readFile(src);
const rows = XLSX.utils.sheet_to_json(wb.Sheets["IFCT2017_Database"], { header: 1, defval: null });
const H = rows[0];
const idx = (l) => H.indexOf(l);
const col = {
  code: 0, name: 1, group: 2,
  kcal: idx("Energy (kcal)"), protein: idx("Protein (g)"), fat: idx("Total Fat (g)"),
  carbs: idx("Available CHO (g)"), fiber: idx("Total Dietary Fibre (g)"), sodium: idx("Sodium (mg)"),
  b6: idx("Vitamin B6 (mg)"), magnesium: idx("Magnesium (mg)"), calcium: idx("Calcium (mg)"),
  iron: idx("Iron (mg)"), zinc: idx("Zinc (mg)"), vitc: idx("Vitamin C (mg)"),
  trp: idx("Tryptophan (g/100g protein)"), tyr: idx("Tyrosine (g/100g protein)"),
  phe: idx("Phenylalanine (g/100g protein)"), leu: idx("Leucine (g/100g protein)"),
  ile: idx("Isoleucine (g/100g protein)"), val: idx("Valine (g/100g protein)"),
};
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const searchName = (raw) => String(raw || "").replace(/\([^)]*\)/g, " ").replace(/\b\w*\d+\b/g, " ")
  .toLowerCase().replace(/[^a-z, ]/g, " ").replace(/\s+/g, " ").trim();

const out = [];
let corrected = 0;
for (let i = 1; i < rows.length; i++) {
  const r = rows[i];
  if (!r || !r[col.name]) continue;
  const protein = num(r[col.protein]), fat = num(r[col.fat]), carbs = num(r[col.carbs]);
  const amino = (c) => Math.round(num(r[c]) * protein * 10 * 100) / 100;
  let kcal = num(r[col.kcal]);
  const atwater = 4 * protein + 4 * carbs + 9 * fat;
  if (atwater > 10 && (kcal <= 0 || Math.abs(kcal - atwater) > 0.3 * atwater)) {
    kcal = Math.round(atwater * 10) / 10;
    corrected++;
  }
  out.push({
    code: r[col.code], name: r[col.name], group: r[col.group], s: searchName(r[col.name]),
    n: {
      kcal, protein, fat, carbs, fiber: num(r[col.fiber]), sodium: num(r[col.sodium]),
      b6: num(r[col.b6]), magnesium: num(r[col.magnesium]), calcium: num(r[col.calcium]),
      iron: num(r[col.iron]), zinc: num(r[col.zinc]), vitc: num(r[col.vitc]),
      trp: amino(col.trp), tyr: amino(col.tyr), phe: amino(col.phe),
      leu: amino(col.leu), ile: amino(col.ile), val: amino(col.val), ala: 0, epa: 0, dha: 0,
    },
  });
}

const header =
  "// AUTO-GENERATED from IFCT2017_NestNutrin_Database.xlsx — do not edit by hand.\n" +
  `// Indian Food Composition Tables 2017 (ICMR-NIN). ${out.length} foods.\n` +
  "// Per 100 g edible portion, in the app's FoodNutrients units (kcal, g, mg).\n" +
  "// Amino acids converted from IFCT g/100g-protein to mg/100g-food. omega-3\n" +
  "// (ala/epa/dha) = 0 (IFCT doesn't tabulate them). Energy recomputed via Atwater\n" +
  "// (4/4/9) where the source value was missing or deviated >30% (stray errors).\n" +
  "export interface IfctFood { code: string; name: string; group: string; s: string; n: Record<string, number>; }\n" +
  "export const IFCT_FOODS: IfctFood[] = ";

const dest = path.join(__dirname, "..", "src", "data", "ifct2017.ts");
fs.writeFileSync(dest, header + JSON.stringify(out) + ";\n");
console.log(`wrote ${out.length} foods to ${dest}; energy-corrected ${corrected} rows`);
