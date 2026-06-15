import { Router, type IRouter } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import {
  parseIngredient,
  lookupIngredient,
  calcFamilyRDA,
  PULSE_NUTRIENTS,
  type PulseNutrientKey,
  type PulseTargets,
} from "../lib/nutritionCompute";
import { getPriceBookMap, costForIngredient } from "../utils/priceLookup";
import {
  consumableGrams,
  contribution,
  nutrientGap,
  rankSuggestions,
  type PartialNutrients,
  type SuggestionInput,
} from "../lib/nutritionPulseMath";

const router: IRouter = Router();

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_WINDOW = 90;

// Receipt categories that are provisions but not eaten — never count toward
// micronutrient intake. is_provision already excludes clothing/electronics, but
// cleaning/hygiene consumables slip through as "provision".
const NONFOOD_CATEGORIES = new Set(
  ["Cleaning & Hygiene", "Personal Care", "Household"].map((s) => s.toLowerCase()),
);

// Curated cost-effective, micronutrient-dense foods used to suggest what to buy
// for the nutrients the family is short on. Per-100g density is resolved through
// the SAME USDA cache path as everything else; price comes from the user's price
// book. weeklyQtyG is a realistic weekly family serving for that food.
interface Candidate {
  food: string;
  veg: boolean;
  emoji: string;
  weeklyQtyG: number;
}
const CANDIDATES: Candidate[] = [
  { food: "Spinach", veg: true, emoji: "🥬", weeklyQtyG: 700 },
  { food: "Sesame seeds", veg: true, emoji: "🌰", weeklyQtyG: 200 },
  { food: "Amaranth leaves", veg: true, emoji: "🌿", weeklyQtyG: 500 },
  { food: "Finger millet", veg: true, emoji: "🌾", weeklyQtyG: 500 },
  { food: "Toor dal", veg: true, emoji: "🫘", weeklyQtyG: 700 },
  { food: "Chickpeas", veg: true, emoji: "🫛", weeklyQtyG: 500 },
  { food: "Yogurt", veg: true, emoji: "🥛", weeklyQtyG: 1000 },
  { food: "Paneer", veg: true, emoji: "🧀", weeklyQtyG: 400 },
  { food: "Almonds", veg: true, emoji: "🌰", weeklyQtyG: 200 },
  { food: "Pumpkin seeds", veg: true, emoji: "🎃", weeklyQtyG: 150 },
  { food: "Guava", veg: true, emoji: "🍈", weeklyQtyG: 700 },
  { food: "Lemon", veg: true, emoji: "🍋", weeklyQtyG: 300 },
  { food: "Pearl millet", veg: true, emoji: "🌾", weeklyQtyG: 500 },
  { food: "Egg", veg: false, emoji: "🥚", weeklyQtyG: 700 },
  { food: "Sardine", veg: false, emoji: "🐟", weeklyQtyG: 400 },
  { food: "Prawns", veg: false, emoji: "🦐", weeklyQtyG: 400 },
  { food: "Chicken liver", veg: false, emoji: "🍗", weeklyQtyG: 250 },
];

/** Pull the six Nutrition Pulse micros out of a FoodNutrients-shaped object. */
function micros(n: {
  calcium: number; iron: number; fiber: number;
  zinc: number; magnesium: number; vitc: number;
}): PartialNutrients {
  return {
    calcium: n.calcium, iron: n.iron, fiber: n.fiber,
    zinc: n.zinc, magnesium: n.magnesium, vitc: n.vitc,
  };
}

interface ReceiptItemRow {
  name: string | null;
  quantity: number | null;
  unit: string | null;
  is_provision: boolean | null;
  category: string | null;
  receipt_id: string;
}

/**
 * GET /api/nutrition-pulse?window=90&diet=all|veg|nonveg
 * Live family micronutrient dashboard driven by receipt_items.
 */
router.get(
  "/nutrition-pulse",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const userId = req.userId!;
    const window = Math.min(
      365,
      Math.max(7, Number(req.query.window) || DEFAULT_WINDOW),
    );
    const dietParam = String(req.query.diet ?? "all").toLowerCase();
    const diet: "all" | "veg" | "nonveg" =
      dietParam === "veg" ? "veg" : dietParam === "nonveg" ? "nonveg" : "all";

    const windowStartMs = Date.now() - window * DAY_MS;
    const windowStartIso = new Date(windowStartMs).toISOString();

    // ── Family daily RDA (Σ members, like family TDEE) ───────────────────────
    const { data: members } = await supabaseAdmin
      .from("household_members")
      .select("age,gender")
      .eq("user_id", userId);
    const memberList = members ?? [];
    const dailyTarget: PulseTargets = calcFamilyRDA(memberList);

    // ── Receipts in window ───────────────────────────────────────────────────
    const { data: scans } = await supabaseAdmin
      .from("receipt_scans")
      .select("id,scanned_at")
      .eq("user_id", userId)
      .gte("scanned_at", windowStartIso)
      .order("scanned_at", { ascending: true });
    const scanIds = (scans ?? []).map((s) => s.id);

    // Days elapsed = span from the earliest receipt in the window to now (so a
    // user who started 10 days ago is paced against 10 days, not 90). Defaults
    // to the full window when there are no receipts yet.
    let daysElapsed = window;
    if (scans && scans.length > 0) {
      const earliest = Math.max(
        windowStartMs,
        new Date(scans[0]!.scanned_at as string).getTime(),
      );
      daysElapsed = Math.min(window, Math.max(1, Math.ceil((Date.now() - earliest) / DAY_MS)));
    }

    // ── Accumulate intake across provision food items ────────────────────────
    const intake: PulseTargets = {
      calcium: 0, iron: 0, fiber: 0, zinc: 0, magnesium: 0, vitc: 0,
    };
    let matchedItems = 0;
    let sawNewMicro = false; // calcium/iron/zinc/vitc > 0 ⇒ pulse migration applied

    if (scanIds.length > 0) {
      const { data: items } = await supabaseAdmin
        .from("receipt_items")
        .select("name,quantity,unit,is_provision,category,receipt_id")
        .in("receipt_id", scanIds);

      for (const raw of (items ?? []) as ReceiptItemRow[]) {
        if (!raw.is_provision) continue;
        if (raw.category && NONFOOD_CATEGORIES.has(raw.category.toLowerCase())) continue;
        const name = (raw.name ?? "").trim();
        if (!name) continue;

        // Reuse parseIngredient for the unit→grams conversion, then apply the
        // waste tolerance before the nutrition lookup.
        const qty = Number(raw.quantity ?? 1) || 1;
        const unit = (raw.unit ?? "").trim();
        const parsed = parseIngredient(`${name} ${qty} ${unit}`.trim());
        if (!parsed) continue;
        const grams = consumableGrams(parsed.grams);
        if (grams <= 0) continue;

        const n = await lookupIngredient(parsed.name, { needMicros: true });
        if (!n) continue;
        matchedItems++;
        if (n.calcium > 0 || n.iron > 0 || n.zinc > 0 || n.vitc > 0) sawNewMicro = true;

        for (const { key } of PULSE_NUTRIENTS) {
          intake[key] += contribution((micros(n)[key] ?? 0), grams);
        }
      }
    }

    // ── Per-nutrient gap vs pace target ──────────────────────────────────────
    const nutrients = PULSE_NUTRIENTS.map((meta) => {
      const gap = nutrientGap(intake[meta.key], dailyTarget[meta.key], daysElapsed);
      return {
        key: meta.key,
        label: meta.label,
        unit: meta.unit,
        intake: Math.round(gap.intake),
        daily_family_target: Math.round(dailyTarget[meta.key]),
        pace_target: Math.round(gap.paceTarget),
        pct: Math.round(gap.pct * 100) / 100,
        status: gap.status,
        deficit: Math.round(gap.deficit),
      };
    });

    // Weakest nutrient (lowest pct, only among those with a real target) → hero.
    const weakest = nutrients
      .filter((n) => n.pace_target > 0)
      .reduce<(typeof nutrients)[number] | null>(
        (lo, n) => (lo === null || n.pct < lo.pct ? n : lo),
        null,
      );

    // Deficits for the currently-short nutrients only.
    const deficits: PartialNutrients = {};
    for (const n of nutrients) {
      if (n.status === "short" && n.deficit > 0) deficits[n.key as PulseNutrientKey] = n.deficit;
    }

    // ── Cost-effective food suggestions for the short nutrients ──────────────
    let suggestions: ReturnType<typeof rankSuggestions> = [];
    if (Object.keys(deficits).length > 0) {
      const pool = CANDIDATES.filter((c) =>
        diet === "all" ? true : diet === "veg" ? c.veg : !c.veg,
      );
      const book = await getPriceBookMap(userId);
      const inputs: SuggestionInput[] = [];
      for (const c of pool) {
        const n = await lookupIngredient(c.food, { needMicros: true });
        if (!n) continue;
        const { cost } = costForIngredient(c.food, c.weeklyQtyG, book);
        inputs.push({
          food: c.food,
          veg: c.veg,
          emoji: c.emoji,
          per100g: micros(n),
          weeklyQtyG: c.weeklyQtyG,
          weeklyCostInr: cost == null ? null : Math.round(cost * 100) / 100,
        });
      }
      suggestions = rankSuggestions(inputs, deficits)
        .slice(0, 8)
        .map((s) => ({
          ...s,
          closes: Object.fromEntries(
            Object.entries(s.closes).map(([k, v]) => [k, Math.round(v)]),
          ) as PartialNutrients,
        }));
    }

    res.json({
      window_days: window,
      days_elapsed: daysElapsed,
      member_count: memberList.length,
      // false ⇒ nutrition_pulse_migration.sql not applied yet (micros read 0).
      cache_ready: matchedItems === 0 ? true : sawNewMicro,
      nutrients,
      weakest: weakest?.key ?? null,
      diet,
      suggestions,
    });
  },
);

export default router;
