// Regenerate src/data/ifct2017.ts from the IFCT 2017 source spreadsheet.
//
//   USDA_API_KEY=... node scripts/gen-ifct2017.cjs <path-to-...Database.xlsx>
//
// Reads the "IFCT2017_Database" sheet (528 Indian foods, ICMR-NIN 2017) and
// emits the bundled lookup table in the app's FoodNutrients units:
//   • macros / minerals / vitamins copied as-is (kcal, g, mg)
//   • amino acids converted from IFCT g/100g-protein to mg/100g-food (×protein×10)
//   • antioxidants: Vitamin E (mg) + Selenium (µg) from IFCT; Vitamin A as RAE
//     (µg, includes plant carotene) from USDA where matched, else IFCT retinol
//   • omega-3 (ala/epa/dha, mg/100g): from USDA FoodData Central for the
//     fish/meat/egg/nut/seed/legume groups (oil & supplement matches rejected),
//     then overridden by a small curated USDA-SR-Legacy table for the foods that
//     matter most (Indian fish species, oily fish, nuts/seeds); 0 elsewhere
//   • Energy recomputed via Atwater (4/4/9) when the source value is missing or
//     deviates >30% from the macros (catches stray data-entry errors)
// USDA lookups are skipped when USDA_API_KEY is unset (omega-3 stays 0, vitamin A
// stays IFCT retinol). Requires the `xlsx` package on the resolution path.

const path = require("path");
const fs = require("fs");
const XLSX = require("xlsx");

const src = process.argv[2];
if (!src) {
  console.error("usage: USDA_API_KEY=... node scripts/gen-ifct2017.cjs <xlsx>");
  process.exit(1);
}
const KEY = process.env.USDA_API_KEY || "";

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
  vite: idx("Vitamin E (mg)"), vita: idx("Retinol Vit A (ug)"), selenium: idx("Selenium (ug)"),
  trp: idx("Tryptophan (g/100g protein)"), tyr: idx("Tyrosine (g/100g protein)"),
  phe: idx("Phenylalanine (g/100g protein)"), leu: idx("Leucine (g/100g protein)"),
  ile: idx("Isoleucine (g/100g protein)"), val: idx("Valine (g/100g protein)"),
};
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const searchName = (raw) => String(raw || "").replace(/\([^)]*\)/g, " ").replace(/\b\w*\d+\b/g, " ")
  .toLowerCase().replace(/[^a-z, ]/g, " ").replace(/\s+/g, " ").trim();

const OMEGA_GROUPS = new Set([
  "Nuts & Oil Seeds", "Egg & Egg Products", "Poultry", "Animal Meat", "Marine Fish",
  "Marine Shellfish", "Marine Mollusks", "Fresh Water Fish & Shellfish", "Grain Legumes",
  "Condiments & Spices",
]);
// Curated omega-3 (mg/100g edible), USDA SR Legacy reference values, by IFCT code.
const CURATED_OMEGA = {
  P071: { epa: 470, dha: 510 }, P034: { epa: 504, dha: 699 }, P084: { epa: 47, dha: 223 },
  P085: { epa: 47, dha: 223 }, P017: { epa: 600, dha: 1200 }, P055: { epa: 130, dha: 230 },
  P056: { epa: 130, dha: 230 }, P057: { epa: 130, dha: 230 }, P068: { ala: 110, epa: 690, dha: 1460 },
  S002: { epa: 100, dha: 200 }, S008: { epa: 145, dha: 122 }, S009: { epa: 145, dha: 122 },
  S010: { epa: 145, dha: 122 }, Q007: { epa: 145, dha: 122 }, Q008: { epa: 145, dha: 122 },
  H021: { ala: 9080 }, H014: { ala: 22800 }, B024: { ala: 1330 }, B025: { ala: 1330 },
  M001: { ala: 35, dha: 37 }, M004: { ala: 35, dha: 37 }, M008: { ala: 35, dha: 37 }, M009: { ala: 35, dha: 37 },
};

async function usda(query, headword, wantOmega) {
  if (!KEY) return null;
  try {
    const url = `https://api.nal.usda.gov/fdc/v1/foods/search?query=${encodeURIComponent(query)}&pageSize=5&api_key=${KEY}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const j = await res.json();
    const foods = j.foods || [];
    if (!foods.length) return null;
    const ord = (t) => ({ "SR Legacy": 0, "Foundation": 1, "Survey (FNDDS)": 2, "Branded": 4 }[t] ?? 3);
    foods.sort((a, b) => ord(a.dataType) - ord(b.dataType));
    const f = foods[0];
    const desc = String(f.description || "").toLowerCase();
    if (headword && !desc.includes(headword)) return null;
    if (/\boil\b|supplement|concentrate|powder|capsule/.test(desc)) return null;
    const find = (ids, nums) => {
      for (const n of f.foodNutrients || []) {
        if (n.nutrientId && ids.includes(n.nutrientId)) return Number(n.value || 0);
        if (n.nutrientNumber && nums.includes(n.nutrientNumber)) return Number(n.value || 0);
      }
      return 0;
    };
    const o = wantOmega
      ? { ala: find([1404], ["851"]) * 1000, epa: find([1278], ["629"]) * 1000, dha: find([1272], ["621"]) * 1000 }
      : null;
    return { o, vitaRae: find([1106], ["320"]) };
  } catch (e) {
    return null;
  }
}

(async () => {
  const base = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || !r[col.name]) continue;
    const protein = num(r[col.protein]), fat = num(r[col.fat]), carbs = num(r[col.carbs]);
    const amino = (c) => Math.round(num(r[c]) * protein * 10 * 100) / 100;
    let kcal = num(r[col.kcal]);
    const atw = 4 * protein + 4 * carbs + 9 * fat;
    if (atw > 10 && (kcal <= 0 || Math.abs(kcal - atw) > 0.3 * atw)) kcal = Math.round(atw * 10) / 10;
    base.push({
      food: {
        code: r[col.code], name: r[col.name], group: r[col.group], s: searchName(r[col.name]),
        n: {
          kcal, protein, fat, carbs, fiber: num(r[col.fiber]), sodium: num(r[col.sodium]),
          b6: num(r[col.b6]), magnesium: num(r[col.magnesium]), calcium: num(r[col.calcium]),
          iron: num(r[col.iron]), zinc: num(r[col.zinc]), vitc: num(r[col.vitc]),
          vite: num(r[col.vite]), vita: num(r[col.vita]), selenium: num(r[col.selenium]),
          trp: amino(col.trp), tyr: amino(col.tyr), phe: amino(col.phe),
          leu: amino(col.leu), ile: amino(col.ile), val: amino(col.val), ala: 0, epa: 0, dha: 0,
        },
      },
    });
  }

  if (KEY) {
    console.log(`querying USDA for ${base.length} foods (omega-3 + vitamin A RAE)...`);
    let done = 0; const LIM = 8;
    async function worker(q) {
      while (q.length) {
        const b = q.shift();
        const head = b.food.s.split(/[ ,]/)[0];
        const query = b.food.s.split(",")[0].trim() || b.food.s;
        const wantO = OMEGA_GROUPS.has(b.food.group);
        const u = await usda(query, head, wantO);
        done++;
        if (u) {
          if (wantO && u.o) {
            const tot = u.o.ala + u.o.epa + u.o.dha;
            if (tot > 0 && tot <= 5000) {
              b.food.n.ala = Math.round(u.o.ala * 100) / 100;
              b.food.n.epa = Math.round(u.o.epa * 100) / 100;
              b.food.n.dha = Math.round(u.o.dha * 100) / 100;
            }
          }
          if (u.vitaRae > 0) b.food.n.vita = Math.round(u.vitaRae * 100) / 100;
        }
        if (done % 100 === 0) console.log(`  ${done}/${base.length}`);
      }
    }
    await Promise.all(Array.from({ length: LIM }, () => worker(base.slice())));
  } else {
    console.log("USDA_API_KEY unset — skipping omega-3 / vitamin-A RAE (omega-3 stays 0).");
  }

  // Curated omega-3 overrides for the foods that matter most.
  const byCode = new Map(base.map((b) => [b.food.code, b.food]));
  for (const [code, o] of Object.entries(CURATED_OMEGA)) {
    const f = byCode.get(code);
    if (f) { f.n.ala = o.ala ?? 0; f.n.epa = o.epa ?? 0; f.n.dha = o.dha ?? 0; }
  }

  const out = base.map((b) => b.food);
  const header =
    "// AUTO-GENERATED from IFCT2017_NestNutrin_Database.xlsx — do not edit by hand.\n" +
    `// Indian Food Composition Tables 2017 (ICMR-NIN). ${out.length} foods.\n` +
    "// Per 100 g edible portion (kcal, g, mg; vita/selenium in ug).\n" +
    "// Amino acids: IFCT g/100g-protein -> mg/100g-food. vite/selenium: IFCT.\n" +
    "// omega-3 (ala/epa/dha, mg): USDA + curated table; 0 for non-omega-3 foods.\n" +
    "// vita: USDA Vitamin A RAE (incl. plant carotene) where matched, else IFCT retinol.\n" +
    "// Energy recomputed via Atwater (4/4/9) where source kcal deviated >30%.\n" +
    "export interface IfctFood { code: string; name: string; group: string; s: string; n: Record<string, number>; }\n" +
    "export const IFCT_FOODS: IfctFood[] = ";
  const dest = path.join(__dirname, "..", "src", "data", "ifct2017.ts");
  fs.writeFileSync(dest, header + JSON.stringify(out) + ";\n");
  console.log(`wrote ${out.length} foods to ${dest}`);
})();
