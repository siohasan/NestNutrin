import { createClient } from "@supabase/supabase-js";
import { getPriceBookMap } from "../src/utils/priceLookup";

const supabase = createClient(
  (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL)!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

const NAMES = ["Malabar Pattiri", "Shrimp Alfredo", "Classic Fudge Brownies", "Roasted Vegetable Lasagna"];
const INR_PER: Record<string, number> = { INR: 1, AED: 25.34, USD: 93, EUR: 89, GBP: 104 };
function toInr(a: number, c?: string) { return a * (INR_PER[(c || "INR").toUpperCase()] ?? 1); }

async function run() {
  for (const nm of NAMES) {
    const { data: recs } = await supabase
      .from("imported_recipes")
      .select("id, user_id, name")
      .ilike("name", `%${nm}%`);
    for (const r of recs ?? []) {
      const book = await getPriceBookMap(r.user_id);
      const { data: ings } = await supabase
        .from("imported_recipe_ingredients")
        .select("name, grams")
        .eq("recipe_id", r.id);
      console.log(`\n=== ${r.name} ===`);
      for (const ing of ings ?? []) {
        const k = ing.name.toLowerCase().trim();
        let mk: string | null = null;
        let row = book.get(k);
        if (row) mk = k;
        if (!row) {
          for (const [bk, rr] of book) {
            if (!bk) continue;
            if (k.includes(bk) || bk.includes(k)) { row = rr; mk = bk; break; }
          }
        }
        const priceInr = row ? toInr(row.price, row.currency) : 0;
        const grams = Number(ing.grams) || 0;
        let cost = 0;
        if (row) {
          if (row.unit === "kg" || row.unit === "l") cost = (priceInr * grams) / 1000;
          else if (row.unit === "g" || row.unit === "ml") cost = priceInr * grams;
          else if (row.unit === "piece") cost = (priceInr * grams) / 50;
          else if (row.unit === "bunch") cost = (priceInr * grams) / 100;
        }
        console.log(`  ${grams}g ${ing.name}  ->  ${mk ? `[${mk}] ${row!.price}${row!.currency}/${row!.unit}` : "NO MATCH"}  = ${Math.round(cost * 100) / 100} INR`);
      }
    }
  }
}
run().catch((e) => { console.error(e); process.exit(1); });
