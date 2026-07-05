import React, { useState, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useGetMealPlans, useUpsertMealPlan, useGenerateProvisionList, useGetProfile, useGetProvisionLists, useUpdateProvisionList, useGetRecipes, getGetProvisionListsQueryKey } from '@workspace/api-client-react';
import { computeMealCost, canon, type PriceEntry, type MealCost } from '@/lib/mealCost';
import type { MealPlan, ProvisionList, ProvisionListItem } from '@workspace/api-client-react';
import { format, addDays } from 'date-fns';
import { ShoppingBag, Plus, Minus, Flame, ChevronRight, ChevronLeft, Wand2, RefreshCw, Users, ChevronDown, Check, Share2, Pencil, Trash2, ExternalLink, Sparkles, SlidersHorizontal, Copy, ChefHat, Refrigerator, Loader2 } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { setPendingPlannerPick } from '@/lib/plannerHandoff';
import { trackShoppingClick, buildPartnerUrl, STORE_LABEL, type Store } from './shopping';
import { usePreferredProviders, getProviderMeta, buildProviderUrl, type UAEProvider } from '@/lib/uaeProviders';
import { useFirstPreferredProviderUrl } from '@/lib/preferredProvider';
import PreferredProviderChips from '@/components/PreferredProviderChips';
import PreferredIndiaProviderChips from '@/components/PreferredIndiaProviderChips';
import PreferredLankaProviderChips from '@/components/PreferredLankaProviderChips';
import PreferredPakistanProviderChips from '@/components/PreferredPakistanProviderChips';
import PreferredChinaProviderChips from '@/components/PreferredChinaProviderChips';
import PreferredKsaProviderChips from '@/components/PreferredKsaProviderChips';
import PreferredQatarProviderChips from '@/components/PreferredQatarProviderChips';
import PreferredOmanProviderChips from '@/components/PreferredOmanProviderChips';
import PreferredUsaProviderChips from '@/components/PreferredUsaProviderChips';
import PreferredCanadaProviderChips from '@/components/PreferredCanadaProviderChips';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useToast } from '@/hooks/use-toast';
import { MEAL_DB, SNACK_DB } from '@/lib/mealDB';
import { calculateTDEE } from '@/lib/nutrition';
import { supabase } from '@/lib/supabase';
import { API_PREFIX, isIOS } from '@/lib/apiBase';
import { availableStores, profileCountry, currencyForCountry } from '@/lib/region';
import aedSymbolUrl from '@assets/IMG_2379_1778592803706.jpeg';

const GEN_CULTURES = ['South Indian', 'North Indian', 'Kerala', 'Bengali', 'Gujarati', 'West Indian', 'East Indian', 'Pan-Indian'];
const GEN_CATEGORIES = ['All', 'Diabetic-friendly', 'Fat-loss', 'Muscle-gain', 'Pregnancy'];
const DIETS = ['Veg', 'Eggetarian', 'Vegan', 'Non-Veg'];
const ALLERGY_OPTS = ['Gluten', 'Dairy', 'Nuts', 'Soy', 'Egg'];
// Pack pricing is India-only (INR) so PackOffer.store is narrower than the
// partner Store type which also includes 'noon' (UAE).
type PackStore = 'instamart' | 'blinkit';

interface PackOffer {
  store: PackStore;
  pack_qty: number;
  pack_unit: string;
  packs_needed: number;
  unit_price: number;
  line_total: number;
}

const fmtUnit = (qty: number, unit: string) => `${qty} ${unit}`;

function PackChip({
  store,
  itemName,
  offer,
}: {
  store: PackStore;
  itemName: string;
  offer?: PackOffer;
}) {
  const label = store === 'instamart' ? 'Instamart' : 'Blinkit';
  const cls = store === 'instamart'
    ? 'bg-orange-500 hover:bg-orange-600 text-white'
    : 'bg-yellow-400 hover:bg-yellow-500 text-yellow-900';
  const url = buildPartnerUrl(store, itemName);
  const onClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    trackShoppingClick(store, itemName, 'grocery_list');
  };
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onClick}
      onAuxClick={onClick}
      className={`flex items-center justify-between gap-2 rounded-full pl-2 pr-2 py-0.5 text-[10px] font-bold transition-colors ${cls}`}
      title={`Buy on ${label}`}
    >
      <span className="flex items-center gap-1">
        {label}
        <ExternalLink size={9} />
      </span>
      {offer && (
        <span className="text-[10px] font-semibold opacity-95">
          {offer.packs_needed > 0 && (
            <>
              {offer.packs_needed}×{fmtUnit(offer.pack_qty, offer.pack_unit)} ·{' '}
            </>
          )}
          ₹{offer.line_total > 0 ? offer.line_total : offer.unit_price}
        </span>
      )}
    </a>
  );
}

const MEAL_TYPES = ['Breakfast', 'Lunch', 'Snack', 'Dinner'] as const;
const MEAL_ABBR: Record<'Breakfast' | 'Lunch' | 'Snack' | 'Dinner', string> = {
  Breakfast: 'BF', Lunch: 'LU', Snack: 'SN', Dinner: 'DN',
};
type MealType = typeof MEAL_TYPES[number];

// ─── Leftovers / batch-cook helpers ──────────────────────────────
// A leftover slot is encoded by appending a fixed suffix to the meal name.
// Storing it inline avoids a schema change while keeping the user's daily
// plan a plain set of strings — kcal/cost/picker lookups all strip the
// suffix via baseMealName() before resolving the underlying recipe.
const LEFTOVER_TAG = ' (Leftovers)';
function isLeftover(name: string | null | undefined): boolean {
  return !!name && name.endsWith(LEFTOVER_TAG);
}
function baseMealName(name: string): string {
  return isLeftover(name) ? name.slice(0, -LEFTOVER_TAG.length) : name;
}
// Split a combined dish like "Dosa and Tomato Chutney" / "Idli & Sambar" /
// "Chapati + Curry" into its component dishes so each component can be
// individually marked as a leftover. Operates on the base name (suffix
// stripped) so leftover dishes are split the same way as fresh ones.
function splitComponents(name: string): string[] {
  return baseMealName(name)
    .split(/\s+(?:and|&|\+)\s+|\s*,\s*/i)
    .map(s => s.trim())
    .filter(Boolean);
}
// Split a slot string preserving per-component leftover state. A slot may
// mix fresh + leftover components, e.g. "Egg Curry (Leftovers), Chapati"
// after the user clicks "+ Add" on a carried-forward leftover.
function splitComponentsTagged(name: string): Array<{ base: string; leftover: boolean }> {
  return name
    .split(/\s+(?:and|&|\+)\s+|\s*,\s*/i)
    .map(s => s.trim())
    .filter(Boolean)
    .map(c => isLeftover(c)
      ? { base: c.slice(0, -LEFTOVER_TAG.length), leftover: true }
      : { base: c, leftover: false });
}
function hasLeftoverComponent(name: string | null | undefined): boolean {
  return !!name && splitComponentsTagged(name).some(c => c.leftover);
}

const QUICK_ADDONS = [
  { name: 'Chai (1 cup)', kcal: 60 },
  { name: 'Coffee (1 cup)', kcal: 40 },
  { name: 'Banana', kcal: 90 },
  { name: 'Apple', kcal: 80 },
  { name: 'Biscuits (2)', kcal: 70 },
  { name: 'Buttermilk (1 glass)', kcal: 35 },
  { name: 'Lassi (1 glass)', kcal: 120 },
  { name: 'Coconut Water', kcal: 45 },
];

// ─── "Add a side" 3-tier catalog ──────────────────────────────────────────
// Used by the Add-a-side sheet so each tab (Mains / Gravies / Sides) always
// has a sensible set of one-tap options regardless of how many community
// recipes the user has. Just names — addSideToSlot only needs the label.
type SideCategory = 'mains' | 'gravies' | 'sides';

// Each catalog item carries a per-serving kcal estimate and INR cost so that
// adding "Rice" or "Sambar" to a slot actually moves the row's calorie /
// cost / family totals. Without these, lookups for standalone "Rice" return
// 0 (MEAL_DB only contains combined dish names like "Curd Rice") and the
// totals visibly fail to update — see the bug report.
type SideItem = { name: string; kcal: number; costInr: number };

const SIDE_CATALOG: Record<SideCategory, SideItem[]> = {
  mains: [
    { name: 'Rice',        kcal: 200, costInr: 8  },
    { name: 'Chapati',     kcal: 120, costInr: 6  },
    { name: 'Parotta',     kcal: 260, costInr: 15 },
    { name: 'Paratha',     kcal: 220, costInr: 12 },
    { name: 'Idli',        kcal: 120, costInr: 10 },
    { name: 'Dosa',        kcal: 170, costInr: 12 },
    { name: 'Appam',       kcal: 130, costInr: 10 },
    { name: 'Puttu',       kcal: 200, costInr: 12 },
    { name: 'Semiya',      kcal: 220, costInr: 14 },
    { name: 'Upma',        kcal: 250, costInr: 12 },
    { name: 'Poori',       kcal: 220, costInr: 12 },
    { name: 'Naan',        kcal: 280, costInr: 18 },
    { name: 'Jeera Rice',  kcal: 280, costInr: 14 },
    { name: 'Ghee Rice',   kcal: 340, costInr: 22 },
    { name: 'Payasam',     kcal: 280, costInr: 25 },
    { name: 'Halwa',       kcal: 320, costInr: 25 },
  ],
  gravies: [
    { name: 'Sambar',         kcal: 120, costInr: 12 },
    { name: 'Rasam',          kcal: 60,  costInr: 8  },
    { name: 'Salna',          kcal: 160, costInr: 18 },
    { name: 'Dal',            kcal: 150, costInr: 12 },
    { name: 'Dal Tadka',      kcal: 180, costInr: 14 },
    { name: 'Kuzhambu',       kcal: 140, costInr: 14 },
    { name: 'Mor Kuzhambu',   kcal: 120, costInr: 14 },
    { name: 'Kadhi',          kcal: 140, costInr: 14 },
    { name: 'Veg Kurma',      kcal: 200, costInr: 22 },
    { name: 'Egg Curry',      kcal: 220, costInr: 30 },
    { name: 'Fish Curry',     kcal: 240, costInr: 60 },
    { name: 'Chicken Curry',  kcal: 280, costInr: 70 },
  ],
  sides: [
    { name: 'Poriyal',             kcal: 110, costInr: 12 },
    { name: 'Thoran',              kcal: 110, costInr: 12 },
    { name: 'Kootu',               kcal: 140, costInr: 14 },
    { name: 'Avial',               kcal: 160, costInr: 18 },
    { name: 'Cabbage Poriyal',     kcal: 90,  costInr: 10 },
    { name: 'Beans Poriyal',       kcal: 100, costInr: 12 },
    { name: 'Beetroot Poriyal',    kcal: 110, costInr: 12 },
    { name: 'Pickle',              kcal: 30,  costInr: 4  },
    { name: 'Papad',               kcal: 50,  costInr: 5  },
    { name: 'Curd',                kcal: 80,  costInr: 10 },
    { name: 'Buttermilk (1 glass)',kcal: 35,  costInr: 8  },
    { name: 'Chai (1 cup)',        kcal: 60,  costInr: 8  },
    { name: 'Coffee (1 cup)',      kcal: 40,  costInr: 10 },
    { name: 'Banana',              kcal: 90,  costInr: 6  },
    { name: 'Apple',               kcal: 80,  costInr: 25 },
    { name: 'Coconut Water',       kcal: 45,  costInr: 30 },
    { name: 'Fish Fry',            kcal: 240, costInr: 70 },
    { name: 'Chilli Chicken',      kcal: 280, costInr: 80 },
    { name: 'Mutton Fry',          kcal: 320, costInr: 110},
    { name: 'Egg Roast',           kcal: 200, costInr: 25 },
  ],
};

// Flat name → SideItem map for O(1) lookups inside the kcal/cost waterfalls.
const SIDE_CATALOG_INDEX: Map<string, SideItem> = (() => {
  const m = new Map<string, SideItem>();
  for (const cat of Object.values(SIDE_CATALOG)) {
    for (const it of cat) m.set(it.name.toLowerCase().trim(), it);
  }
  return m;
})();

// Rough FX for converting our INR-base catalog costs into the user's active
// currency when they aren't using INR. Coarse on purpose — these are seed
// estimates that the user can override per-ingredient anyway.
function convertInrCost(inr: number, currency: string): number {
  if (currency === 'USD') return Math.round((inr / 93) * 100) / 100;
  if (currency === 'AED') return Math.round((inr / 25.34) * 100) / 100;
  return inr;
}

// Course-based kcal estimates — mirrors the backend's COURSE_FALLBACK_KCAL in
// mealGenerate.ts. Community recipes don't store per-serving kcal, so when a
// dish resolves a cost (via recipeByName) but has no real kcal anywhere, we
// fall back to a per-course estimate keyed off the recipe's own course. This
// keeps the per-person grams, day-calorie chip and cost chip showing up
// consistently for EVERY day — without it, a community dish that isn't in the
// volatile mealKcalMap cache renders cost but no kcal, so the whole summary
// silently disappears for that day.
const COURSE_FALLBACK_KCAL: Record<string, number> = {
  Breakfast: 250,
  Lunch: 480,
  Snack: 150,
  Dinner: 380,
  'Indian Breakfast': 250,
  'South Indian Breakfast': 250,
  'Main Course': 480,
};
// Mirrors the backend exactly: an unknown or missing course defaults to the
// Lunch estimate so a community dish always resolves a non-zero kcal (otherwise
// the day chip / per-person grams silently vanish for that day).
function courseFallbackKcal(course: string | null | undefined): number {
  if (course && COURSE_FALLBACK_KCAL[course] !== undefined) return COURSE_FALLBACK_KCAL[course];
  return COURSE_FALLBACK_KCAL.Lunch;
}

// A nominal single-person meal portion in grams. Library recipes store their
// calories in a `nutrition` JSON whose `cal` is the WHOLE-recipe total (these
// AI-imported recipes have no `servings`, so the backend's per-serving divide
// is a no-op). To get a realistic per-person serving we normalise by weight:
// kcal for ~300 g of the dish.
const NOMINAL_SERVING_G = 300;
// Per-meal-type nominal single-person serving in grams. Used as the weight
// anchor when converting a member's calorie target into a cookable quantity.
const REF_SERVING_GRAMS: Record<MealType, number> = {
  Breakfast: 250, Lunch: 350, Snack: 100, Dinner: 300,
};
// Portions (grams + cost) are sized to MEET each person's required calories
// for the meal, plus a deliberate buffer so the family is never planned short
// — we always cook ~10% extra, never less.
const PORTION_BUFFER = 1.1;
// Upper bound on how much a single dish can be scaled up to hit the target.
// Without it a very calorie-light dish would demand an absurd portion/cost
// (e.g. "eat 1.2 kg of appam"). At 3× the nominal serving the family simply
// undershoots for unusually light dishes rather than showing silly numbers.
// Cap the calorie-driven portion scale at 2× a serving. 3× produced comic
// suggestions (900 g of butter chicken & naan per person); beyond 2× the real
// answer is "the data underestimates the serving", not "eat three plates".
const MAX_PORTION_FACTOR = 2;
// Derive a per-serving kcal from a recipe's `nutrition` JSON. The DB stores
// `cal` (whole-recipe total), plus runtime-only `cal_per_100g` / `total_grams`
// (present in the API payload but not in the generated type). Prefer the
// energy-density fields; fall back to assuming a recipe yields ~4 servings.
// Without this, library dishes resolve a cost but 0 kcal, so the day-calorie
// chip + per-person grams silently vanish for every day built from saved
// recipes — and the family-kcal total reads far below the household target.
function recipeKcalPerServing(nutrition: unknown, servings?: number | null): number {
  if (!nutrition || typeof nutrition !== 'object') return 0;
  const n = nutrition as Record<string, unknown>;
  const cal = Number(n.cal) || 0;
  if (cal <= 0) return 0;
  // The recompute pipeline stores PER-SERVING values (per_serving: true), so
  // `cal` already IS one serving's kcal — use it directly. Deriving it from
  // cal_per_100g × a nominal 300g serving under-counted dense dishes 3-4×,
  // which pushed portionFactor to its 3× cap and TRIPLE-billed family meal
  // costs (₹5.23/serving showing ₹62.76 for a family of 4 instead of ~₹21).
  if (n.per_serving === true) {
    return Math.round(Math.min(1500, cal));
  }
  const per100 = Number(n.cal_per_100g) || 0;
  const totalGrams = Number(n.total_grams) || 0;
  let perServing: number;
  if (per100 > 0) {
    perServing = per100 * (NOMINAL_SERVING_G / 100);
  } else if (totalGrams > 0) {
    perServing = (cal / totalGrams) * NOMINAL_SERVING_G;
  } else {
    // No weight info: divide the whole-recipe total by the recipe's REAL
    // serving count when we have one ("Butter Chicken & Naan": cal 700,
    // servings 2 → 350/serving). The old blanket "assume 4 servings" halved
    // that to 175 kcal and pushed the portion multiplier to its 3× cap.
    const s = Number(servings);
    const div = Number.isFinite(s) && s >= 1 ? Math.min(20, s) : 4;
    perServing = cal / div;
  }
  return Math.round(Math.min(1500, Math.max(0, perServing)));
}

// Classify a free-text dish name (community recipe, etc.) into one of the
// three side categories. Keyword-based — order matters: gravies and sides
// are checked before mains because "Chicken Curry & Rice" is a curry, not
// a rice dish.
function classifySide(rawName: string): SideCategory {
  const n = rawName.toLowerCase();
  const GRAVY = [
    'curry', 'gravy', 'sambar', 'rasam', 'salna', 'kuzhambu', 'kulambu',
    'kurma', 'korma', 'masala', 'kadhi', 'dal', 'dhal', 'sabzi', 'sabji',
    'stew', 'soup', 'shorba', 'mor kuzhambu',
  ];
  const SIDE = [
    'fry', 'roast', 'poriyal', 'thoran', 'kootu', 'avial', 'pickle',
    'papad', 'pakora', 'pakoda', 'cutlet', 'chutney', 'raita', '65',
    'manchurian', 'chilli ', 'tikka', 'kebab', 'kabab', 'tandoori',
    'fryums', 'salad', 'curd', 'yogurt', 'banana', 'apple', 'biscuit',
    'chai', 'coffee', 'tea', 'lassi', 'buttermilk', 'coconut water',
    'leftover', 'leftovers',
  ];
  const MAIN = [
    'rice', 'chapati', 'roti', 'parotta', 'paratha', 'idli', 'dosa',
    'appam', 'puttu', 'idiyappam', 'semiya', 'upma', 'poori', 'naan',
    'biryani', 'pulao', 'pulav', 'fried rice', 'pasta', 'noodles',
    'sandwich', 'burger', 'pizza', 'payasam', 'halwa', 'kheer',
    'pongal', 'khichdi',
  ];
  for (const k of GRAVY) if (n.includes(k)) return 'gravies';
  for (const k of SIDE)  if (n.includes(k)) return 'sides';
  for (const k of MAIN)  if (n.includes(k)) return 'mains';
  return 'sides';
}

// An add-on value carries calories and (for AI-created custom items) the
// per-serving cost + an emoji. Legacy entries were stored as a bare number
// (kcal only) so getAddonsFromPlan normalises both shapes into AddonValue.
interface AddonValue { kcal: number; cost: number; emoji?: string }
type AddonMap = Record<string, AddonValue>;

function getAddonsFromPlan(plan: MealPlan | undefined, mealType: MealType): AddonMap {
  const key = `${mealType.toLowerCase()}_addons` as keyof MealPlan;
  const raw = plan?.[key];
  if (!raw || typeof raw !== 'object') return {};
  const result: AddonMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number') {
      result[k] = { kcal: v, cost: 0 };
    } else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      result[k] = {
        kcal: Number(o.kcal) || 0,
        cost: Number(o.cost) || 0,
        emoji: typeof o.emoji === 'string' ? o.emoji : undefined,
      };
    }
  }
  return result;
}

function addonKcalTotal(addons: AddonMap): number {
  return Object.values(addons).reduce((s, v) => s + v.kcal, 0);
}

function addonCostTotal(addons: AddonMap): number {
  return Object.values(addons).reduce((s, v) => s + v.cost, 0);
}

function calBarColor(ratio: number): string {
  if (ratio >= 0.85 && ratio <= 1.15) return 'bg-green-500';
  if (ratio >= 0.7 && ratio <= 1.3) return 'bg-amber-500';
  return 'bg-red-400';
}

export default function Planner() {
  const [culture, setCulture] = useState('South Indian');
  const [diet, setDiet] = useState('Veg');
  const [excludeAllergens, setExcludeAllergens] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<{ date: string; mealType: MealType } | null>(null);
  // Source-meal context for the leftover picker. When set, the leftover
  // Sheet renders and lets the user route this dish into another slot as
  // a (Leftovers) clone.
  // Target for the "+ Add side" picker that appears on leftover slots so the
  // user can append fresh accompaniments (rice, chapati, etc.) to a slot
  // that currently has only a carried-forward leftover.
  const [sideAddTarget, setSideAddTarget] = useState<{ date: string; mealType: MealType; current: string } | null>(null);
  const [sideTab, setSideTab] = useState<SideCategory>('mains');
  // Target for the per-dish edit sheet — tapping the BF/LU/SN/DN label on a
  // filled slot opens a sheet listing each component dish with a remove
  // button plus shortcuts to Add dish / Change menu.
  const [editSlotTarget, setEditSlotTarget] = useState<{ date: string; mealType: MealType; current: string } | null>(null);
  // ─── Inventory-First (Reverse) Planner ──────────────────────────────────
  // Server returns a preview week built from the user's Kitchen Inventory +
  // their favorite recipes. The user reviews it in a sheet, then taps Apply
  // to upsert via the existing /meal-plans/bulk endpoint.
  interface InvPlanDay { plan_date: string; breakfast: string | null; lunch: string | null; snack: string | null; dinner: string | null; }
  interface InvPlanPick { date: string; slot: string; recipe: string; source: string; matched: string[]; bulk: boolean; }
  interface InvPlanResult { plan: InvPlanDay[]; picks: InvPlanPick[]; bulkItems: { id: string; name: string; qty: number; qty_unit: string }[]; poolSize: number; matchedCount: number; }
  interface MemberMealRow {
    plan_date: string;
    member_name: string;
    meal_goal: string;
    breakfast: string | null;
    lunch: string | null;
    snack: string | null;
    dinner: string | null;
    breakfast_kcal: number | null;
    lunch_kcal: number | null;
    snack_kcal: number | null;
    dinner_kcal: number | null;
  }
  const [invPlanOpen, setInvPlanOpen] = useState(false);
  const [invPlanLoading, setInvPlanLoading] = useState(false);
  const [invPlanApplying, setInvPlanApplying] = useState(false);
  const [invPlanResult, setInvPlanResult] = useState<InvPlanResult | null>(null);
  const [invPlanError, setInvPlanError] = useState<string | null>(null);
  const [cooking, setCooking] = useState(false);
  const [leftoverSource, setLeftoverSource] = useState<
    { date: string; mealType: MealType; mealName: string } | null
  >(null);
  const [showAllergySheet, setShowAllergySheet] = useState(false);
  const [addonTarget, setAddonTarget] = useState<{ date: string; mealType: MealType } | null>(null);
  const [customAddonName, setCustomAddonName] = useState('');
  const [customAddonKcal, setCustomAddonKcal] = useState('');
  // ─── AI "Create your own" custom item (Add-a-side sheet) ─────────────────
  // The user types what they actually eat (e.g. "tea with sugar", "2 boiled
  // eggs", "handful of almonds") and Gemini estimates kcal + cost. The result
  // is stored as a meal add-on so it flows into the day's calories and cost.
  const [customItemText, setCustomItemText] = useState('');
  const [customItemLoading, setCustomItemLoading] = useState(false);
  const [customItemError, setCustomItemError] = useState<string | null>(null);
  const [customItemResult, setCustomItemResult] = useState<
    { name: string; emoji: string; kcal: number; cost: number; note?: string } | null
  >(null);
  // Monotonic request id + the slot a request was launched from, so an
  // in-flight AI estimate that resolves after the user switched/closed the
  // Add-a-side sheet is ignored instead of leaking into the wrong slot.
  const customItemReqRef = useRef(0);

  // ─── Auto-Generate state ──────────────────────────────────────────────────
  const [generateOpen, setGenerateOpen] = useState(false);
  // Header generator controls: which mode (kitchen-first vs full auto-generate)
  // and how many days the user wants to plan. Default 7 keeps the old behaviour.
  const [planMode, setPlanMode] = useState<'available' | 'buy'>('available');
  const [planDays, setPlanDays] = useState<number>(7);
  const [generating, setGenerating] = useState(false);
  const [generatedThisSession, setGeneratedThisSession] = useState(false);
  const [familyTdee, setFamilyTdee] = useState(0);
  const [householdSize, setHouseholdSize] = useState(1);
  const [memberPlans, setMemberPlans] = useState<MemberMealRow[]>([]);
  // Per-member TDEE breakdown so each meal can show personalised gram amounts
  // (e.g. "hasan 250g · ansi 250g · rayy 150g"). Falls back gracefully when
  // names are missing.
  const [familyMembers, setFamilyMembers] = useState<Array<{ name: string; tdee: number }>>([]);
  // ─── Per-person generator mode ─────────────────────────────────────────────
  // 'family' = one shared diet/cuisine/goal for everyone (the original flow).
  // 'individual' = each member sets their own diet/cuisine/health goal.
  const [genMode, setGenMode] = useState<'family' | 'individual'>('family');
  // Original-cased roster used to render the per-person cards.
  const [genMemberList, setGenMemberList] = useState<
    Array<{ id: string; name: string; age: number | null; meal_goal: string | null }>
  >([]);
  // Per-member overrides keyed by member id. Lazily seeded from family
  // defaults the first time the user opens the per-person view.
  const [memberPrefs, setMemberPrefs] = useState<
    Record<string, { diet: string; culture: string; goal: string }>
  >({});

  // Receipt-derived ingredient price ledger; powers the per-meal cost chip.
  // Currency starts as INR but is overridden as soon as the profile loads
  // (UAE/GCC → AED, US → USD) and again if a scanned receipt reports its own
  // currency. That way the chip never shows the wrong symbol.
  const [priceLedger, setPriceLedger] = useState<PriceEntry[]>([]);
  const [priceCurrency, setPriceCurrency] = useState<string>('INR');
  // Plain-text symbol — used in WhatsApp share where we can't embed images.
  const currencySymbol = React.useMemo(() => {
    if (priceCurrency === 'AED') return 'AED ';
    if (priceCurrency === 'USD') return '$';
    return '₹';
  }, [priceCurrency]);
  // Visual mark — for AED we render the official 2024 dirham glyph as a tiny
  // inline image (sized to current text) instead of the "AED " text. For all
  // other currencies it's just the same symbol.
  const renderMark = React.useCallback(() => {
    if (priceCurrency === 'AED') {
      return (
        <img
          src={aedSymbolUrl}
          alt="AED"
          className="inline-block h-[0.85em] w-auto align-[-0.05em] mr-[0.15em]"
          draggable={false}
        />
      );
    }
    return <>{currencySymbol}</>;
  }, [priceCurrency, currencySymbol]);
  // Open meal-cost breakdown sheet — null when closed.
  const [costSheet, setCostSheet] = useState<{ mealName: string; cost: MealCost | null; date?: string; mealType?: MealType; personScale?: number } | null>(null);
  // Per-ingredient inline price draft inside the cost sheet (keyed by ingredient name).
  const [priceDraft, setPriceDraft] = useState<Record<string, string>>({});
  const [savingPriceFor, setSavingPriceFor] = useState<string | null>(null);
  // Canonical ingredient names the user has flagged as pantry staples they
  // already keep at home. Persisted locally (per device) so the choice sticks
  // across reloads. Passed into computeMealCost so flagged items are excluded
  // from the real cost regardless of any price on file.
  const [pantryOverrides, setPantryOverrides] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('nn_pantryOverrides');
      if (raw) return new Set(JSON.parse(raw) as string[]);
    } catch { /* ignore */ }
    return new Set();
  });
  useEffect(() => {
    try { localStorage.setItem('nn_pantryOverrides', JSON.stringify([...pantryOverrides])); }
    catch { /* ignore quota errors */ }
  }, [pantryOverrides]);
  const togglePantryOverride = React.useCallback((displayName: string) => {
    const key = canon(displayName);
    setPantryOverrides(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }, []);
  // Gemini "pair with a side" enrichment result for the open cost sheet.
  const [enrichResult, setEnrichResult] = useState<{
    isComplete: boolean;
    suggestedName: string;
    reason: string;
    servings: number;
    ingredients: Array<{ name: string; grams: number; display_qty: string }>;
    steps: string[];
  } | null>(null);
  const [enrichLoading, setEnrichLoading] = useState(false);
  const [enrichError, setEnrichError] = useState<string | null>(null);
  const [enrichApplying, setEnrichApplying] = useState(false);
  const [recipeExpanded, setRecipeExpanded] = useState(false);
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();

  const loadLedger = React.useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return;
      const BASE = API_PREFIX;
      const res = await fetch(`${BASE}/api/ingredient-prices`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) return;
      const data = await res.json() as { prices: PriceEntry[] };
      setPriceLedger(data.prices ?? []);
      if (data.prices?.[0]?.currency) setPriceCurrency(data.prices[0].currency);
    } catch { /* non-fatal — fall back to seed prices only */ }
  }, []);
  useEffect(() => { void loadLedger(); }, [loadLedger]);

  // Save an ingredient price from the cost sheet → POST /api/pricebook and
  // inject into the local ledger so the cost recomputes instantly.
  const saveIngredientPrice = React.useCallback(async (name: string, baseUnit: 'g' | 'ml' | 'pc', bigUnitPrice: number) => {
    if (!Number.isFinite(bigUnitPrice) || bigUnitPrice <= 0) return;
    const bigUnit = baseUnit === 'g' ? 'kg' : baseUnit === 'ml' ? 'l' : 'piece';
    const factor = baseUnit === 'g' ? 1000 : baseUnit === 'ml' ? 1000 : 1;
    setSavingPriceFor(name);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const BASE = API_PREFIX;
      await fetch(`${BASE}/api/pricebook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
        body: JSON.stringify({ ingredient_name: name, price: bigUnitPrice, unit: bigUnit, currency: priceCurrency }),
      });
      // Inject into ledger so this meal's cost recomputes immediately.
      // IMPORTANT: store the canonical (lowercased + alias-resolved) name —
      // lookupReceipt() uses case-sensitive comparison against canon(target),
      // so a raw display name like "Ginger" / "Fresh Ginger" would silently
      // miss and the chip would stay on the default seed price until a full
      // page reload pulled the row in via /api/ingredient-prices.
      const canonName = canon(name);
      const unitPrice = bigUnitPrice / factor;
      const today = new Date().toISOString().slice(0, 10);
      setPriceLedger(prev => {
        const key = `${canonName}|${baseUnit}`;
        const filtered = prev.filter(p => `${p.name.toLowerCase()}|${p.unit}` !== key);
        return [...filtered, {
          name: canonName, unit: baseUnit, unit_price: unitPrice, currency: priceCurrency,
          source: 'receipt', last_seen: today, samples: 1, tier: 1,
        }];
      });
      setPriceDraft(d => { const n = { ...d }; delete n[name]; return n; });
    } finally {
      setSavingPriceFor(null);
    }
  }, [priceCurrency]);

  // Reset enrichment state when the cost sheet meal changes or closes so we
  // never show a stale suggestion against a different dish.
  useEffect(() => {
    setEnrichResult(null);
    setEnrichError(null);
    setEnrichLoading(false);
    setRecipeExpanded(false);
  }, [costSheet?.mealName]);

  // Per-meal calorie split percentages (must sum to 100). Adjusted in 5%
  // increments via the meal-split panel; persisted across reloads.
  const [mealSplitPct, setMealSplitPct] = useState<Record<MealType, number>>(() => {
    try {
      const cached = localStorage.getItem('nn_mealSplitPct');
      if (cached) {
        const raw = JSON.parse(cached) as Partial<Record<MealType, number>>;
        const sum = MEAL_TYPES.reduce((s, m) => s + (raw[m] ?? 0), 0);
        if (sum === 100) return raw as Record<MealType, number>;
      }
    } catch { /* ignore */ }
    return { Breakfast: 25, Lunch: 35, Snack: 10, Dinner: 30 };
  });
  useEffect(() => {
    try { localStorage.setItem('nn_mealSplitPct', JSON.stringify(mealSplitPct)); }
    catch { /* ignore quota errors */ }
  }, [mealSplitPct]);
  const [splitPanelOpen, setSplitPanelOpen] = useState(false);

  // Bump one meal's % by ±5, compensating from the meal with the most
  // headroom (or most slack) so the total always stays at 100. Snacks
  // are allowed to go to 0; main meals keep a 5% floor so they don't
  // disappear from the recommendation.
  const adjustMealSplit = (target: MealType, delta: number) => {
    setMealSplitPct(prev => {
      const minFor = (m: MealType) => (m === 'Snack' ? 0 : 5);
      const next = { ...prev };
      const newVal = next[target] + delta;
      if (newVal < minFor(target) || newVal > 90) return prev;
      // Pick the donor: when adding to target, take from the largest other;
      // when subtracting, give to the smallest other. Skip donors that
      // would breach their own min/max.
      const others = MEAL_TYPES.filter(m => m !== target);
      const donor = delta > 0
        ? others.reduce((best, m) => (next[m] - 5 >= minFor(m) && next[m] > next[best]) ? m : best, others[0])
        : others.reduce((best, m) => (next[m] + 5 <= 90 && next[m] < next[best]) ? m : best, others[0]);
      if (delta > 0 && next[donor] - 5 < minFor(donor)) return prev;
      if (delta < 0 && next[donor] + 5 > 90) return prev;
      next[target] = newVal;
      next[donor] = next[donor] - delta;
      return next;
    });
  };
  // Persist genDiet across reloads so settings sheet shows the last-used preference
  const [genDiet, setGenDiet] = useState<string>(
    () => localStorage.getItem('nn_genDiet') ?? 'Veg',
  );
  const [genCulture, setGenCulture] = useState('South Indian');
  const [genCategory, setGenCategory] = useState('All');
  const [preferSaved, setPreferSaved] = useState(true);
  // kcal lookup for novel saved/community meals only.
  // On init, scrub any entries that match known MEAL_DB/SNACK_DB names so
  // stale or incorrect values from the recipes table cannot override them.
  const [mealKcalMap, setMealKcalMap] = useState<Record<string, number>>(() => {
    try {
      const cached = localStorage.getItem('nn_mealKcalMap');
      if (!cached) return {};
      const raw = JSON.parse(cached) as Record<string, number>;
      const knownNames = new Set([
        ...MEAL_DB.map(m => m.name),
        ...Object.values(SNACK_DB).flat().map(s => s.name),
      ]);
      const cleaned: Record<string, number> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (!knownNames.has(k)) cleaned[k] = v;
      }
      // Persist the cleaned version so the bad entry is gone immediately
      localStorage.setItem('nn_mealKcalMap', JSON.stringify(cleaned));
      return cleaned;
    } catch {
      return {};
    }
  });

  const today = new Date();
  const weekDates = Array.from({ length: 7 }).map((_, i) => addDays(today, i));
  const weekStart = format(today, 'yyyy-MM-dd');
  const weekEnd = format(addDays(today, 6), 'yyyy-MM-dd');

  // Load persisted per-member meal plans for the visible week. Rendered as a
  // breakdown under each slot; absence simply falls back to the family view.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        if (!token) return;
        const BASE = API_PREFIX;
        const r = await fetch(`${BASE}/api/member-meal-plans?week_start=${weekStart}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!r.ok) return;
        const j = (await r.json()) as { member_plans?: MemberMealRow[] };
        if (!cancelled) setMemberPlans(j.member_plans ?? []);
      } catch {
        /* non-fatal — per-member breakdown just won't show */
      }
    })();
    return () => { cancelled = true; };
  }, [weekStart]);

  const [groceryOpen, setGroceryOpen] = useState(false);
  // Deep link: /app/planner?tab=cart opens the My Cart sheet straight away
  // (used by the cart icon on the Home header).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'cart') setGroceryOpen(true);
  }, []);
  // Inline qty editor for the new Cart-first grocery sheet. null = no row is
  // being edited; otherwise holds the item name that's currently in edit mode.
  // Kept as a single string (not a Set) because only one row can be edited at
  // a time on a small mobile screen — taps elsewhere commit & close.
  const [editingCartQty, setEditingCartQty] = useState<{ name: string; value: string } | null>(null);
  const [expandedDays, setExpandedDays] = useState<Set<string>>(new Set());
  const toggleDayExpanded = (dateStr: string) => {
    setExpandedDays(prev => {
      const next = new Set(prev);
      if (next.has(dateStr)) next.delete(dateStr); else next.add(dateStr);
      return next;
    });
  };

  // ─── Grocery list editing ─────────────────────────────────────────────────
  type GroceryDraftItem = {
    name: string;
    category: string;
    qty_needed: number;
    qty_have: number;
    qty_to_buy: number;
    unit: string;
    purchased: boolean;
  };
  const [editListOpen, setEditListOpen] = useState(false);
  const [draftItems, setDraftItems] = useState<GroceryDraftItem[]>([]);
  const [addName, setAddName] = useState('');
  const [addQty, setAddQty] = useState('');
  const [addUnit, setAddUnit] = useState('kg');
  const [addCategory, setAddCategory] = useState('Other');

  function openEditList() {
    if (!currentList?.items) return;
    setDraftItems(
      currentList.items.map(i => ({
        name: i.name,
        category: i.category ?? 'Other',
        qty_needed: i.qty_needed,
        qty_have: i.qty_have,
        qty_to_buy: i.qty_to_buy,
        unit: i.unit,
        purchased: i.purchased ?? false,
      })),
    );
    setAddName('');
    setAddQty('');
    setAddUnit('kg');
    setAddCategory('Other');
    setEditListOpen(true);
  }

  function updateDraftQty(index: number, val: string) {
    const qty = parseFloat(val);
    setDraftItems(prev => prev.map((it, i) =>
      i === index ? { ...it, qty_to_buy: isNaN(qty) ? 0 : Math.max(0, qty) } : it,
    ));
  }

  function removeDraftItem(index: number) {
    setDraftItems(prev => prev.filter((_, i) => i !== index));
  }

  function addDraftItem() {
    const qty = parseFloat(addQty);
    if (!addName.trim() || isNaN(qty) || qty <= 0) return;
    setDraftItems(prev => [...prev, {
      name: addName.trim(),
      category: addCategory,
      qty_needed: qty,
      qty_have: 0,
      qty_to_buy: qty,
      unit: addUnit.trim() || 'kg',
      purchased: false,
    }]);
    setAddName('');
    setAddQty('');
    setAddUnit('kg');
    setAddCategory('Other');
  }

  function saveEditedList() {
    if (!currentList?.id) return;
    updateProvisionList.mutate(
      { id: currentList.id, data: { items: draftItems } },
      {
        onSuccess: () => {
          void refetchProvision();
          setEditListOpen(false);
          toast({ title: 'Grocery list updated!' });
        },
        onError: () => toast({ title: 'Failed to save', variant: 'destructive' }),
      },
    );
  }

  const { data: plans, refetch } = useGetMealPlans({ from: weekStart, to: weekEnd });
  // Fetch full recipe library to look up ingredient lines + servings per dish.
  const { data: allRecipes } = useGetRecipes({});

  // Also pull in community / "My Recipes" so a personal recipe with a stored
  // cost contributes to the planner cost chip the same way master recipes do.
  const { data: communityRecipes } = useQuery<Array<{
    id: string; title: string; ingredients?: string[]; cost?: number | null;
    course?: string | null; diet?: string | null; emoji?: string | null;
  }>>({
    queryKey: ['planner-community-recipes'],
    queryFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token ?? '';
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      // The community endpoint defaults to is_public=true; ?mine=true returns the
      // user's own (including private). Fetch both and de-dupe so a private
      // "My Recipe" with a stored cost still drives the planner cost chip.
      // On iOS, never fetch other users' public recipes — community is hidden
      // there pending UGC moderation (Apple 1.2). Own recipes still drive costs.
      const [pubRes, mineRes] = await Promise.all([
        isIOS ? Promise.resolve(null) : fetch('/api/community/recipes', { headers }),
        fetch('/api/community/recipes?mine=true', { headers }),
      ]);
      const pub = pubRes && pubRes.ok ? await pubRes.json() : [];
      const mine = mineRes.ok ? await mineRes.json() : [];
      const seen = new Set<string>();
      const merged: Array<{ id: string; title: string; ingredients?: string[]; cost?: number | null }> = [];
      for (const r of [...mine, ...pub]) {
        if (!r?.id || seen.has(r.id)) continue;
        seen.add(r.id);
        merged.push(r);
      }
      return merged;
    },
    refetchOnWindowFocus: false,
    staleTime: 5 * 60 * 1000,
  });

  // AI-imported recipes (the user's own /app/import results). These carry
  // per-serving nutrition + ingredient grams + total_cost, so they should
  // drive the planner cost chip, kcal column and per-person grams the same
  // way library / community recipes do.
  const { data: importedRecipes } = useQuery<Array<{
    id: string; name: string; servings: number | string;
    total_calories: number | string; total_cost: number | string | null;
    currency?: string | null;
    shared_community_recipe_id?: string | null;
    ingredients?: Array<{ name: string; grams: number }>;
  }>>({
    // Share the same key the import / community pages invalidate on save/delete
    // so newly imported recipes appear in the planner immediately instead of
    // waiting 5min for staleTime to expire.
    queryKey: ['imported-recipes'],
    queryFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token ?? '';
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch('/api/imports/recipes', { headers });
      if (!res.ok) return [];
      return res.json();
    },
    refetchOnWindowFocus: false,
    staleTime: 5 * 60 * 1000,
  });

  const recipeByName = React.useMemo(() => {
    const m = new Map<string, {
      ingredients: string[]; servings: number; cost: number | null; steps: string[];
      source: 'community' | 'library' | 'imported'; id: string | null; title: string;
      kcal: number | null;
    }>();
    // Convert a stored cost from the currency it was captured in into the
    // user's active display currency. Stored recipe costs (imported/community)
    // are captured in the app's base currency (INR) at import time, so showing
    // them raw under an AED/USD symbol overstates the cost ~22x. Coarse FX —
    // matches convertInrCost, which the rest of the planner already uses.
    const INR_PER: Record<string, number> = { INR: 1, AED: 25.34, USD: 93 };
    const toUserCurrency = (val: number, fromCur: string | null | undefined): number => {
      const from = (fromCur || 'INR').toUpperCase();
      if (from === priceCurrency) return val;
      const inr = val * (INR_PER[from] ?? 1);
      return convertInrCost(inr, priceCurrency);
    };
    // Imported AI recipes first — least authoritative; library/community win.
    // Track the gram-lines of any import that has been shared to community so
    // the community loop can reuse them (keyed by the community recipe id the
    // import was shared into — a definitive link, unlike matching on title).
    const importedTwinByCommunityId = new Map<string, { ingredients: string[]; servings: number }>();
    for (const r of importedRecipes ?? []) {
      if (!r?.name) continue;
      const servings = Number(r.servings) || 1;
      const totalCost = r.total_cost == null ? null : Number(r.total_cost);
      const perServing = totalCost != null && Number.isFinite(totalCost) && servings > 0
        ? toUserCurrency(totalCost / servings, r.currency)
        : null;
      // Synthesize "<grams>g <name>" lines so getMealCost can run them
      // through computeMealCost against the user's live price ledger.
      // Falling back to perServing (the stored total_cost / servings) only
      // happens when ingredients aren't populated.
      const ingLines = (r.ingredients ?? [])
        .filter((i) => i?.name && Number(i.grams) > 0)
        .map((i) => `${Math.round(Number(i.grams))}g ${i.name}`);
      if (r.shared_community_recipe_id != null && ingLines.length > 0) {
        importedTwinByCommunityId.set(String(r.shared_community_recipe_id), { ingredients: ingLines, servings });
      }
      const impTotalCal = Number(r.total_calories) || 0;
      const impKcal = impTotalCal > 0 && servings > 0 ? Math.round(impTotalCal / servings) : null;
      m.set(r.name.toLowerCase().trim(), {
        ingredients: ingLines,
        servings,
        cost: ingLines.length > 0 ? null : perServing,
        steps: [],
        source: 'imported',
        id: r.id,
        title: r.name,
        kcal: impKcal,
      });
    }
    // Community next — master library wins on conflict (added below).
    for (const r of communityRecipes ?? []) {
      if (!r?.title) continue;
      const key = r.title.toLowerCase().trim();
      const rawCost = r.cost;
      const cost = rawCost == null ? null : Number(rawCost);
      const rawSteps = (r as unknown as { steps?: unknown }).steps;
      const rid = (r as unknown as { id?: string | number | null }).id;
      // If this community row was created by sharing one of the user's AI
      // imports, its stored cost was copied from the import's total_cost —
      // captured in the app's base currency (INR) at import time (no currency
      // is saved on community_recipes). Reuse the import's gram lines and let
      // getMealCost recompute the cost live against the user's price ledger in
      // their own currency, instead of rendering the INR value under the
      // AED/USD symbol (the ~22x bug). The link is the import's
      // shared_community_recipe_id == this row's id, so a manually-costed
      // community recipe that merely shares a title with an import is NOT
      // affected — its stored cost (entered in the user's currency) is kept.
      const twin = rid == null ? undefined : importedTwinByCommunityId.get(String(rid));
      const gramLines = twin ? twin.ingredients : null;
      m.set(key, {
        ingredients: gramLines ?? ((r.ingredients ?? []) as string[]),
        servings: gramLines ? twin!.servings : 2,
        cost: gramLines ? null : (cost != null && Number.isFinite(cost) ? cost : null),
        steps: Array.isArray(rawSteps) ? rawSteps.map((s) => String(s ?? '').trim()).filter(Boolean) : [],
        source: 'community',
        id: rid == null ? null : String(rid),
        title: r.title,
        // Community recipes carry no per-serving kcal — fall back to a
        // per-course estimate so the planner can still show calories /
        // per-person grams for these dishes (matches the backend default).
        kcal: courseFallbackKcal(r.course),
      });
    }
    for (const r of allRecipes ?? []) {
      if (!r?.name) continue;
      const rawCost = (r as unknown as { cost?: number | string | null }).cost;
      const cost = rawCost == null || rawCost === '' ? null : Number(rawCost);
      const rawSteps = (r as unknown as { steps?: unknown }).steps;
      const rid = (r as unknown as { id?: string | number | null }).id;
      // Library recipes keep calories in the `nutrition` JSON (`cal` /
      // `cal_per_100g` / `total_grams`), NOT a flat `kcal` column. Normalise to
      // a per-serving figure so the day chip + per-person grams resolve.
      const libKcal = recipeKcalPerServing((r as unknown as { nutrition?: unknown }).nutrition, r.servings)
        || courseFallbackKcal((r as unknown as { course?: string | null }).course);
      m.set(r.name.toLowerCase().trim(), {
        ingredients: (r.ingredients ?? []) as string[],
        servings: r.servings ?? 2,
        cost: cost != null && Number.isFinite(cost) ? cost : null,
        steps: Array.isArray(rawSteps) ? rawSteps.map((s) => String(s ?? '').trim()).filter(Boolean) : [],
        source: 'library',
        id: rid == null ? null : String(rid),
        title: r.name,
        kcal: libKcal > 0 ? libKcal : null,
      });
    }
    return m;
  }, [allRecipes, communityRecipes, importedRecipes, priceCurrency]);

  // Compute meal cost (₹/serving) for a given dish.
  // If the recipe has a manually-set cost, use it directly (highest priority).
  // Otherwise fall back to the receipt → seed → pantry-tax waterfall.
  const getMealCost = React.useCallback((mealName: string | null | undefined): MealCost | null => {
    if (!mealName) return null;
    // Single-recipe lookup helper (used both for the whole slot and per-component).
    const lookupOne = (base: string): MealCost | null => {
      const key = base.toLowerCase().trim();
      const recipe = recipeByName.get(key);
      if (!recipe) {
        // Add-a-side catalog seed fallback — keeps cost chip in sync when
        // the user adds a standalone "Rice" / "Sambar" / etc. that isn't a
        // saved recipe in the library or imports.
        const seed = SIDE_CATALOG_INDEX.get(key);
        if (seed) {
          const cps = convertInrCost(seed.costInr, priceCurrency);
          return {
            costPerServing: cps,
            currency: priceCurrency,
            confidence: 'estimate',
            exactWeightPct: 0,
            breakdown: [{
              raw: 'Quick-add estimate',
              name: base,
              qty: null,
              unit: null,
              measure: null,
              cost: cps,
              tier: 'default',
              source: 'Quick-add estimate',
            }],
            pantryTax: 0,
          };
        }
        return null;
      }
      // Prefer a real per-ingredient breakdown so the user can see and adjust
      // each ingredient's price. The single "stored total" row is only used as a
      // fallback for the curated master library (no editable ingredient prices
      // expected there) or when a recipe genuinely has no ingredient lines.
      // Community / "My Recipes" carry their own ingredients, so they get the
      // same editable breakdown as imported recipes instead of an opaque total.
      const preferStoredCost = recipe.source === 'library' || recipe.ingredients.length === 0;
      if (recipe.cost != null && preferStoredCost) {
        return {
          costPerServing: Math.round(recipe.cost * 100) / 100,
          currency: priceCurrency,
          confidence: 'exact',
          exactWeightPct: 1,
          breakdown: [{
            raw: 'Stored recipe cost',
            name: 'Recipe',
            qty: null,
            unit: null,
            measure: null,
            cost: recipe.cost,
            tier: 'exact',
            source: 'From recipe library',
          }],
          pantryTax: 0,
        };
      }
      if (recipe.ingredients.length === 0) return null;
      return computeMealCost(recipe.ingredients, recipe.servings, priceLedger, priceCurrency, pantryOverrides);
    };
    // Primary: try the whole slot name (after stripping a trailing leftover
    // tag) — preserves cost lookup for recipes saved with combined names
    // like "Dosa and Tomato Chutney".
    const wholeHit = lookupOne(baseMealName(mealName));
    if (wholeHit) return wholeHit;
    // Fallback: mixed slot (e.g. "Egg Curry (Leftovers), Chapati") — sum per
    // fresh component. Leftover components contribute 0 (already paid at
    // their source meal's batch cook).
    const tagged = splitComponentsTagged(mealName);
    if (tagged.length <= 1) return null;
    let sum = 0;
    const mergedBreakdown: MealCost['breakdown'] = [];
    let mergedPantryTax = 0;
    for (const t of tagged) {
      if (t.leftover) continue;
      const c = lookupOne(t.base);
      if (!c) continue;
      sum += c.costPerServing;
      // Merge each fresh component's ingredient breakdown so a combined dish
      // (e.g. "Egg Curry, Idli") shows the full ingredient list + per-ingredient
      // price controls, instead of an empty INGREDIENTS section. Without this
      // the sum was kept but every line item was discarded.
      mergedBreakdown.push(...c.breakdown);
      mergedPantryTax += c.pantryTax;
    }
    if (sum <= 0) return null;
    return {
      costPerServing: Math.round(sum * 100) / 100,
      currency: priceCurrency,
      confidence: 'estimate',
      exactWeightPct: 0,
      breakdown: mergedBreakdown,
      pantryTax: Math.round(mergedPantryTax * 100) / 100,
    };
  }, [recipeByName, priceLedger, priceCurrency, pantryOverrides]);

  // Keep the open cost sheet's breakdown in sync with the ledger. Without this
  // an inline price edit updates priceLedger but the sheet keeps showing the
  // snapshot taken at click time, so the user sees their new price ignored.
  useEffect(() => {
    if (!costSheet) return;
    const fresh = getMealCost(costSheet.mealName);
    if (!fresh) return;
    setCostSheet(prev => (prev && prev.cost !== fresh) ? { ...prev, cost: fresh } : prev);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceLedger, getMealCost]);

  // When the cost sheet opens for an AI-imported recipe, fetch its full
  // ingredient detail and rebuild the cost breakdown from real ingredient
  // lines. This replaces the single "From recipe library" placeholder row
  // with one row per ingredient (with editable per-ingredient price).
  const openImportedId = React.useMemo(() => {
    if (!costSheet) return null;
    const rec = recipeByName.get(costSheet.mealName.toLowerCase().trim());
    return rec?.source === 'imported' ? rec.id : null;
  }, [costSheet, recipeByName]);

  const { data: importedDetail } = useQuery<{
    servings: number | string;
    total_cost: number | string | null;
    ingredients: Array<{ name: string; display_qty: string | null; grams: number | string; cost: number | string | null }>;
  } | null>({
    queryKey: ['imported-recipe-detail', openImportedId],
    enabled: !!openImportedId,
    queryFn: async () => {
      if (!openImportedId) return null;
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token ?? '';
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`/api/imports/recipes/${openImportedId}`, { headers });
      if (!res.ok) return null;
      return res.json();
    },
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });

  // Rebuild cost using real ingredients once the imported detail loads.
  // We feed synthesized "<grams>g <name>" lines into computeMealCost so the
  // standard pricebook waterfall (receipt → seed → pantry) produces an
  // editable per-ingredient breakdown, identical to library recipes.
  useEffect(() => {
    if (!costSheet || !importedDetail || !openImportedId) return;
    const ings = importedDetail.ingredients ?? [];
    if (ings.length === 0) return;
    const lines = ings.map((i) => {
      const grams = Number(i.grams);
      const name = String(i.name ?? '').trim();
      if (!name) return '';
      if (Number.isFinite(grams) && grams > 0) return `${Math.round(grams)}g ${name}`;
      const qty = String(i.display_qty ?? '').trim();
      return qty ? `${qty} ${name}` : name;
    }).filter(Boolean);
    const servings = Math.max(1, Number(importedDetail.servings) || 1);
    const recomputed = computeMealCost(lines, servings, priceLedger, priceCurrency, pantryOverrides);
    setCostSheet(prev => {
      if (!prev) return prev;
      // Avoid unnecessary state churn when the breakdown is already fresh.
      if (prev.cost
          && prev.cost.breakdown.length === recomputed.breakdown.length
          && prev.cost.costPerServing === recomputed.costPerServing) {
        return prev;
      }
      return { ...prev, cost: recomputed };
    });
  }, [importedDetail, openImportedId, priceLedger, priceCurrency, costSheet, pantryOverrides]);

  const upsertMealPlan = useUpsertMealPlan();

  // Fetch a Gemini "complete-meal" suggestion for the currently open dish.
  const runEnrich = React.useCallback(async () => {
    if (!costSheet) return;
    setEnrichLoading(true);
    setEnrichError(null);
    setEnrichResult(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const BASE = API_PREFIX;
      const res = await fetch(`${BASE}/api/meals/enrich`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
        body: JSON.stringify({
          mealName: costSheet.mealName,
          course: costSheet.mealType ?? 'Lunch',
          culture: genCulture || culture,
          diet: genDiet || diet,
        }),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`Enrichment service unavailable (${res.status})${errBody ? `: ${errBody.slice(0, 140)}` : ''}`);
      }
      const data = await res.json() as {
        isComplete: boolean; suggestedName: string; reason: string; servings: number;
        ingredients: Array<{ name: string; grams: number; display_qty: string }>;
        steps?: string[];
      };
      setEnrichResult({ ...data, steps: Array.isArray(data.steps) ? data.steps : [] });
    } catch (err) {
      setEnrichError(err instanceof Error ? err.message : 'Enrichment failed');
    } finally {
      setEnrichLoading(false);
    }
  }, [costSheet, culture, diet, genCulture, genDiet]);

  // Apply the suggested combo: create a personal community recipe with the
  // ingredients so the cost sheet can re-cost it, then swap the meal-plan slot
  // to the new name and refetch everything.
  const applyEnrich = React.useCallback(async () => {
    if (!costSheet || !enrichResult || !costSheet.date || !costSheet.mealType) return;
    setEnrichApplying(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const BASE = API_PREFIX;
      const ingredientStrings = enrichResult.ingredients.map(i =>
        i.display_qty ? `${i.name} ${i.display_qty}` : `${i.name} ${i.grams}g`,
      );
      const recipeRes = await fetch(`${BASE}/api/community/recipes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
        body: JSON.stringify({
          title: enrichResult.suggestedName,
          course: costSheet.mealType === 'Snack' ? 'Snack' : 'Main Course',
          diet: genDiet || diet,
          emoji: '🍲',
          ingredients: ingredientStrings,
          steps: enrichResult.steps ?? [],
          is_public: false,
        }),
      });
      if (!recipeRes.ok) {
        const errText = await recipeRes.text().catch(() => '');
        throw new Error(`Could not save recipe (${recipeRes.status}). ${errText.slice(0, 120)}`);
      }
      const slotKey = costSheet.mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
      await new Promise<void>((resolve, reject) => {
        upsertMealPlan.mutate(
          { data: { plan_date: costSheet.date!, [slotKey]: enrichResult.suggestedName } },
          { onSuccess: () => resolve(), onError: (e) => reject(e instanceof Error ? e : new Error('Failed to save meal')) },
        );
      });
      await queryClient.invalidateQueries({ queryKey: ['planner-community-recipes'] });
      await refetch();
      toast({ title: `Swapped to ${enrichResult.suggestedName}` });
      setCostSheet(null);
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Failed to apply suggestion', variant: 'destructive' });
    } finally {
      setEnrichApplying(false);
    }
  }, [costSheet, enrichResult, genDiet, diet, culture, genCulture, upsertMealPlan, queryClient, refetch]);
  const generateProvisionList = useGenerateProvisionList();
  const { data: provisionLists, refetch: refetchProvision } = useGetProvisionLists();
  const updateProvisionList = useUpdateProvisionList();
  const { data: profile } = useGetProfile();
  // Default the currency from the user's country as soon as the profile loads.
  // Skipped once a real receipt currency has overridden it.
  useEffect(() => {
    if (priceLedger.length > 0) return;
    const cur = currencyForCountry(profileCountry(profile)).code;
    setPriceCurrency(cur);
  }, [profile, priceLedger.length]);
  const { toast } = useToast();

  // Current week's provision list (most recently generated)
  const currentList: ProvisionList | undefined = provisionLists?.find(
    l => l.week_start === weekStart,
  ) ?? provisionLists?.[0];

  // Persist a change to a provision list's items with an OPTIMISTIC cache update
  // so cart taps (mark bought, edit qty, remove) reflect instantly instead of
  // waiting on the PUT + refetch round-trip. On failure we roll back and show a
  // toast, so a silent network/DB error is never mistaken for a dead button.
  const persistListItems = (
    listId: string,
    update: (items: ProvisionListItem[]) => ProvisionListItem[],
  ) => {
    const key = getGetProvisionListsQueryKey();
    const prev = queryClient.getQueryData<ProvisionList[]>(key);
    // Derive the next items from the LATEST cached state (not a render-time
    // closure) so rapidly tapping several rows in a row doesn't clobber an
    // earlier toggle with a stale snapshot.
    let nextItems: ProvisionListItem[] | undefined;
    queryClient.setQueryData<ProvisionList[]>(key, old => {
      if (!old) return old;
      return old.map(l => {
        if (l.id !== listId) return l;
        nextItems = update(l.items ?? []);
        return { ...l, items: nextItems };
      });
    });
    if (!nextItems) return;
    updateProvisionList.mutate(
      { id: listId, data: { items: nextItems } },
      {
        onError: () => {
          if (prev) queryClient.setQueryData(key, prev);
          toast({ title: "Couldn't update cart", description: 'Check your connection and try again.', variant: 'destructive' });
        },
        onSettled: () => void refetchProvision(),
      },
    );
  };

  // ─── Pack offers (whole-pack pricing) for the grocery list ────────────────
  // We fetch from the same catalogue the Smart Shopping page uses so the
  // chips show "1 × 1 kg · ₹165" and the basket footer can sum totals.
  const [packOffersByKey, setPackOffersByKey] = useState<Record<string, PackOffer[]>>({});
  useEffect(() => {
    const items = currentList?.items?.filter(i => i.qty_to_buy > 0) ?? [];
    if (items.length === 0) {
      setPackOffersByKey({});
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token ?? '';
        const res = await fetch('/api/shopping/pack-offers', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            items: items.map(i => ({ name: i.name, unit: i.unit, qty: i.qty_to_buy })),
          }),
        });
        if (cancelled) return;
        if (!res.ok) {
          // Clear stale offers so chips/basket reflect the current list.
          setPackOffersByKey({});
          return;
        }
        const json = (await res.json()) as {
          offers: Array<{ name: string; unit: string; pack_offers: PackOffer[] }>;
        };
        if (cancelled) return;
        const map: Record<string, PackOffer[]> = {};
        for (const o of json.offers) {
          // Normalize both name and unit (trim + lowercase) so lookups never
          // miss because of stray whitespace in legacy items.
          map[`${o.name.trim().toLowerCase()}|${o.unit.trim().toLowerCase()}`] = o.pack_offers;
        }
        setPackOffersByKey(map);
      } catch {
        if (!cancelled) setPackOffersByKey({});
      }
    })();
    return () => { cancelled = true; };
  }, [currentList?.id, currentList?.items]);

  const offerKey = (name: string, unit: string) =>
    `${name.trim().toLowerCase()}|${unit.trim().toLowerCase()}`;
  const offerFor = (name: string, unit: string, store: PackStore): PackOffer | undefined =>
    packOffersByKey[offerKey(name, unit)]?.find(o => o.store === store);

  // Region-aware partner visibility — see shopping.tsx for the matching
  // logic. Drives which Buy-all buttons appear in the basket footer below.
  const visibleStores = availableStores(profileCountry(profile));
  const showInstamart = visibleStores.includes('instamart');
  const showBlinkit = visibleStores.includes('blinkit');
  const showNoon = visibleStores.includes('noon');
  const showInstashop = visibleStores.includes('instashop');
  // UAE users: show their two preferred providers per item instead of the
  // legacy noon/instashop chips.
  const _country = profileCountry(profile);
  const isUAE = _country === 'United Arab Emirates' || _country === 'UAE';
  const isIndia = _country === 'India';
  const isLanka = _country === 'Sri Lanka';
  const isPakistan = _country === 'Pakistan';
  const isChina = _country === 'China';
  const isKsa = _country === 'Saudi Arabia' || _country === 'KSA';
  const isQatar = _country === 'Qatar';
  const isOman = _country === 'Oman';
  const isUsa =
    _country === 'United States' ||
    _country === 'United States of America' ||
    _country === 'USA' ||
    _country === 'US';
  const isCanada = _country === 'Canada';
  const visibleCount = visibleStores.length;
  const gridColsClass =
    visibleCount === 1 ? 'grid-cols-1'
    : visibleCount === 2 ? 'grid-cols-2'
    : visibleCount === 3 ? 'grid-cols-3'
    : 'grid-cols-4';
  // UAE users shop their two self-chosen providers (e.g. Talabat + Noon), so
  // the basket footer must reflect those picks — not the hardcoded
  // noon/instashop columns the legacy `availableStores` returns.
  const { picks: uaePicks } = usePreferredProviders();
  const uaeGridColsClass = uaePicks.length <= 1 ? 'grid-cols-1' : 'grid-cols-2';

  // Resolves the deep-link for the user's primary preferred grocery provider
  // (region-aware), used by the My Cart footer to open the first item in the
  // external grocery app (Blinkit/Zepto/Instamart/etc.).
  const buildFirstProviderUrl = useFirstPreferredProviderUrl();
  // Opens the first unpurchased to-buy item in the user's grocery app. Kept as
  // a stable handler so both the pointerdown (iOS) and click (keyboard) paths
  // share one implementation.
  const openFirstCartItemInStore = () => {
    const firstItem = (currentList?.items ?? []).find(
      (i) => i.qty_to_buy > 0 && !i.purchased,
    );
    if (!firstItem) {
      toast({ title: 'Your cart is empty', description: 'Add items to your cart first.' });
      return;
    }
    const url = buildFirstProviderUrl(_country, firstItem.name);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  // Basket totals for the planner: sum unpurchased to-buy items per partner.
  // For India partners (Instamart/Blinkit) we also need pack offers to compute
  // pricing; for Noon (UAE) we just need the item names since pricing is shown
  // live on Noon's site.
  const basket = (() => {
    let im = 0;
    let bl = 0;
    let count = 0;
    const open: Array<{ name: string; unit: string; quantity: number }> = [];
    for (const it of currentList?.items ?? []) {
      if (it.qty_to_buy <= 0 || it.purchased) continue;
      const offers = packOffersByKey[offerKey(it.name, it.unit)];
      const hasOffers = !!offers && offers.length > 0;
      // Skip the item from the basket only when no partner can sell it:
      // i.e. India view (no Noon/InstaShop) AND no pack offers available.
      if (!hasOffers && !showNoon && !showInstashop) continue;
      count += 1;
      open.push({ name: it.name, unit: it.unit, quantity: it.qty_to_buy });
      if (hasOffers) {
        for (const o of offers) {
          if (o.store === 'instamart') im += o.line_total;
          if (o.store === 'blinkit') bl += o.line_total;
        }
      }
    }
    return { im, bl, count, open };
  })();
  const cheaperStore: Store | null =
    basket.count === 0 ? null : basket.im === basket.bl ? null : basket.im < basket.bl ? 'instamart' : 'blinkit';
  const basketSavings = basket.count === 0 ? 0 : Math.abs(basket.im - basket.bl);
  // Count of every unpurchased to-buy item, regardless of partner pricing — this
  // drives the "Add to cart" CTA so items without pack offers still appear.
  const cartCount = (currentList?.items ?? []).filter(i => i.qty_to_buy > 0 && !i.purchased).length;

  function shareDayPlanOnWhatsApp(date: Date, dayPlan: MealPlan | undefined) {
    const lines: string[] = [];
    lines.push(`🍽️ *NestNutrin – Meal Plan*`);
    lines.push(`📅 ${format(date, 'EEEE, d MMM yyyy')}`);
    if (householdSize > 1) lines.push(`👨‍👩‍👧 Family of ${householdSize}`);
    lines.push('');

    const emojiFor: Record<MealType, string> = {
      Breakfast: '🌅',
      Lunch: '🥗',
      Snack: '🍎',
      Dinner: '🌙',
    };

    let anyMeal = false;
    let totalKcal = 0;
    for (const mealType of MEAL_TYPES) {
      const key = mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
      const mealName = dayPlan?.[key];
      const addons = getAddonsFromPlan(dayPlan, mealType);
      const addonNames = Object.keys(addons);
      if (!mealName && addonNames.length === 0) continue;
      anyMeal = true;
      const mealKcal = mealName ? getMealKcal(mealName) : 0;
      const pf = portionFactor(mealType, mealKcal);
      const scaledMealKcal = Math.round(mealKcal * pf);
      const aKcal = addonKcalTotal(addons);
      totalKcal += scaledMealKcal + aKcal;
      lines.push(`${emojiFor[mealType]} *${mealType}*`);
      if (mealName) {
        const c = getMealCost(mealName);
        // Money is per-serving × people (one serving each). Portion scaling
        // (pf) applies to CALORIES/grams only — users read "per serving" cost
        // and expect serving × household, not a calorie-weighted figure.
        const costStr = c
          ? `  ·  ${currencySymbol}${(c.costPerServing * Math.max(1, householdSize)).toFixed(2)}${c.confidence !== 'exact' ? '*' : ''}`
          : '';
        lines.push(`   ${mealName}${scaledMealKcal > 0 ? ` (${scaledMealKcal} kcal)` : ''}${costStr}`);
      }
      if (addonNames.length > 0) {
        lines.push(`   _Add-ons:_ ${addonNames.join(', ')}${aKcal > 0 ? ` (+${aKcal} kcal)` : ''}`);
      }
      // Per-member gram portions, sized to each person's calorie needs + the
      // 10% buffer (shared with the day card via gramsForMember).
      if (mealName && mealKcal > 0 && familyMembers.length > 0) {
        const portions = familyMembers.map(mem => {
          const grams = gramsForMember(mem.tdee, mealType, mealKcal);
          return `${mem.name} ${grams}g`;
        });
        lines.push(`   🍽️ ${portions.join(' · ')}`);
      }
      lines.push('');
    }

    if (!anyMeal) {
      lines.push('_No meals planned yet for this day._');
      lines.push('');
    } else if (totalKcal > 0) {
      const familyTotal = totalKcal * Math.max(1, householdSize);
      lines.push(`🔥 *Total:* ${totalKcal} kcal/serving${householdSize > 1 ? ` · ${familyTotal.toLocaleString()} kcal for family` : ''}`);
      // Daily ₹ total across all meals (per family).
      let dayCost = 0;
      let costAny = false;
      for (const mt of MEAL_TYPES) {
        const k = mt.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
        const mname = dayPlan?.[k];
        const c = getMealCost(mname);
        if (c) {
          dayCost += c.costPerServing * Math.max(1, householdSize);
          costAny = true;
        }
        const aCost = addonCostTotal(getAddonsFromPlan(dayPlan, mt));
        if (aCost > 0) { dayCost += aCost * Math.max(1, householdSize); costAny = true; }
      }
      if (costAny) {
        lines.push(`💰 *Cost:* ${currencySymbol}${dayCost.toFixed(2)} for the day${householdSize > 1 ? ` (family of ${householdSize})` : ''}`);
        lines.push(`   _* = estimate (scan more receipts in SpendLens for exact ${currencySymbol.trim()})_`);
      }
      lines.push('');
    }

    lines.push('━━━━━━━━━━━━━━');
    lines.push('✨ Made with NestNutrin');
    lines.push('🌐 https://nestnutrin.com');
    const text = encodeURIComponent(lines.join('\n'));
    window.open(`https://wa.me/?text=${text}`, '_blank');
  }

  function shareGroceryListOnWhatsApp() {
    if (!currentList?.items?.length) return;

    // Cart = unpurchased to-buy items only. The new Cart-first UX treats
    // "purchased / removed from cart" identically (both leave the cart), so
    // the share output mirrors what the user actually sees on screen.
    const cart = currentList.items.filter(i => i.qty_to_buy > 0 && !i.purchased);
    const have = currentList.items.filter(i => i.qty_to_buy === 0 && i.qty_have > 0);

    const groupByCategory = <T extends { category?: string | null }>(items: T[]) =>
      items.reduce<Record<string, T[]>>((acc, item) => {
        const cat = item.category || 'Other';
        (acc[cat] = acc[cat] || []).push(item);
        return acc;
      }, {});

    const lines: string[] = [];
    lines.push('🛒 *NestNutrin – Weekly Grocery List*');
    lines.push(`📅 Week of ${weekStart}`);
    lines.push('');

    // Day-totals for prices (India pack offers only — UAE pricing is live
    // on the partner sites and not available here).
    let cartTotalIm = 0;
    let cartTotalBl = 0;

    if (cart.length > 0) {
      lines.push('*🛍️ My Cart*');
      Object.entries(groupByCategory(cart)).forEach(([cat, items]) => {
        lines.push(`\n*${cat}*`);
        items.forEach(i => {
          // Per-item pack-offer price (India only). When available we append
          // the cheaper of Instamart/Blinkit so the share message reads
          // like a real shopping list with money attached.
          const offers = packOffersByKey[offerKey(i.name, i.unit)] ?? [];
          const im = offers.find(o => o.store === 'instamart')?.line_total ?? 0;
          const bl = offers.find(o => o.store === 'blinkit')?.line_total ?? 0;
          cartTotalIm += im;
          cartTotalBl += bl;
          const cheaper = im > 0 && bl > 0 ? Math.min(im, bl) : (im || bl);
          const priceStr = cheaper > 0 ? ` – ₹${cheaper}` : '';
          lines.push(`• ${i.name} – ${i.qty_to_buy} ${i.unit}${priceStr}`);
        });
      });
      // Cart total (only if we resolved at least one price).
      if (cartTotalIm > 0 || cartTotalBl > 0) {
        const cheaperTotal = cartTotalIm > 0 && cartTotalBl > 0
          ? Math.min(cartTotalIm, cartTotalBl)
          : (cartTotalIm || cartTotalBl);
        const storeLabel = cartTotalIm > 0 && cartTotalBl > 0
          ? (cartTotalIm <= cartTotalBl ? 'Instamart' : 'Blinkit')
          : (cartTotalIm > 0 ? 'Instamart' : 'Blinkit');
        lines.push('');
        lines.push(`💰 *Cart total:* ₹${cheaperTotal} (cheapest at ${storeLabel})`);
      }
    }

    if (have.length > 0) {
      lines.push('');
      lines.push('*✅ Already in Kitchen*');
      have.forEach(i => lines.push(`• ${i.name} (${i.qty_have} ${i.unit})`));
    }

    lines.push('');
    lines.push('_Shared from NestNutrin_');

    const text = encodeURIComponent(lines.join('\n'));
    window.open(`https://wa.me/?text=${text}`, '_blank');
  }

  // Persist genDiet selection to localStorage so it survives page reloads
  useEffect(() => {
    localStorage.setItem('nn_genDiet', genDiet);
  }, [genDiet]);

  // Pre-fill generate form from profile.
  // NOTE: householdSize is deliberately NOT taken from profile.household_size.
  // familyTdee is summed from the actual household_members rows, so the
  // per-person target (familyTdee / householdSize) is only correct when
  // householdSize is the COUNT of those same members. profile.household_size is
  // a separate, frequently-stale field (defaults to 1); overriding the real
  // member count with it made per-person equal the whole-family total — e.g. a
  // family of 4 showed "6,948 kcal/person · 1 member" and pushed every meal's
  // portion factor to its cap. householdSize is owned by the member-fetch and
  // generate effects below.
  useEffect(() => {
    if (profile?.food_culture) setGenCulture(profile.food_culture);
  }, [profile?.food_culture]);

  // Fetch household members on mount to compute familyTdee immediately —
  // this makes calorie bars visible on every page load, not just after generate.
  useEffect(() => {
    async function loadFamilyTdee() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) return;
        const BASE = API_PREFIX;
        const res = await fetch(`${BASE}/api/household-members`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (!res.ok) return;
        const members = await res.json() as Array<{
          id?: string;
          name?: string;
          age?: number; gender?: string; weight_kg?: number; height_cm?: number;
          health_goal?: string; meal_goal?: string; health_conditions?: string[];
        }>;
        if (!Array.isArray(members) || members.length === 0) return;
        const breakdown = members.map((m, i) => ({
          name: (m.name?.trim() || `Member ${i + 1}`).toLowerCase(),
          tdee: calculateTDEE(m),
        }));
        const total = breakdown.reduce((sum, m) => sum + m.tdee, 0);
        setFamilyMembers(breakdown);
        // Keep the original-cased roster for the per-person generator UI.
        setGenMemberList(
          members.map((m, i) => ({
            id: (m.id ?? '').toString(),
            name: m.name?.trim() || `Member ${i + 1}`,
            age: typeof m.age === 'number' ? m.age : null,
            meal_goal: m.meal_goal ?? null,
          })),
        );
        setFamilyTdee(total);
        setHouseholdSize(members.length);
      } catch {
        // Non-fatal — bars will appear after first generate
      }
    }
    void loadFamilyTdee();
  }, []);

  // kcal lookup waterfall:
  //   MEAL_DB → SNACK_DB → library recipe (allRecipes.kcal) →
  //   AI-imported recipe (total_calories / servings) →
  //   mealKcalMap (cached from generate / community)
  // The library + imported fallbacks are critical: when the user picks a
  // recipe from Community/Recipes via the handoff, the slot would otherwise
  // show no kcal, no per-person grams and no cost chip because none of the
  // built-in DBs know the name.
  function getMealKcal(mealName: string): number {
    // Leftovers reuse the source recipe's kcal — the user still eats one
    // serving's worth of calories even though no new cooking happened.
    const lookupOne = (base: string): number => {
      const found = MEAL_DB.find(m => m.name === base);
      if (found) return found.kcal;
      const snack = Object.values(SNACK_DB).flat().find(s => s.name === base);
      if (snack) return snack.kcal;
      const key = base.toLowerCase().trim();
      const lib = (allRecipes ?? []).find(r => r?.name?.toLowerCase().trim() === key);
      // Library recipes store calories in the `nutrition` JSON, not a flat
      // `kcal` column — normalise to a realistic per-serving figure.
      const libKcal = lib
        ? recipeKcalPerServing(
            (lib as unknown as { nutrition?: unknown }).nutrition,
            (lib as unknown as { servings?: number | null }).servings,
          )
        : 0;
      if (libKcal > 0) return libKcal;
      const imp = (importedRecipes ?? []).find(r => r?.name?.toLowerCase().trim() === key);
      if (imp) {
        const servings = Number(imp.servings) || 1;
        const total = Number(imp.total_calories) || 0;
        if (servings > 0 && total > 0) return Math.round(total / servings);
      }
      const cached = mealKcalMap[base];
      if (cached && cached > 0) return cached;
      // recipeByName carries a kcal for imported (real), library (real) and
      // community (course-based estimate) recipes. This is what keeps the
      // per-person grams + day-calorie chip in sync with the cost chip — a
      // community dish resolves a cost here too, so without a matching kcal
      // the whole day summary would silently vanish (the reported bug where
      // only one day showed totals).
      const rec = recipeByName.get(key);
      if (rec?.kcal && rec.kcal > 0) return rec.kcal;
      // Final fallback: Add-a-side catalog seeds. Without this, standalone
      // items like "Rice" / "Sambar" added via Add-a-side contribute 0 kcal
      // and the row total visibly fails to update.
      const seed = SIDE_CATALOG_INDEX.get(key);
      if (seed) return seed.kcal;
      return 0;
    };
    // Primary: whole-slot lookup (handles combined recipes saved as one row,
    // e.g. "Dosa and Tomato Chutney").
    const whole = lookupOne(baseMealName(mealName));
    if (whole > 0) return whole;
    // Fallback: sum per component (mixed leftover+fresh slots, or combined
    // names that aren't a single saved recipe).
    const tagged = splitComponentsTagged(mealName);
    if (tagged.length <= 1) return mealKcalMap[mealName] ?? 0;
    return tagged.reduce((s, t) => s + lookupOne(t.base), 0);
  }

  // Cookable grams for one family member: scale the nominal serving so the
  // portion delivers that member's required meal calories PLUS the 10% buffer
  // (never less). Capped at MAX_PORTION_FACTOR so a calorie-light dish doesn't
  // produce an absurd quantity. Shared by the day card + the share text so the
  // two never drift apart.
  function gramsForMember(memTdee: number, mealType: MealType, mealKcal: number): number {
    if (mealKcal <= 0) return 0;
    const memMealTarget = memTdee * (mealSplitPct[mealType] / 100);
    const factor = Math.min((memMealTarget * PORTION_BUFFER) / mealKcal, MAX_PORTION_FACTOR);
    return Math.round((factor * REF_SERVING_GRAMS[mealType]) / 5) * 5;
  }

  // Per-meal portion factor used to scale a dish's per-serving kcal/cost so the
  // family hits its per-person calorie target for that slot (plus the 10%
  // buffer), capped at MAX_PORTION_FACTOR. Shared by the day card and the
  // WhatsApp day share so both report the same scaled family totals instead of
  // the share double-counting raw per-serving kcal × household (which inflated
  // the "kcal for family" figure well past the household target).
  function portionFactor(mealType: MealType, mealKcal: number): number {
    if (mealKcal <= 0 || familyTdee <= 0) return 1;
    const avgTarget = (familyTdee / Math.max(1, householdSize)) * (mealSplitPct[mealType] / 100);
    if (avgTarget <= 0) return 1;
    return Math.min((avgTarget * PORTION_BUFFER) / mealKcal, MAX_PORTION_FACTOR);
  }

  const addonPlan = addonTarget ? plans?.find(p => p.plan_date === addonTarget.date) : undefined;
  const currentAddons = addonTarget ? getAddonsFromPlan(addonPlan, addonTarget.mealType) : {};

  function getMealOptions(mealType: MealType): Array<{ name: string; kcal: number; allergens: string[]; source: 'community' | 'library' | 'meal-db' }> {
    const out: Array<{ name: string; kcal: number; allergens: string[]; source: 'community' | 'library' | 'meal-db' }> = [];
    const seen = new Set<string>();
    const add = (name: string, kcal: number, allergens: string[], source: 'community' | 'library' | 'meal-db') => {
      const key = name.toLowerCase().trim();
      if (!key || seen.has(key)) return;
      seen.add(key);
      out.push({ name, kcal, allergens, source });
    };

    // Show the user's saved recipes first — from Community ("My recipes")
    // and the Recipes library — then append curated MEAL_DB suggestions
    // filtered by course / culture / diet so the slot always has options.
    const courseMatches = (raw: string | null | undefined): boolean => {
      if (!raw) return true;
      const c = raw.toLowerCase();
      if (mealType === 'Snack') return c.includes('snack') || c.includes('appetizer');
      return c.includes('main') || c.includes('breakfast') || c.includes('lunch') || c.includes('dinner') || c.includes('curry') || c.includes('rice');
    };
    const dietMatches = (raw: string | null | undefined): boolean => {
      if (!raw) return true;
      const d = raw.toLowerCase();
      if (diet === 'Non-Veg') return true;
      if (diet === 'Vegan') return d.includes('vegan');
      if (diet === 'Eggetarian') return !d.includes('non-veg') || d.includes('egg');
      return !d.includes('non-veg');
    };

    for (const r of communityRecipes ?? []) {
      if (!r?.title) continue;
      if (!courseMatches(r.course) || !dietMatches(r.diet)) continue;
      add(r.title, 0, [], 'community');
    }
    for (const r of allRecipes ?? []) {
      if (!r?.name) continue;
      const rCourse = (r as unknown as { course?: string | null }).course;
      const rDiet = (r as unknown as { diet?: string | null }).diet;
      if (!courseMatches(rCourse) || !dietMatches(rDiet)) continue;
      const kcal = Number((r as unknown as { kcal?: number | string | null }).kcal ?? 0) || 0;
      add(r.name, kcal, [], 'library');
    }

    // Curated suggestions from MEAL_DB, appended after the user's saved
    // recipes. Filtered by mealType (course), the existing diet logic, and
    // culture: meals whose culture matches the selected one, or — when the
    // user's selected culture is Pan-Indian — every culture.
    for (const m of MEAL_DB) {
      if (m.course !== mealType) continue;
      if (!(m.culture === culture || culture === 'Pan-Indian')) continue;
      if (!dietMatches(m.diet)) continue;
      add(m.name, m.kcal, m.allergens, 'meal-db');
    }

    return out;
  }

  function toggleAllergen(a: string) {
    setExcludeAllergens(prev =>
      prev.includes(a) ? prev.filter(x => x !== a) : [...prev, a]
    );
  }

  function openPicker(date: string, mealType: MealType) {
    setPickerTarget({ date, mealType });
    setPickerOpen(true);
  }

  function openAddonPanel(date: string, mealType: MealType, e: React.MouseEvent) {
    e.stopPropagation();
    setAddonTarget({ date, mealType });
    setCustomAddonName('');
    setCustomAddonKcal('');
  }

  function selectMeal(mealName: string) {
    if (!pickerTarget) return;
    const key = pickerTarget.mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
    upsertMealPlan.mutate(
      { data: { plan_date: pickerTarget.date, [key]: mealName } },
      {
        onSuccess: () => {
          void refetch();
          setPickerOpen(false);
          toast({ title: `${pickerTarget.mealType} set to ${mealName}` });
        },
        onError: () => {
          toast({ title: 'Failed to save meal', variant: 'destructive' });
        },
      }
    );
  }

  // Carry a meal forward as a leftover. Writes "<name> (Leftovers)" into the
  // target slot — the row render then zeros its cost and the source row's
  // cost auto-doubles via the leftoverCountByMealKey map below.
  function markAsLeftover(targetDate: string, targetMeal: MealType) {
    if (!leftoverSource) return;
    const base = baseMealName(leftoverSource.mealName);
    const key = targetMeal.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
    upsertMealPlan.mutate(
      { data: { plan_date: targetDate, [key]: `${base}${LEFTOVER_TAG}` } },
      {
        onSuccess: () => {
          void refetch();
          setLeftoverSource(null);
          toast({ title: `Leftovers added to ${targetMeal}` });
        },
        onError: () => toast({ title: 'Failed to add leftovers', variant: 'destructive' }),
      },
    );
  }

  // Append a fresh accompaniment (e.g. Chapati, Rice) onto an existing slot —
  // used by the "+ Add" button that appears on slots containing a carried-
  // forward leftover. The slot string becomes "<existing>, <newItem>".
  // Remove one component from a multi-dish slot. Rebuilds the slot string
  // from the remaining tagged components (preserving their leftover state).
  // If the last component is removed, the slot column is set to null.
  function removeComponentFromSlot(date: string, mealType: MealType, current: string, componentBase: string) {
    const key = mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
    const wanted = componentBase.toLowerCase().trim();
    const remaining = splitComponentsTagged(current).filter(
      t => t.base.toLowerCase().trim() !== wanted,
    );
    const rebuilt = remaining.length === 0
      ? null
      : remaining.map(t => t.leftover ? `${t.base}${LEFTOVER_TAG}` : t.base).join(', ');
    upsertMealPlan.mutate(
      { data: { plan_date: date, [key]: rebuilt } },
      {
        onSuccess: () => {
          void refetch();
          if (rebuilt === null) {
            setEditSlotTarget(null);
          } else {
            setEditSlotTarget(prev => prev ? { ...prev, current: rebuilt } : prev);
          }
          toast({ title: `Removed ${componentBase}` });
        },
        onError: () => toast({ title: 'Failed to remove dish', variant: 'destructive' }),
      },
    );
  }

  function addSideToSlot(itemName: string) {
    if (!sideAddTarget) return;
    const key = sideAddTarget.mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
    // Dedupe: if the slot already contains this item (case-insensitive,
    // ignoring leftover suffix), do nothing — prevents accidental
    // duplicate appends from repeated taps.
    const existing = splitComponentsTagged(sideAddTarget.current);
    const wanted = itemName.toLowerCase().trim();
    if (existing.some(t => t.base.toLowerCase().trim() === wanted)) {
      toast({ title: `${itemName} is already in this slot` });
      setSideAddTarget(null);
      return;
    }
    const combined = `${sideAddTarget.current}, ${itemName}`;
    upsertMealPlan.mutate(
      { data: { plan_date: sideAddTarget.date, [key]: combined } },
      {
        onSuccess: () => {
          void refetch();
          setSideAddTarget(null);
          toast({ title: `Added ${itemName}` });
        },
        onError: () => toast({ title: 'Failed to add side', variant: 'destructive' }),
      },
    );
  }

  async function estimateCustomItem() {
    const text = customItemText.trim();
    if (!text || customItemLoading || !sideAddTarget) return;
    // Tag this request and remember which slot launched it. If the user
    // switches/closes the sheet before it resolves, the stale response is
    // dropped (guards against attaching an estimate to the wrong slot).
    const reqId = ++customItemReqRef.current;
    const slotKey = `${sideAddTarget.date}|${sideAddTarget.mealType}`;
    const stillCurrent = () =>
      customItemReqRef.current === reqId &&
      !!sideAddTarget &&
      `${sideAddTarget.date}|${sideAddTarget.mealType}` === slotKey;
    setCustomItemLoading(true);
    setCustomItemError(null);
    setCustomItemResult(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error('Not authenticated');
      const BASE = API_PREFIX;
      const res = await fetch(`${BASE}/api/meal/estimate-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ description: text, currency: priceCurrency }),
      });
      const data = (await res.json()) as {
        name: string; emoji: string; kcal: number; cost: number; note?: string; error?: string;
      };
      if (!stillCurrent()) return;
      if (!res.ok) throw new Error(data.error ?? 'Could not estimate this item');
      setCustomItemResult({ name: data.name, emoji: data.emoji, kcal: data.kcal, cost: data.cost, note: data.note });
    } catch (e) {
      if (!stillCurrent()) return;
      setCustomItemError(e instanceof Error ? e.message : 'Could not estimate this item');
    } finally {
      if (stillCurrent()) setCustomItemLoading(false);
    }
  }

  function resetCustomItem() {
    // Invalidate any in-flight estimate so a late response can't repopulate.
    customItemReqRef.current++;
    setCustomItemText('');
    setCustomItemResult(null);
    setCustomItemError(null);
    setCustomItemLoading(false);
  }

  // Persist an AI-estimated custom item as an add-on on the side-sheet's slot.
  function addCustomItemToSlot() {
    if (!sideAddTarget || !customItemResult) return;
    const { date, mealType } = sideAddTarget;
    const dp = plans?.find(p => p.plan_date === date);
    const existing = getAddonsFromPlan(dp, mealType);
    const addonKey = `${mealType.toLowerCase()}_addons` as 'breakfast_addons' | 'lunch_addons' | 'snack_addons' | 'dinner_addons';
    const updated: AddonMap = {
      ...existing,
      [customItemResult.name]: { kcal: customItemResult.kcal, cost: customItemResult.cost, emoji: customItemResult.emoji },
    };
    upsertMealPlan.mutate(
      { data: { plan_date: date, [addonKey]: updated } },
      {
        onSuccess: () => {
          void refetch();
          toast({ title: `Added ${customItemResult.name}` });
          resetCustomItem();
          setSideAddTarget(null);
        },
        onError: () => toast({ title: 'Failed to add item', variant: 'destructive' }),
      },
    );
  }

  function saveAddons(newAddons: AddonMap) {
    if (!addonTarget) return;
    const addonKey = `${addonTarget.mealType.toLowerCase()}_addons` as 'breakfast_addons' | 'lunch_addons' | 'snack_addons' | 'dinner_addons';
    upsertMealPlan.mutate(
      { data: { plan_date: addonTarget.date, [addonKey]: newAddons } },
      {
        onSuccess: () => { void refetch(); },
        onError: () => { toast({ title: 'Failed to save add-on', variant: 'destructive' }); },
      }
    );
  }

  function addQuickAddon(name: string, kcal: number) {
    const updated: AddonMap = { ...currentAddons, [name]: { kcal, cost: 0 } };
    saveAddons(updated);
  }

  function removeAddon(name: string) {
    const updated = { ...currentAddons };
    delete updated[name];
    saveAddons(updated);
  }

  function addCustomAddon() {
    if (!customAddonName.trim() || !customAddonKcal) return;
    const kcal = parseInt(customAddonKcal);
    if (isNaN(kcal) || kcal <= 0) return;
    const updated: AddonMap = { ...currentAddons, [customAddonName.trim()]: { kcal, cost: 0 } };
    saveAddons(updated);
    setCustomAddonName('');
    setCustomAddonKcal('');
  }

  const MEAL_GOAL_BADGE = (g: string): string => {
    switch (g) {
      case 'Infant': return 'bg-pink-100 text-pink-700';
      case 'Toddler': return 'bg-amber-100 text-amber-700';
      case 'Fat-loss': return 'bg-sky-100 text-sky-700';
      case 'Muscle-gain': return 'bg-indigo-100 text-indigo-700';
      case 'Pregnancy': return 'bg-rose-100 text-rose-700';
      case 'Diabetic-friendly': return 'bg-teal-100 text-teal-700';
      case 'Mixed': return 'bg-violet-100 text-violet-700';
      default: return 'bg-muted text-muted-foreground';
    }
  };

  // Group persisted per-member meals for a date+slot into display lines:
  // identical adult meals collapse to a single "Family" line; Infant/Toddler
  // are always listed separately. Returns [] when no per-member rows exist
  // (planner then shows just the single family meal as before).
  function memberBreakdownFor(
    dateStr: string,
    key: 'breakfast' | 'lunch' | 'snack' | 'dinner',
  ): { label: string; goal: string; meal: string; kcal: number }[] {
    const rows = memberPlans.filter(r => r.plan_date === dateStr);
    if (rows.length === 0) return [];
    type E = { name: string; goal: string; meal: string; kcal: number };
    const entries: E[] = rows
      .map(r => ({
        name: r.member_name,
        goal: r.meal_goal || 'General',
        meal: (r[key] ?? '').trim(),
        kcal: Number(r[`${key}_kcal` as keyof MemberMealRow] ?? 0),
      }))
      .filter(e => e.meal);
    if (entries.length === 0) return [];
    const isBaby = (g: string) => g === 'Infant' || g === 'Toddler';
    const adults = entries.filter(e => !isBaby(e.goal));
    const babies = entries.filter(e => isBaby(e.goal));
    const out: { label: string; goal: string; meal: string; kcal: number }[] = [];
    const byMeal = new Map<string, E[]>();
    adults.forEach(e => {
      const list = byMeal.get(e.meal) ?? [];
      list.push(e);
      byMeal.set(e.meal, list);
    });
    if (byMeal.size === 1 && adults.length > 1) {
      const [meal, list] = [...byMeal.entries()][0];
      const goal = list.every(x => x.goal === list[0].goal) ? list[0].goal : 'Mixed';
      out.push({ label: 'Family', goal, meal, kcal: list[0].kcal });
    } else {
      for (const [meal, list] of byMeal) {
        const goal = list.every(x => x.goal === list[0].goal) ? list[0].goal : 'Mixed';
        out.push({ label: list.map(x => x.name).join(', '), goal, meal, kcal: list[0].kcal });
      }
    }
    babies.forEach(e => out.push({ label: e.name, goal: e.goal, meal: e.meal, kcal: e.kcal }));
    return out;
  }

  function getDayCalories(dayPlan: { breakfast?: string | null; lunch?: string | null; snack?: string | null; dinner?: string | null } | undefined, fullPlan?: MealPlan): number {
    let total = 0;
    for (const mType of MEAL_TYPES) {
      const key = mType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
      const mealName = dayPlan?.[key];
      if (mealName) total += getMealKcal(mealName);
      if (fullPlan) total += addonKcalTotal(getAddonsFromPlan(fullPlan, mType));
    }
    return total;
  }

  // Current override for a member, falling back to the family defaults so a
  // freshly-opened per-person card mirrors what the family flow would do.
  function getMemberPref(m: { id: string; meal_goal: string | null }) {
    const existing = memberPrefs[m.id];
    if (existing) return existing;
    const storedGoal = (m.meal_goal ?? '').trim();
    return {
      diet: genDiet,
      culture: genCulture,
      goal: GEN_CATEGORIES.includes(storedGoal) ? storedGoal : 'All',
    };
  }

  function setMemberPref(
    m: { id: string; meal_goal: string | null },
    patch: Partial<{ diet: string; culture: string; goal: string }>,
  ) {
    setMemberPrefs(prev => ({
      ...prev,
      [m.id]: { ...getMemberPref(m), ...patch },
    }));
  }

  async function generateWeekPlan() {
    setGenerating(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error('Not authenticated');

      const BASE = API_PREFIX;

      // Normalize the user's percentage split to fractions summing to 1 so the
      // backend selects meals against the same per-slot targets the UI displays.
      const splitTotal = MEAL_TYPES.reduce((s, m) => s + mealSplitPct[m], 0) || 1;
      const meal_split = {
        breakfast: mealSplitPct.Breakfast / splitTotal,
        lunch: mealSplitPct.Lunch / splitTotal,
        snack: mealSplitPct.Snack / splitTotal,
        dinner: mealSplitPct.Dinner / splitTotal,
      };

      const genRes = await fetch(`${BASE}/api/meal-plans/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          diet: genDiet,
          culture: genCulture,
          category: genCategory,
          prefer_saved: preferSaved,
          days: Math.min(7, Math.max(1, Math.round(planDays))),
          // Anchor the plan to the week the planner is showing (the user's local
          // start date), so the backend doesn't begin a day early off its own
          // UTC clock and push the first day out of the visible week.
          start_date: weekStart,
          meal_split,
          // Per-person mode: send each member's own diet/cuisine/goal so the
          // backend overrides the family defaults for that member's plan.
          ...(genMode === 'individual' && genMemberList.length > 0
            ? {
                members: genMemberList.map(m => {
                  const p = getMemberPref(m);
                  return { id: m.id, name: m.name, diet: p.diet, culture: p.culture, goal: p.goal };
                }),
              }
            : {}),
        }),
      });
      const genData = (await genRes.json()) as {
        plans: { plan_date: string; breakfast: string; lunch: string; snack: string; dinner: string }[];
        family_tdee: number;
        household_size: number;
        meal_kcal_map?: Record<string, number>;
        member_plans?: MemberMealRow[];
        error?: string;
      };
      if (!genRes.ok) throw new Error(genData.error ?? 'Generation failed');

      setFamilyTdee(genData.family_tdee);
      setHouseholdSize(genData.household_size || 1);
      if (genData.meal_kcal_map) {
        setMealKcalMap(prev => {
          const merged = { ...prev, ...genData.meal_kcal_map };
          try { localStorage.setItem('nn_mealKcalMap', JSON.stringify(merged)); } catch { /* quota exceeded */ }
          return merged;
        });
      }

      const bulkRes = await fetch(`${BASE}/api/meal-plans/bulk`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          plans: genData.plans,
          // Wipe the entire visible week first so a smaller plan
          // (e.g. 1 day) replaces — rather than overlays — any
          // previous longer plan still sitting in those date slots.
          clear_range: { from: weekStart, to: weekEnd },
        }),
      });
      if (!bulkRes.ok) throw new Error('Failed to save generated plans');

      setMemberPlans((genData.member_plans ?? []) as MemberMealRow[]);
      setGeneratedThisSession(true);
      setGenerateOpen(false);
      void refetch();
      toast({
        title: `${Math.min(7, Math.max(1, Math.round(planDays)))}-day plan generated!`,
        description: `Family calorie target: ${genData.family_tdee.toLocaleString()} kcal/day`,
      });
    } catch (e) {
      toast({ title: 'Generation failed', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setGenerating(false);
    }
  }

  // ─── Inventory-First (Reverse) Planning ────────────────────────────────
  // Asks the server to build a week from the user's Kitchen Inventory and
  // their favorite recipes. The plan is shown in a preview sheet first;
  // applying it writes via the same bulk endpoint the auto-generator uses.
  async function planFromKitchen(days: number = 7) {
    setInvPlanLoading(true);
    setInvPlanError(null);
    setInvPlanResult(null);
    setInvPlanOpen(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error('Not authenticated');
      const BASE = API_PREFIX;
      // Anchor the generated plan to the currently-visible week start so the
      // preview lines up with what the user is looking at, not "today".
      const startDate = weekStart;
      const safeDays = Math.min(7, Math.max(1, Math.round(days)));
      const splitTotal = MEAL_TYPES.reduce((s, m) => s + mealSplitPct[m], 0) || 1;
      const meal_split = {
        breakfast: mealSplitPct.Breakfast / splitTotal,
        lunch: mealSplitPct.Lunch / splitTotal,
        snack: mealSplitPct.Snack / splitTotal,
        dinner: mealSplitPct.Dinner / splitTotal,
      };
      const res = await fetch(`${BASE}/api/meal-plans/inventory-generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ start_date: startDate, days: safeDays, meal_split }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? 'Failed to plan from kitchen');
      setInvPlanResult(data as InvPlanResult);
    } catch (e) {
      setInvPlanError((e as Error).message);
    } finally {
      setInvPlanLoading(false);
    }
  }

  async function applyInvPlan() {
    if (!invPlanResult) return;
    setInvPlanApplying(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error('Not authenticated');
      const BASE = API_PREFIX;
      const plans = invPlanResult.plan.map(d => ({
        plan_date: d.plan_date,
        breakfast: d.breakfast ?? '',
        lunch: d.lunch ?? '',
        snack: d.snack ?? '',
        dinner: d.dinner ?? '',
      }));
      const r = await fetch(`${BASE}/api/meal-plans/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          plans,
          // Replace the visible week so a shorter plan-from-kitchen
          // (e.g. 1 day) doesn't leave older days hanging around.
          clear_range: { from: weekStart, to: weekEnd },
        }),
      });
      if (!r.ok) throw new Error('Failed to save plan');
      setInvPlanOpen(false);
      setInvPlanResult(null);
      void refetch();
      toast({ title: 'Plan applied!', description: 'Built from what you have on hand.' });
    } catch (e) {
      toast({ title: 'Apply failed', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setInvPlanApplying(false);
    }
  }

  // Mark the currently-open cost-sheet meal as cooked: server parses its
  // ingredient list and decrements matching kitchen_items.
  async function cookCurrentMeal() {
    if (!costSheet) return;
    setCooking(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error('Not authenticated');
      const BASE = API_PREFIX;
      const r = await fetch(`${BASE}/api/meal-plans/deduct`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ recipe_name: costSheet.mealName, servings: householdSize || 4 }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error ?? 'Deduction failed');
      const n = (data.deducted ?? []).length;
      toast({
        title: n > 0 ? `Cooked! Deducted ${n} ingredient${n === 1 ? '' : 's'}` : 'Cooked!',
        description: n === 0 ? 'No matching kitchen items to deduct.' : (data.deducted as { name: string }[]).slice(0, 3).map(d => d.name).join(', '),
      });
    } catch (e) {
      toast({ title: 'Failed to deduct', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setCooking(false);
    }
  }

  const mealOptions = pickerTarget ? getMealOptions(pickerTarget.mealType) : [];

  const MEAL_CHIP: Record<MealType, string> = {
    Breakfast: 'bg-green-100 text-green-800 border-green-200',
    Lunch: 'bg-blue-100 text-blue-800 border-blue-200',
    Snack: 'bg-yellow-100 text-yellow-800 border-yellow-200',
    Dinner: 'bg-purple-100 text-purple-800 border-purple-200',
  };
  const MEAL_BAR: Record<MealType, string> = {
    Breakfast: 'bg-green-500',
    Lunch: 'bg-blue-500',
    Snack: 'bg-yellow-400',
    Dinner: 'bg-purple-500',
  };
  return (
    <div className="flex flex-col h-full overflow-hidden pb-2 bg-background">
      {/* ─── Header ─────────────────────────────────────────── */}
      <div className="glass glass-bar border-x-0 border-t-0 px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-2">
        {/* While a plan is being generated, hide the TDEE summary and
            meal calorie split so only the generate controls remain
            visible — keeps focus on the in-progress action. */}
        {/* Family TDEE one-line summary */}
        {familyTdee > 0 && !(generating || invPlanLoading) && (
          <div className="mt-2 flex items-center gap-1.5 text-[11px]">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 flex-shrink-0" />
            <span className="text-foreground">
              <b>{Math.round(familyTdee / Math.max(1, householdSize)).toLocaleString()}</b>
              <span className="text-muted-foreground"> kcal/person · </span>
              <b>{familyTdee.toLocaleString()}</b>
              <span className="text-muted-foreground"> kcal family · </span>
              <b>{householdSize}</b>
              <span className="text-muted-foreground"> members</span>
            </span>
          </div>
        )}

        {/* Meal calorie split — compact collapsible bar */}
        {familyTdee > 0 && !(generating || invPlanLoading) && (
          <div className="mt-1.5">
            <button
              onClick={() => setSplitPanelOpen(o => !o)}
              className="w-full flex items-center gap-1.5 text-[11px]"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-orange-500 flex-shrink-0" />
              <span className="font-semibold text-foreground">Meal calorie split</span>
              <ChevronDown
                size={13}
                className={`ml-auto text-muted-foreground transition-transform ${splitPanelOpen ? 'rotate-180' : ''}`}
              />
            </button>
            <div className="mt-1 flex h-4 rounded-full overflow-hidden border border-border">
              {MEAL_TYPES.map(m => (
                <div
                  key={m}
                  className={`${MEAL_BAR[m]} flex items-center justify-center text-[9px] font-bold text-white`}
                  style={{ width: `${mealSplitPct[m]}%` }}
                >
                  {m[0]}:{mealSplitPct[m]}%
                </div>
              ))}
            </div>
            {splitPanelOpen && (
              <div className="mt-2 space-y-1.5">
                {MEAL_TYPES.map(m => (
                  <div key={m} className="flex items-center gap-2">
                    <span className="text-[10px] font-semibold text-foreground w-16 flex-shrink-0">{m}</span>
                    <button
                      onClick={() => adjustMealSplit(m, -5)}
                      className="w-5 h-5 rounded-full bg-muted text-foreground flex items-center justify-center active:scale-95"
                      aria-label={`Decrease ${m}`}
                    >
                      <Minus size={10} />
                    </button>
                    <span className="text-[11px] font-bold w-9 text-center tabular-nums">{mealSplitPct[m]}%</span>
                    <button
                      onClick={() => adjustMealSplit(m, 5)}
                      className="w-5 h-5 rounded-full bg-muted text-foreground flex items-center justify-center active:scale-95"
                      aria-label={`Increase ${m}`}
                    >
                      <Plus size={10} />
                    </button>
                    <span className="ml-auto text-[10px] text-muted-foreground tabular-nums">
                      {Math.round((familyTdee / Math.max(1, householdSize)) * (mealSplitPct[m] / 100))} kcal
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ─── Generate controls — day-count picker first, then mode
            toggle, then the primary CTA at the very bottom (per user
            request: button should sit beneath the mode-toggle row). */}
        <div className={`mt-3 flex items-center gap-2 transition-opacity ${(generating || invPlanLoading) ? 'opacity-50 pointer-events-none' : ''}`}>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex-shrink-0">
            Days
          </span>
          <div className="flex-1 flex items-center gap-1">
            {[1, 2, 3, 4, 5, 6, 7].map(d => (
              <button
                key={d}
                onClick={() => setPlanDays(d)}
                className={`flex-1 h-7 !px-2 !py-0 !text-[12px] font-bold tabular-nums ${
                  planDays === d
                    ? 'chip-glass chip-glass-active'
                    : 'glass chip-glass text-muted-foreground'
                }`}
                title={`Plan ${d} day${d === 1 ? '' : 's'}`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        <div className={`mt-2 grid grid-cols-2 gap-1 p-1 bg-muted/40 rounded-2xl transition-opacity ${(generating || invPlanLoading) ? 'opacity-50 pointer-events-none' : ''}`}>
          <button
            onClick={() => setPlanMode('available')}
            className={`flex flex-col items-center gap-0.5 px-2 py-2 rounded-xl transition-all ${
              planMode === 'available'
                ? 'bg-card shadow-sm border border-amber-300'
                : 'hover:bg-card/60'
            }`}
          >
            <span className="flex items-center gap-1.5 text-[12px] font-bold text-foreground">
              <Refrigerator size={13} className="text-amber-600" />
              Plan with Available
            </span>
            <span className="text-[9.5px] text-muted-foreground leading-tight text-center">
              {planDays}-day meal plan based on kitchen inventory
            </span>
          </button>
          <button
            onClick={() => setPlanMode('buy')}
            className={`flex flex-col items-center gap-0.5 px-2 py-2 rounded-xl transition-all ${
              planMode === 'buy'
                ? 'bg-card shadow-sm border border-green-400'
                : 'hover:bg-card/60'
            }`}
          >
            <span className="flex items-center gap-1.5 text-[12px] font-bold text-foreground">
              <ShoppingBag size={13} className="text-green-700" />
              Plan &amp; Buy
            </span>
            <span className="text-[9.5px] text-muted-foreground leading-tight text-center">
              Based on the meal plan, I&apos;ll buy the provisions
            </span>
          </button>
        </div>

        {/* Primary CTA sits at the very bottom of the header — below
            the mode toggle — so the user picks days + mode first,
            then taps Generate. */}
        {(() => {
          const planPending = generating || invPlanLoading;
          return (
            <button
              onClick={() => {
                if (planPending) return;
                if (planMode === 'available') {
                  void planFromKitchen(planDays);
                } else {
                  setGenerateOpen(true);
                }
              }}
              disabled={planPending}
              aria-busy={planPending}
              className="mt-3 w-full flex items-center justify-center gap-2 text-sm font-bold text-white bg-green-700 hover:bg-green-800 active:scale-[0.99] transition-all rounded-2xl py-3 shadow-sm disabled:opacity-70 disabled:cursor-not-allowed disabled:active:scale-100"
            >
              {planPending ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  Generating…
                </>
              ) : (
                <>
                  {generatedThisSession ? <RefreshCw size={16} /> : <Wand2 size={16} />}
                  Generate Meal Plan
                </>
              )}
            </button>
          );
        })()}
      </div>

      {/* ─── Main content ────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto px-3 pt-2 pb-2 space-y-2">
        {/* ── Grocery List Panel (compact) ────────────────────────── */}
        {currentList && (
          <div className="rounded-2xl border border-border/40 bg-card/90 shadow-[0_8px_24px_rgba(0,0,0,0.06)] overflow-hidden">
            <div className="flex items-center px-3 py-1.5 gap-2">
              <button
                className="flex-1 flex items-center gap-2 text-left"
                onClick={() => setGroceryOpen(true)}
              >
                <ShoppingBag size={14} className="text-secondary flex-shrink-0" />
                <span className="font-semibold text-xs text-foreground">Grocery list</span>
                {currentList.items && (
                  <Badge className="bg-secondary/10 text-secondary border-0 text-[10px] px-2">
                    {currentList.items.filter(i => i.qty_to_buy > 0).length} to buy
                  </Badge>
                )}
              </button>
              <button
                onClick={openEditList}
                className="flex-shrink-0 flex items-center gap-1.5 border border-border hover:bg-muted/50 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors"
                title="Edit grocery list"
              >
                <Pencil size={12} />
                Edit
              </button>
              <button
                onClick={shareGroceryListOnWhatsApp}
                className="flex-shrink-0 flex items-center gap-1.5 bg-[#25D366] hover:bg-[#1ebe5d] text-white rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors"
                title="Share on WhatsApp"
              >
                <Share2 size={12} />
                Share
              </button>
              <button onClick={() => setGroceryOpen(true)} className="flex-shrink-0 p-1" title="Open list">
                <ChevronRight size={16} className="text-muted-foreground" />
              </button>
            </div>
          </div>
        )}

        {/* ── Grocery List Fullscreen Sheet ──────────────────────────── */}
        <Sheet open={groceryOpen} onOpenChange={setGroceryOpen}>
          <SheetContent side="bottom" className="h-[100vh] max-h-[100vh] p-0 rounded-none overflow-hidden">
            <div className="flex h-full flex-col bg-background">
              <SheetHeader
                className="px-4 pb-3 glass glass-bar border-x-0 border-t-0"
                style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1rem)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <SheetTitle className="text-lg font-bold flex items-center gap-2">
                    {/* Explicit back button — the default Sheet close X sits
                        under the iOS status bar on standalone PWAs, so users
                        had no visible way out. */}
                    <button
                      onClick={() => setGroceryOpen(false)}
                      className="flex items-center justify-center w-8 h-8 -ml-1 rounded-full hover:bg-muted active:scale-95 transition"
                      title="Back"
                      aria-label="Back"
                    >
                      <ChevronLeft size={20} className="text-foreground" />
                    </button>
                    <ShoppingBag size={18} className="text-secondary" />
                    My Cart
                  </SheetTitle>
                  <div className="flex items-center gap-1.5 mr-7">
                    {/* "+ Add" opens the full edit sheet (lives further down
                        the file at editListOpen) where the user can add,
                        rename, re-quantity, recategorise and delete items
                        in one place. Putting it in the cart header is the
                        shortest path to "add an item" the user asked for.
                        mr-7 keeps the row clear of the SheetContent close X. */}
                    {currentList && (
                      <button
                        onClick={openEditList}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-secondary/10 text-secondary text-[11px] font-semibold hover:bg-secondary/20 active:scale-95 transition"
                        title="Add or edit items"
                      >
                        <Plus size={12} />
                        Add / Edit
                      </button>
                    )}
                    {currentList?.items && currentList.items.some(i => i.qty_to_buy > 0 && !i.purchased) && (
                      <button
                        onClick={shareGroceryListOnWhatsApp}
                        className="flex items-center justify-center w-9 h-9 rounded-full bg-[#25D366] text-white hover:bg-[#1ebe5d] active:scale-95 transition"
                        title="Share cart on WhatsApp"
                        aria-label="Share cart on WhatsApp"
                      >
                        <svg viewBox="0 0 32 32" width="18" height="18" fill="currentColor" aria-hidden="true">
                          <path d="M19.11 17.205c-.372 0-1.088 1.39-1.518 1.39a.63.63 0 0 1-.315-.1c-.802-.402-1.504-.817-2.163-1.447-.545-.516-1.146-1.29-1.46-1.963a.426.426 0 0 1-.073-.215c0-.33.99-.945.99-1.49 0-.143-.73-2.09-.832-2.335-.143-.372-.214-.487-.6-.487-.187 0-.36-.043-.53-.043-.302 0-.53.115-.746.315-.688.645-1.032 1.318-1.06 2.264v.114c-.015.99.472 1.977 1.017 2.78 1.23 1.82 2.65 3.41 4.554 4.34.616.302 2.035.928 2.722.928.99 0 2.166-.832 2.166-1.832 0-.402-.187-.85-.46-1.122-.273-.288-1.118-.518-1.69-.518zM16.4 27.83c-1.93 0-3.804-.503-5.466-1.45L4.65 28l1.65-6.07a10.864 10.864 0 0 1-1.61-5.69C4.69 10.06 9.96 4.79 16.4 4.79c6.444 0 11.714 5.27 11.714 11.45 0 6.18-5.27 11.59-11.714 11.59zm0-21.27c-5.43 0-9.847 4.418-9.847 9.846 0 2.155.704 4.155 1.876 5.78l-.96 3.53 3.65-.94a9.798 9.798 0 0 0 5.281 1.474c5.43 0 9.846-4.418 9.846-9.846 0-5.43-4.418-9.846-9.846-9.846z"/>
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
                {currentList?.items && (
                  <p className="text-xs text-muted-foreground text-left">
                    {currentList.items.filter(i => i.qty_to_buy > 0 && !i.purchased).length} in cart · {currentList.items.filter(i => i.qty_to_buy === 0 && i.qty_have > 0).length} already in kitchen
                  </p>
                )}
              </SheetHeader>
              <div
                className="flex-1 overflow-y-auto bg-card"
                style={{ paddingBottom: basket.count > 0 ? 300 : 80 }}
              >
            {currentList && currentList.items && currentList.items.length > 0 && (() => {
              const allItems = currentList.items;
              const toBuyItems = allItems.filter(i => i.qty_to_buy > 0);
              const availableItems = allItems.filter(i => i.qty_to_buy === 0 && i.qty_have > 0);

              const toggleItem = (itemName: string) => {
                if (!currentList.id || !currentList.items) return;
                persistListItems(currentList.id, items =>
                  items.map(i => (i.name === itemName ? { ...i, purchased: !i.purchased } : i)),
                );
              };

              // Group items by category
              const groupByCategory = (items: typeof allItems) =>
                items.reduce<Record<string, typeof allItems>>((acc, item) => {
                  const cat = item.category || 'Other';
                  if (!acc[cat]) acc[cat] = [];
                  acc[cat].push(item);
                  return acc;
                }, {});

              const toBuyByCategory = groupByCategory(toBuyItems);
              const availableByCategory = groupByCategory(availableItems);

              return (
                <div className="border-t border-border/50 lg:max-w-3xl lg:mx-auto lg:w-full">
                  {/* Summary bar */}
                  <div className="px-4 py-2.5 bg-muted/30 border-b border-border/50 flex gap-4">
                    <div className="flex items-center gap-1.5">
                      <div className="w-2.5 h-2.5 rounded-full bg-secondary" />
                      <span className="text-[11px] font-semibold text-foreground">{toBuyItems.length} to purchase</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-2.5 h-2.5 rounded-full bg-green-500" />
                      <span className="text-[11px] font-semibold text-muted-foreground">{availableItems.length} already in kitchen</span>
                    </div>
                  </div>

                  {/* Items to purchase */}
                  {toBuyItems.length > 0 && (
                    <div className="pb-2">
                      <p className="px-4 pt-3 pb-1 text-[10px] font-bold text-secondary uppercase tracking-wider">
                        Need to Purchase ({toBuyItems.length})
                      </p>
                      {Object.entries(toBuyByCategory).map(([cat, items]) => (
                        <div key={cat} className="px-4 py-1.5">
                          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1">{cat}</p>
                          <div className="space-y-2">
                            {items.map(item => {
                              // Inline qty editor — commit on blur or Enter,
                              // cancel on Esc. We keep it as local sheet state
                              // so the user can scrub mistakes without writing
                              // to the server on every keystroke.
                              const isEditing = editingCartQty?.name === item.name;
                              const commitQty = () => {
                                if (!isEditing || !currentList.id || !currentList.items) {
                                  setEditingCartQty(null);
                                  return;
                                }
                                const raw = Number(editingCartQty.value);
                                const next = Number.isFinite(raw) && raw > 0 ? raw : item.qty_to_buy;
                                if (next !== item.qty_to_buy) {
                                  persistListItems(currentList.id, items =>
                                    items.map(i => (i.name === item.name ? { ...i, qty_to_buy: next } : i)),
                                  );
                                }
                                setEditingCartQty(null);
                              };
                              // Remove-from-cart = mark purchased. Same data
                              // shape as before, just framed as "out of cart"
                              // in the new UI. The item stays in the underlying
                              // weekly list so regenerating the plan brings it
                              // back automatically.
                              const removeFromCart = () => {
                                if (!currentList.id || !currentList.items) return;
                                persistListItems(currentList.id, items =>
                                  items.map(i => (i.name === item.name ? { ...i, purchased: true } : i)),
                                );
                              };
                              return (
                                <div
                                  key={item.name}
                                  className={`flex items-center gap-2 py-1.5 px-1 rounded-md group ${item.purchased ? 'opacity-50' : 'hover:bg-muted/40'}`}
                                >
                                  <button
                                    onClick={() => toggleItem(item.name)}
                                    className="flex-shrink-0 p-1.5 -m-1.5 rounded-full active:bg-muted transition"
                                    title={item.purchased ? 'Put back in cart' : 'Mark as bought'}
                                  >
                                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                                      item.purchased ? 'bg-secondary border-secondary' : 'border-border'
                                    }`}>
                                      {item.purchased && <Check size={10} className="text-white" strokeWidth={3} />}
                                    </div>
                                  </button>
                                  <div className="flex-1 min-w-0">
                                    <span className={`text-sm block truncate ${item.purchased ? 'line-through text-muted-foreground' : 'text-foreground font-medium'}`}>
                                      {item.name}
                                    </span>
                                    {item.qty_have > 0 && (
                                      <span className="text-[10px] text-muted-foreground">
                                        Have {item.qty_have} {item.unit} · Need {item.qty_needed} {item.unit}
                                      </span>
                                    )}
                                  </div>
                                  {/* Editable qty — tap to edit. Commit on
                                      blur / Enter. Width fixed so the row
                                      doesn't jump as digits change. */}
                                  {isEditing ? (
                                    <input
                                      autoFocus
                                      type="number"
                                      inputMode="decimal"
                                      step="0.01"
                                      min="0"
                                      value={editingCartQty.value}
                                      onChange={(e) => setEditingCartQty({ name: item.name, value: e.target.value })}
                                      onBlur={commitQty}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') { e.currentTarget.blur(); }
                                        if (e.key === 'Escape') { setEditingCartQty(null); }
                                      }}
                                      className="w-16 text-right text-sm font-bold text-secondary bg-secondary/10 border border-secondary/30 rounded px-1.5 py-0.5 outline-none focus:border-secondary"
                                    />
                                  ) : (
                                    <button
                                      onClick={() => setEditingCartQty({ name: item.name, value: String(item.qty_to_buy) })}
                                      className="flex items-center gap-1 px-2 py-0.5 rounded hover:bg-muted active:scale-95 transition"
                                      title="Tap to edit quantity"
                                    >
                                      <span className="text-sm font-bold text-secondary tabular-nums">{item.qty_to_buy}</span>
                                      <span className="text-[10px] text-muted-foreground">{item.unit}</span>
                                      <Pencil size={10} className="text-muted-foreground/60" />
                                    </button>
                                  )}
                                  {/* Remove from cart */}
                                  {!item.purchased && (
                                    <button
                                      onClick={removeFromCart}
                                      className="flex-shrink-0 p-1.5 rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-600 transition"
                                      title="Remove from cart"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Already in kitchen */}
                  {availableItems.length > 0 && (
                    <div className="border-t border-border/50 pb-2">
                      <p className="px-4 pt-3 pb-1 text-[10px] font-bold text-green-600 uppercase tracking-wider">
                        Already in Kitchen ({availableItems.length})
                      </p>
                      {Object.entries(availableByCategory).map(([cat, items]) => (
                        <div key={cat} className="px-4 py-1">
                          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1">{cat}</p>
                          <div className="space-y-1.5">
                            {items.map(item => (
                              <div key={item.name} className="flex items-center gap-3">
                                <div className="w-5 h-5 rounded-full bg-green-100 border-2 border-green-400 flex items-center justify-center flex-shrink-0">
                                  <Check size={10} className="text-green-600" strokeWidth={3} />
                                </div>
                                <span className="flex-1 text-sm text-muted-foreground truncate">{item.name}</span>
                                <div className="text-right flex-shrink-0">
                                  <span className="text-[11px] text-green-600 font-semibold">{item.qty_have} {item.unit}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Footer */}
                  <div className="px-4 py-3 border-t border-border/50 flex justify-between items-center">
                    <span className="text-[11px] text-muted-foreground">
                      {toBuyItems.filter(i => i.purchased).length} of {toBuyItems.length} purchased
                    </span>
                    {toBuyItems.length > 0 && (
                      <button
                        onClick={() => {
                          if (!currentList.id || !currentList.items) return;
                          const allPurchased = toBuyItems.every(i => i.purchased);
                          const updated = currentList.items.map(i =>
                            i.qty_to_buy > 0 ? { ...i, purchased: !allPurchased } : i,
                          );
                          updateProvisionList.mutate(
                            { id: currentList.id, data: { items: updated } },
                            { onSuccess: () => void refetchProvision() },
                          );
                        }}
                        className="text-[11px] font-semibold text-secondary hover:underline"
                      >
                        {toBuyItems.every(i => i.purchased) ? 'Uncheck all' : 'Check all'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            {currentList && (!currentList.items || currentList.items.length === 0) && (
              <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                No items in list. Add meals to your planner and regenerate.
              </div>
            )}
            {!currentList && (
              <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                No grocery list yet. Tap "Generate Grocery List" to create one.
              </div>
            )}
              </div>
            </div>
          </SheetContent>
        </Sheet>

        {weekDates.map((date, index) => {
          const isToday = index === 0;
          const dateStr = format(date, 'yyyy-MM-dd');
          const dayPlan = plans?.find(p => p.plan_date === dateStr);
          // For each non-leftover meal slot on this day, look 0–2 days ahead
          // for leftover slots whose base name matches. Each match doubles
          // the source's cost (batch cooking pays for all servings up front)
          // and the leftover slot itself is zeroed at render time.
          const batchMultiplier = (mt: MealType, name: string): number => {
            if (isLeftover(name)) return 0;
            const base = baseMealName(name).toLowerCase().trim();
            let count = 0;
            for (let off = 0; off <= 2; off++) {
              const ds = format(addDays(date, off), 'yyyy-MM-dd');
              const dp = plans?.find(p => p.plan_date === ds);
              if (!dp) continue;
              for (const otherMt of MEAL_TYPES) {
                if (off === 0 && otherMt === mt) continue;
                const k = otherMt.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
                const v = dp[k];
                if (v) {
                  // Match leftover components inside the target slot —
                  // including mixed slots like "Egg Curry (Leftovers), Chapati".
                  const tagged = splitComponentsTagged(v);
                  if (tagged.some(t => t.leftover && t.base.toLowerCase().trim() === base)) {
                    count++;
                  }
                }
              }
            }
            return 1 + count;
          };
          // Number of meal slots this cook covers: the source slot + every
          // leftover clone in the next two days. Money is per-serving ×
          // people × slots-cooked (calorie portion-scaling applies to
          // kcal/grams only, never to cost — users read "per serving" and
          // expect serving-based math).
          const batchPortionFactorSum = (mt: MealType, name: string): number => {
            if (isLeftover(name)) return 0;
            const base = baseMealName(name).toLowerCase().trim();
            let sum = 1;
            for (let off = 0; off <= 2; off++) {
              const ds = format(addDays(date, off), 'yyyy-MM-dd');
              const dp = plans?.find(p => p.plan_date === ds);
              if (!dp) continue;
              for (const otherMt of MEAL_TYPES) {
                if (off === 0 && otherMt === mt) continue;
                const k = otherMt.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
                const v = dp[k];
                if (!v) continue;
                const tagged = splitComponentsTagged(v);
                if (tagged.some(t => t.leftover && t.base.toLowerCase().trim() === base)) {
                  sum += 1; // one leftover slot = one more serving per person
                }
              }
            }
            return sum;
          };
          // Per-meal portion factor: scale the planned dishes so the family
          // hits its per-person calorie target for that slot PLUS the 10%
          // buffer (cook a little extra, never less). When the dish is
          // calorie-dense we scale down; when it's light we scale up — capped
          // at MAX_PORTION_FACTOR so a very light dish doesn't blow up the
          // portion/cost. This mirrors gramsForMember and is applied to the
          // displayed kcal + cost so the row UI matches what people cook/eat.
          const portionFactorFor = portionFactor;
          // Scaled per-person consumption summed across the day, then ×fam.
          let scaledDayKcalPerPerson = 0;
          for (const mt of MEAL_TYPES) {
            const k = mt.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
            const mn = dayPlan?.[k];
            if (!mn) continue;
            const mk = getMealKcal(mn);
            scaledDayKcalPerPerson += Math.round(mk * portionFactorFor(mt, mk));
            scaledDayKcalPerPerson += addonKcalTotal(getAddonsFromPlan(dayPlan, mt));
          }
          // dayKcal kept for the `dayKcal > 0` visibility guard below — it
          // doesn't need to reflect scaling, just "is there anything here".
          const dayKcal = getDayCalories(dayPlan, dayPlan);
          const plannedFamilyKcal = scaledDayKcalPerPerson * Math.max(1, householdSize);
          const isExpanded = expandedDays.has(dateStr) || isToday;
          // Count filled meals
          const filledMeals = MEAL_TYPES.filter(mt => {
            const k = mt.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
            return !!dayPlan?.[k];
          });
          // Hide empty future days entirely — if the user generated a
          // shorter plan (e.g. 1 day), the rest of the visible week
          // would otherwise render as noisy "0 More" stubs. Today is
          // always kept so the user can still add meals manually.
          if (filledMeals.length === 0 && !isToday) {
            return null;
          }
          // Family-day total cost = Σ per-serving cost × household size across
          // all filled meals. Skips meals with no resolvable cost so the chip
          // never shows a misleading partial total — if even one meal is
          // missing, that meal contributes 0.
          const fam = Math.max(1, householdSize);
          const dayFamilyCost = filledMeals.reduce((sum, mt) => {
            const k = mt.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
            const mn = dayPlan?.[k];
            // Custom add-ons (AI-estimated extras) carry their own per-serving
            // cost and are charged per family member, independent of the dish.
            const addonCost = addonCostTotal(getAddonsFromPlan(dayPlan, mt)) * fam;
            if (!mn) return sum + addonCost;
            const c = getMealCost(mn);
            if (!c) return sum + addonCost;
            // Leftover slots contribute 0; source slots contribute n× where
            // n is 1 + number of leftover clones in the next two days.
            // Sum portion factors across source + every leftover target —
            // each slot is scaled to its own meal-type target. This keeps
            // the day cost honest when leftovers cross meal-type
            // boundaries (e.g. lunch-cooked, dinner-eaten).
            const pfSum = batchPortionFactorSum(mt, mn);
            return sum + c.costPerServing * pfSum * fam + addonCost;
          }, 0);

          return (
            <div key={index} className="flex rounded-2xl bg-card/90 border border-border/40 overflow-hidden shadow-[0_8px_24px_rgba(0,0,0,0.06)]">
              {/* Left green stripe */}
              <div className="w-1 bg-green-500 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                {/* Header row */}
                <div className="flex items-center gap-2 px-2.5 py-1.5">
                  <div className="w-7 h-7 rounded-md bg-muted flex flex-col items-center justify-center flex-shrink-0">
                    <span className="text-[10px] font-bold leading-none">{format(date, 'd')}</span>
                  </div>
                  <span className="font-bold text-sm">{format(date, 'EEEE')}</span>
                  {isToday && (
                    <Badge className="bg-primary text-primary-foreground text-[9px] px-1 py-0 h-3.5">Today</Badge>
                  )}
                  {dayKcal > 0 && (
                    <span className="ml-auto flex items-center gap-1.5">
                      {dayFamilyCost > 0 && (
                        <span className="text-xs font-bold text-green-600 tabular-nums">
                          {renderMark()}{dayFamilyCost.toFixed(2)}
                          <span className="text-[10px] text-muted-foreground font-normal"> /fam</span>
                        </span>
                      )}
                      <span
                        className="text-xs font-bold text-orange-500 tabular-nums"
                        title={`Sum of every meal's per-serving kcal × ${Math.max(1, householdSize)} ${householdSize === 1 ? 'person' : 'people'}`}
                      >
                        {plannedFamilyKcal.toLocaleString()}
                        <span className="text-[10px] text-muted-foreground font-normal"> kcal{householdSize > 1 ? '/fam' : ''}</span>
                      </span>
                    </span>
                  )}
                  <button
                    onClick={() => shareDayPlanOnWhatsApp(date, dayPlan)}
                    title="Share this day on WhatsApp"
                    aria-label="Share this day on WhatsApp"
                    className="w-6 h-6 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-white flex items-center justify-center flex-shrink-0 active:scale-95 transition"
                  >
                    <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5" aria-hidden="true">
                      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/>
                    </svg>
                  </button>
                  <button
                    onClick={() => toggleDayExpanded(dateStr)}
                    className="text-[11px] font-semibold text-green-600 hover:text-green-700"
                  >
                    {isExpanded ? 'Less' : 'More'}
                  </button>
                </div>

                {/* Meal rows */}
                {isExpanded && (
                  <div className="px-2.5 pb-1.5 space-y-1">
                    {MEAL_TYPES.map((mealType, mi) => {
                      const key = mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
                      const mealName = dayPlan?.[key];
                      if (!mealName) {
                        // Empty slot stub — lets the user manually plan this
                        // specific meal without first auto-generating a week.
                        return (
                          <button
                            key={mealType}
                            onClick={() => openPicker(dateStr, mealType)}
                            className="w-full flex items-center gap-1.5 text-left px-1 py-1 rounded hover:bg-emerald-50/60 border border-dashed border-border/60"
                          >
                            <span className="text-[10px] font-semibold text-muted-foreground w-10 flex-shrink-0">
                              Dish {mi + 1}
                            </span>
                            <span className="text-[11px] text-muted-foreground/80 italic flex-1 truncate">
                              + Add {mealType}
                            </span>
                            <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border flex-shrink-0 ${MEAL_CHIP[mealType]}`}>
                              {mealType}
                            </span>
                          </button>
                        );
                      }
                      const leftover = isLeftover(mealName);
                      const mult = batchMultiplier(mealType, mealName);
                      const kcal = getMealKcal(mealName);
                      const cost = getMealCost(mealName);
                      // Auto-portioning: scale the planned dishes so the family
                      // meets its per-person target + 10% buffer (cook a little
                      // extra, never less). Dense dishes scale down, light ones
                      // scale up (capped) — see portionFactorFor.
                      const portionFactor = portionFactorFor(mealType, kcal);
                      const displayKcal = Math.round(kcal * portionFactor);
                      const isScaled = Math.abs(portionFactor - 1) > 0.01;
                      // Per-member portion grams, sized to each person's
                      // calorie need + buffer via the shared gramsForMember
                      // helper (same math the share text uses).
                      const perMemberGrams = (kcal > 0 && familyMembers.length > 0)
                        ? familyMembers.map(mem => ({
                            name: mem.name,
                            grams: gramsForMember(mem.tdee, mealType, kcal),
                          }))
                        : [];
                      return (
                        <div key={mealType} className="rounded hover:bg-muted/40 transition-colors">
                          <div className="w-full flex items-start gap-1.5 px-1 pt-0.5">
                            <button
                              onClick={(e) => { e.stopPropagation(); setEditSlotTarget({ date: dateStr, mealType, current: mealName }); }}
                              className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border flex-shrink-0 hover:opacity-80 ${MEAL_CHIP[mealType]}`}
                              title={`Edit ${mealType} dishes`}
                            >
                              {MEAL_ABBR[mealType]}
                            </button>
                            <button
                              onClick={() => setCostSheet({ mealName, cost, date: dateStr, mealType, personScale: mult })}
                              className="text-[12px] font-semibold text-foreground flex-1 min-w-0 whitespace-normal break-words leading-snug text-left hover:underline"
                            >
                              {mealName}
                            </button>
                            {kcal > 0 && (
                              <span
                                className="text-[10px] text-muted-foreground tabular-nums flex-shrink-0 w-14 text-right pt-0.5"
                                title={isScaled
                                  ? `Scaled to fit ${mealSplitPct[mealType]}% ${mealType.toLowerCase()} target — full recipe = ${kcal} kcal/serving`
                                  : `${displayKcal} kcal per serving${householdSize > 1 ? ` · ${displayKcal * householdSize} kcal for the family` : ''}`}
                              >
                                {displayKcal}<span className="text-muted-foreground/60">/p</span>{isScaled && <span className="text-emerald-600">·</span>}
                              </span>
                            )}
                          </div>
                          {/* Always render the meta row for a filled slot so the
                              "+ Add dish" / "+ Leftovers" actions are reachable
                              even when cost/kcal can't be resolved for the dish.
                              Cost + per-person details remain individually gated. */}
                          <div className="pl-12 pr-1 pb-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0 text-[9.5px] leading-tight">
                              {cost && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); setCostSheet({ mealName, cost, date: dateStr, mealType, personScale: mult }); }}
                                  className={`font-semibold tabular-nums hover:underline ${leftover ? 'text-muted-foreground line-through' : 'text-emerald-700'}`}
                                >
                                  {leftover ? (
                                    <>{renderMark()}0/person <span className="font-normal not-italic">(reused)</span></>
                                  ) : (
                                    <>
                                      {renderMark()}{(cost.costPerServing * mult).toFixed(2)}/person
                                      {mult > 1 && <span className="text-amber-600 font-bold"> ×{mult}</span>}
                                      {householdSize > 1 && (
                                        <span className="text-muted-foreground font-normal"> · {renderMark()}{(cost.costPerServing * mult * householdSize).toFixed(2)} fam</span>
                                      )}
                                    </>
                                  )}
                                </button>
                              )}
                              <button
                                onClick={(e) => { e.stopPropagation(); setSideAddTarget({ date: dateStr, mealType, current: mealName }); }}
                                className="ml-auto inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full border border-emerald-300 bg-emerald-50 text-[9.5px] text-emerald-700 hover:bg-emerald-100 font-semibold"
                                title={hasLeftoverComponent(mealName) ? 'Add rice / chapati / etc. to this slot' : 'Add another dish to this slot'}
                              >
                                + Add dish
                              </button>
                              {!leftover && (() => {
                                // If the dish is a combined name (e.g. "Dosa and
                                // Chutney"), split into components and offer a
                                // per-component carry-forward chip. Otherwise
                                // fall back to a single whole-dish chip.
                                const comps = splitComponents(mealName);
                                if (comps.length <= 1) {
                                  return (
                                    <button
                                      onClick={(e) => { e.stopPropagation(); setLeftoverSource({ date: dateStr, mealType, mealName }); }}
                                      className="ml-auto inline-flex items-center gap-0.5 text-[9.5px] text-muted-foreground hover:text-emerald-700 font-medium"
                                      title="Save as leftovers for another slot"
                                    >
                                      <Copy size={10} /> Leftovers
                                    </button>
                                  );
                                }
                                return (
                                  <div className="ml-auto flex flex-wrap items-center gap-1 justify-end">
                                    {comps.map(c => (
                                      <button
                                        key={c}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setLeftoverSource({ date: dateStr, mealType, mealName: c });
                                        }}
                                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full border border-emerald-200 bg-emerald-50/60 text-[9px] text-emerald-700 hover:bg-emerald-100 font-medium"
                                        title={`Save ${c} as leftovers`}
                                      >
                                        {c} <Copy size={9} />
                                      </button>
                                    ))}
                                  </div>
                                );
                              })()}
                              {perMemberGrams.length > 0 && (
                                <span className="text-muted-foreground whitespace-normal break-words">
                                  {perMemberGrams.map((m, i) => (
                                    <span key={m.name + i}>
                                      {i > 0 && <span className="opacity-50">, </span>}
                                      <span className="lowercase">{m.name}</span>{' '}
                                      <span className="tabular-nums text-foreground/80 font-medium">{m.grams}g</span>
                                    </span>
                                  ))}
                                </span>
                              )}
                            </div>
                          {(() => {
                            const lines = memberBreakdownFor(dateStr, key);
                            if (lines.length === 0) return null;
                            const base = (mealName || '').toLowerCase();
                            const informative = lines.filter(
                              l => l.goal !== 'General' || l.meal.toLowerCase() !== base,
                            );
                            if (informative.length === 0) return null;
                            return (
                              <div className="pl-12 pr-1 pb-1 space-y-0.5">
                                {informative.map((l, li) => (
                                  <div key={l.label + li} className="flex items-center gap-1.5 text-[10px]">
                                    <span className={`px-1 py-0 rounded text-[8.5px] font-bold uppercase tracking-wide flex-shrink-0 ${MEAL_GOAL_BADGE(l.goal)}`}>{l.goal}</span>
                                    <span className="font-medium text-muted-foreground flex-shrink-0">{l.label}</span>
                                    <span className="text-foreground/80 flex-1 min-w-0 truncate">{l.meal}</span>
                                    {l.kcal > 0 && <span className="tabular-nums text-muted-foreground flex-shrink-0">{l.kcal}<span className="text-muted-foreground/60">/p</span></span>}
                                  </div>
                                ))}
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        <Button
          className="w-full bg-secondary hover:bg-accent text-white rounded-xl h-10 shadow gap-2 font-semibold text-sm mt-1 active:scale-[0.97] transition-transform"
          onClick={() => generateProvisionList.mutate(
            { data: { week_start: weekStart } },
            {
              onSuccess: () => {
                void refetchProvision();
                setGroceryOpen(true);
                toast({ title: 'Grocery list ready!' });
              },
              onError: () => toast({ title: 'Failed to generate list', variant: 'destructive' }),
            }
          )}
          disabled={generateProvisionList.isPending}
        >
          <ShoppingBag size={15} />
          {generateProvisionList.isPending ? 'Generating...' : 'Generate Grocery List'}
        </Button>
      </div>

      {/* ─── Auto-Generate Sheet ──────────────────────────────── */}
      <Sheet open={generateOpen} onOpenChange={setGenerateOpen}>
        <SheetContent side="bottom" className="glass rounded-t-[28px] h-[86vh] max-h-[86vh] p-0 overflow-hidden">
          <div className="flex h-full flex-col overflow-hidden">
            <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20 flex-shrink-0" />
            <SheetHeader className="mb-1 px-4 pt-3">
              <SheetTitle className="text-lg font-bold">
                ✨ Auto-Generate {planDays === 1 ? '1 Day' : `${planDays} Days`}
              </SheetTitle>
              <p className="text-xs text-muted-foreground">
                Builds a calorie-smart {planDays}-day plan for your family. Existing meals will be replaced.
              </p>
            </SheetHeader>

            <ScrollArea className="flex-1">
              <div className="space-y-2 px-4 pb-3 pr-3">
                {/* Mode toggle: whole-family vs per-person preferences */}
                {genMemberList.length > 0 && (
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
                    {([
                      ['family', 'Whole family'],
                      ['individual', 'Per person'],
                    ] as const).map(([mode, label]) => (
                      <button
                        key={mode}
                        onClick={() => setGenMode(mode)}
                        className={`rounded-lg py-1.5 text-[13px] font-semibold transition-colors ${genMode === mode ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {genMode === 'family' && (<>
                {/* Culture selector */}
                <div>
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1 block">
                    Food Culture
                  </Label>
                  <div className="flex gap-2 flex-wrap">
                    {GEN_CULTURES.map(c => (
                      <Badge
                        key={c}
                        variant={genCulture === c ? 'default' : 'secondary'}
                        className={`cursor-pointer flex-shrink-0 ${genCulture === c ? 'chip-glass chip-glass-active' : 'glass chip-glass text-muted-foreground'}`}
                        onClick={() => setGenCulture(c)}
                      >
                        {c}
                      </Badge>
                    ))}
                  </div>
                </div>

                {/* Meal goal / category selector */}
                <div>
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1 block">
                    Meal Goal
                  </Label>
                  <div className="flex gap-2 flex-wrap">
                    {GEN_CATEGORIES.map(c => (
                      <Badge
                        key={c}
                        variant={genCategory === c ? 'default' : 'outline'}
                        className={`cursor-pointer flex-shrink-0 ${genCategory === c ? 'chip-glass chip-glass-active' : 'glass chip-glass text-muted-foreground'}`}
                        onClick={() => setGenCategory(c)}
                      >
                        {c}
                      </Badge>
                    ))}
                  </div>
                </div>

                {/* Diet selector */}
                <div>
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1 block">
                    Diet Preference
                  </Label>
                  <div className="flex gap-2 flex-wrap">
                    {DIETS.map(d => (
                      <Badge
                        key={d}
                        variant={genDiet === d ? 'default' : 'outline'}
                        className={`cursor-pointer flex-shrink-0 ${genDiet === d ? 'chip-glass chip-glass-active' : 'glass chip-glass text-muted-foreground'}`}
                        onClick={() => setGenDiet(d)}
                      >
                        {d}
                      </Badge>
                    ))}
                  </div>
                </div>
                </>)}

                {/* Per-person preferences — one card per household member */}
                {genMode === 'individual' && (
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground">
                      Set each person's diet, cuisine and goal. Infants &amp; toddlers always get age-safe meals.
                    </p>
                    {genMemberList.map(m => {
                      const pref = getMemberPref(m);
                      return (
                        <div key={m.id} className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
                          <p className="text-sm font-bold truncate">
                            {m.name}
                            {typeof m.age === 'number' && (
                              <span className="text-muted-foreground font-normal"> · {m.age}y</span>
                            )}
                          </p>
                          <div>
                            <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1 block">Diet</Label>
                            <div className="flex gap-1.5 flex-wrap">
                              {DIETS.map(d => (
                                <Badge
                                  key={d}
                                  variant={pref.diet === d ? 'default' : 'outline'}
                                  className={`cursor-pointer flex-shrink-0 !px-3 !py-1 !text-[12px] ${pref.diet === d ? 'chip-glass chip-glass-active' : 'glass chip-glass text-muted-foreground'}`}
                                  onClick={() => setMemberPref(m, { diet: d })}
                                >
                                  {d}
                                </Badge>
                              ))}
                            </div>
                          </div>
                          <div>
                            <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1 block">Cuisine</Label>
                            <div className="flex gap-1.5 flex-wrap">
                              {GEN_CULTURES.map(c => (
                                <Badge
                                  key={c}
                                  variant={pref.culture === c ? 'default' : 'secondary'}
                                  className={`cursor-pointer flex-shrink-0 !px-3 !py-1 !text-[12px] ${pref.culture === c ? 'chip-glass chip-glass-active' : 'glass chip-glass text-muted-foreground'}`}
                                  onClick={() => setMemberPref(m, { culture: c })}
                                >
                                  {c}
                                </Badge>
                              ))}
                            </div>
                          </div>
                          <div>
                            <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1 block">Health Goal</Label>
                            <div className="flex gap-1.5 flex-wrap">
                              {GEN_CATEGORIES.map(c => (
                                <Badge
                                  key={c}
                                  variant={pref.goal === c ? 'default' : 'outline'}
                                  className={`cursor-pointer flex-shrink-0 !px-3 !py-1 !text-[12px] ${pref.goal === c ? 'chip-glass chip-glass-active' : 'glass chip-glass text-muted-foreground'}`}
                                  onClick={() => setMemberPref(m, { goal: c })}
                                >
                                  {c}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Prefer saved toggle */}
                <button
                  onClick={() => setPreferSaved(p => !p)}
                  className={`w-full flex items-center justify-between rounded-xl px-3 py-2 gap-3 transition-colors border ${preferSaved ? 'bg-emerald-100 border-emerald-300' : 'bg-muted/30 border-border'}`}
                >
                  <div className="text-left min-w-0">
                    <p className="text-sm font-semibold truncate">Prioritise my saved recipes</p>
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">Use your bookmarked recipes first</p>
                  </div>
                  <div className={`w-10 h-5 rounded-full relative transition-colors flex-shrink-0 ${preferSaved ? 'bg-secondary' : 'bg-muted-foreground/30'}`}>
                    <div className={`absolute top-0.5 w-4 h-4 bg-card rounded-full shadow transition-all ${preferSaved ? 'left-5' : 'left-0.5'}`} />
                  </div>
                </button>

                {/* Family target info */}
                {familyTdee > 0 && (
                  <div className="flex items-center gap-2 bg-emerald-100 border border-emerald-300 rounded-xl px-3 py-2">
                    <Users size={16} className="text-emerald-700 flex-shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-emerald-900 leading-tight truncate">
                        Family target: {familyTdee.toLocaleString()} kcal/day
                      </p>
                      <p className="text-xs text-emerald-700 leading-tight truncate">
                        {householdSize} member{householdSize !== 1 ? 's' : ''} · meals sized for your household
                      </p>
                    </div>
                  </div>
                )}

                {!familyTdee && (
                  <div className="flex items-start gap-2 bg-blue-50 border border-blue-100 rounded-xl px-3 py-2">
                    <Users size={16} className="text-blue-500 flex-shrink-0 mt-0.5" />
                    <p className="text-xs text-blue-700">
                      Add your household members in Settings → Family for personalised calorie targets.
                    </p>
                  </div>
                )}
              </div>
            </ScrollArea>
            <div className="px-4 pb-4 pt-2 bg-background">
              <Button
                className="w-full bg-secondary text-white rounded-[14px] h-11 gap-2 font-semibold shadow-md active:scale-[0.97] transition-transform"
                onClick={() => void generateWeekPlan()}
                disabled={generating}
              >
                <Wand2 size={18} />
                {generating ? 'Building your plan…' : `✨ Generate ${planDays}-Day Plan`}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* ─── Inventory-First Preview Sheet ────────────────────── */}
      <Sheet open={invPlanOpen} onOpenChange={(o) => { if (!o) { setInvPlanOpen(false); setInvPlanResult(null); setInvPlanError(null); } }}>
        <SheetContent side="bottom" className="glass rounded-t-[28px] h-[88vh] max-h-[88vh] p-0 overflow-hidden">
          <div className="flex h-full flex-col">
            <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20 flex-shrink-0" />
            <SheetHeader className="px-4 pt-4 pb-2 border-b">
              <SheetTitle className="text-lg font-bold flex items-center gap-2">
                <Refrigerator size={18} className="text-amber-600" />
                Plan from your Kitchen
              </SheetTitle>
              <p className="text-xs text-muted-foreground">
                Builds a {planDays}-day plan from your favorite recipes, prioritising what's already on hand so nothing goes to waste.
              </p>
            </SheetHeader>
            <ScrollArea className="flex-1">
              <div className="p-4 space-y-3">
                {invPlanLoading && (
                  <div className="flex flex-col items-center justify-center py-12 gap-3">
                    <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                    <p className="text-sm text-muted-foreground">Scanning inventory and ranking your recipes…</p>
                  </div>
                )}
                {invPlanError && !invPlanLoading && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                    {invPlanError}
                  </div>
                )}
                {invPlanResult && !invPlanLoading && (
                  <>
                    <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900">
                      Matched <b>{invPlanResult.matchedCount}</b> of your <b>{invPlanResult.poolSize}</b> favorite recipes.
                      {invPlanResult.bulkItems.length > 0 && (
                        <span> Prioritising: {invPlanResult.bulkItems.map(b => `${b.name} (${b.qty}${b.qty_unit})`).join(', ')}.</span>
                      )}
                    </div>
                    <div className="space-y-2">
                      {invPlanResult.plan.map((day) => {
                        const dayPicks = invPlanResult.picks.filter(p => p.date === day.plan_date);
                        const dt = new Date(day.plan_date + 'T00:00:00');
                        const dayLabel = format(dt, 'EEE d MMM');
                        return (
                          <div key={day.plan_date} className="rounded-lg border border-border bg-card">
                            <div className="px-3 py-1.5 border-b bg-muted/30 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                              {dayLabel}
                            </div>
                            <div className="divide-y">
                              {(['breakfast', 'lunch', 'snack', 'dinner'] as const).map((slot) => {
                                const name = day[slot];
                                if (!name) return null;
                                const pick = dayPicks.find(p => p.slot === slot);
                                const abbr = slot === 'breakfast' ? 'BF' : slot === 'lunch' ? 'LU' : slot === 'snack' ? 'SN' : 'DN';
                                return (
                                  <div key={slot} className="px-3 py-2 flex items-start gap-2">
                                    <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border flex-shrink-0 ${pick?.bulk ? 'bg-amber-100 text-amber-800 border-amber-300' : 'bg-muted text-muted-foreground border-border'}`}>
                                      {abbr}
                                    </span>
                                    <div className="flex-1 min-w-0">
                                      <p className="text-sm font-medium leading-snug">{name}</p>
                                      {pick && pick.matched.length > 0 && (
                                        <p className="text-[10px] text-muted-foreground mt-0.5">
                                          Uses: {pick.matched.join(', ')}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </ScrollArea>
            {invPlanResult && !invPlanLoading && (
              <div className="px-4 py-3 bg-background border-t flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => { setInvPlanOpen(false); setInvPlanResult(null); }}
                  disabled={invPlanApplying}
                >
                  Cancel
                </Button>
                <Button
                  className="flex-1 bg-amber-600 hover:bg-amber-700 text-white"
                  onClick={() => void applyInvPlan()}
                  disabled={invPlanApplying}
                >
                  {invPlanApplying ? 'Applying…' : 'Apply this plan'}
                </Button>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* ─── Edit-Slot Sheet (per-dish remove + shortcuts) ────── */}
      <Sheet open={!!editSlotTarget} onOpenChange={(o) => !o && setEditSlotTarget(null)}>
        <SheetContent side="bottom" className="glass rounded-t-[28px] p-0">
          <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20" />
          <div className="px-4 pt-4 pb-5">
            <SheetHeader className="mb-3">
              <SheetTitle className="text-lg font-bold">
                {editSlotTarget && `Edit ${editSlotTarget.mealType}`}
              </SheetTitle>
              <p className="text-xs text-muted-foreground">Remove individual dishes or replace the whole menu.</p>
            </SheetHeader>
            {editSlotTarget && (
              <>
                <div className="space-y-1.5 mb-3">
                  {splitComponentsTagged(editSlotTarget.current).map((t, i) => (
                    <div
                      key={`${t.base}-${i}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-card"
                    >
                      <span className="text-sm font-medium truncate">
                        {t.base}
                        {t.leftover && <span className="ml-1.5 text-[10px] text-muted-foreground font-normal">(leftovers)</span>}
                      </span>
                      <button
                        onClick={() => removeComponentFromSlot(editSlotTarget.date, editSlotTarget.mealType, editSlotTarget.current, t.base)}
                        className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 flex-shrink-0"
                        title="Remove this dish"
                        aria-label={`Remove ${t.base}`}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      const t = editSlotTarget;
                      setEditSlotTarget(null);
                      setSideAddTarget({ date: t.date, mealType: t.mealType, current: t.current });
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-700 text-sm font-semibold hover:bg-emerald-100"
                  >
                    + Add dish
                  </button>
                  <button
                    onClick={() => {
                      const t = editSlotTarget;
                      setEditSlotTarget(null);
                      openPicker(t.date, t.mealType);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-lg border border-border bg-card text-sm font-semibold hover:bg-muted"
                  >
                    Change menu
                  </button>
                </div>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* ─── Add-Side Picker Sheet ───────────────────────────── */}
      <Sheet open={!!sideAddTarget} onOpenChange={(o) => { if (!o) { setSideAddTarget(null); resetCustomItem(); } }}>
        <SheetContent side="bottom" className="glass rounded-t-[28px] h-[75vh] max-h-[75vh] p-0 overflow-hidden">
          <div className="flex h-full flex-col">
            <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20 flex-shrink-0" />
            <SheetHeader className="px-4 pt-4 pb-2">
              <SheetTitle className="text-lg font-bold">Add a side</SheetTitle>
              {sideAddTarget && (
                <p className="text-xs text-muted-foreground">
                  Pick something to go with <span className="font-semibold text-foreground">{sideAddTarget.current}</span>.
                </p>
              )}
            </SheetHeader>

            {/* 3-tier category tabs */}
            <div className="px-4 pt-1">
              <div className="grid grid-cols-3 gap-1 bg-muted/40 p-1 rounded-2xl">
                {([
                  { id: 'mains',   label: 'Mains',   sub: 'Rice · Roti · Idli' },
                  { id: 'gravies', label: 'Gravies', sub: 'Sambar · Curry · Dal' },
                  { id: 'sides',   label: 'Sides',   sub: 'Fry · Poriyal · Curd' },
                ] as { id: SideCategory; label: string; sub: string }[]).map(t => {
                  const active = sideTab === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setSideTab(t.id)}
                      className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition-all ${
                        active ? 'bg-card text-secondary shadow-sm' : 'text-muted-foreground'
                      }`}
                    >
                      <span className="text-xs font-bold">{t.label}</span>
                      <span className="text-[9px] opacity-80">{t.sub}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 pt-3 pb-5 space-y-4">
              {(() => {
                // Bucket community recipes by category
                const communityByCat: Record<SideCategory, string[]> = { mains: [], gravies: [], sides: [] };
                const seenCommunity = new Set<string>();
                for (const r of communityRecipes ?? []) {
                  const n = r?.title?.trim();
                  if (!n) continue;
                  const k = n.toLowerCase();
                  if (seenCommunity.has(k)) continue;
                  seenCommunity.add(k);
                  communityByCat[classifySide(n)].push(n);
                }
                // Catalog defaults for the active tab, hiding any that are
                // already present in the user's community list (case-insensitive).
                const communityLower = new Set([
                  ...communityByCat.mains, ...communityByCat.gravies, ...communityByCat.sides,
                ].map(n => n.toLowerCase()));
                const catalogItems = SIDE_CATALOG[sideTab]
                  .filter(it => !communityLower.has(it.name.toLowerCase()))
                  .map(it => it.name);
                const communityItems = communityByCat[sideTab];

                if (catalogItems.length === 0 && communityItems.length === 0) {
                  return (
                    <p className="text-xs text-muted-foreground text-center py-6">
                      Nothing in this category yet. Add a community recipe to populate it.
                    </p>
                  );
                }
                return (
                  <>
                    {communityItems.length > 0 && (
                      <div>
                        <div className="text-[10px] font-bold uppercase text-muted-foreground tracking-wide mb-1.5">
                          From your Community
                        </div>
                        <div className="space-y-1">
                          {communityItems.map(name => (
                            <button
                              key={name}
                              onClick={() => addSideToSlot(name)}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-card hover:bg-emerald-50 hover:border-emerald-200 text-left"
                            >
                              <span className="text-sm font-medium truncate">{name}</span>
                              <span className="text-[10px] text-muted-foreground flex-shrink-0">Community</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {catalogItems.length > 0 && (
                      <div>
                        <div className="text-[10px] font-bold uppercase text-muted-foreground tracking-wide mb-1.5">
                          Quick add
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {catalogItems.map(name => (
                            <button
                              key={name}
                              onClick={() => addSideToSlot(name)}
                              className="glass chip-glass !px-3 !py-1 !text-[12px] text-foreground"
                            >
                              {name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              {/* ─── Create your own (AI estimates kcal + cost) ─── */}
              <div className="border-t border-dashed border-border pt-3">
                <div className="text-[10px] font-bold uppercase text-muted-foreground tracking-wide mb-1.5 flex items-center gap-1">
                  <Sparkles className="h-3 w-3 text-secondary" /> Create your own
                </div>
                <p className="text-[11px] text-muted-foreground mb-2">
                  Type anything your family eats — “tea with sugar”, “2 boiled eggs”, “handful of almonds”. AI works out the calories &amp; cost.
                </p>
                <div className="flex gap-2">
                  <Input
                    value={customItemText}
                    onChange={e => { setCustomItemText(e.target.value); setCustomItemError(null); }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void estimateCustomItem(); } }}
                    placeholder="e.g. tea with sugar"
                    className="rounded-[10px] h-10"
                  />
                  <Button
                    type="button"
                    onClick={() => void estimateCustomItem()}
                    disabled={!customItemText.trim() || customItemLoading}
                    className="bg-secondary text-white rounded-[10px] px-3 h-10 flex-shrink-0"
                  >
                    {customItemLoading
                      ? <Loader2 className="h-4 w-4 animate-spin" />
                      : <><Sparkles className="h-4 w-4 mr-1" /> Estimate</>}
                  </Button>
                </div>

                {customItemError && (
                  <p className="text-[11px] text-destructive mt-2">{customItemError}</p>
                )}

                {customItemResult && (
                  <div className="mt-3 flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-secondary/30 bg-secondary/5">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">
                        {customItemResult.emoji} {customItemResult.name}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {customItemResult.kcal} kcal · {currencySymbol}{customItemResult.cost.toFixed(2)}/serving
                        {customItemResult.note ? ` · ${customItemResult.note}` : ''}
                      </div>
                    </div>
                    <Button
                      type="button"
                      onClick={addCustomItemToSlot}
                      className="bg-secondary text-white rounded-[10px] px-3 h-9 flex-shrink-0"
                    >
                      Add
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* ─── Leftovers Picker Sheet ──────────────────────────── */}
      <Sheet open={!!leftoverSource} onOpenChange={(o) => !o && setLeftoverSource(null)}>
        <SheetContent side="bottom" className="glass rounded-t-[28px] p-0">
          <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20" />
          <div className="px-4 pt-4 pb-5">
            <SheetHeader className="mb-3">
              <SheetTitle className="text-lg font-bold">Copy leftovers to…</SheetTitle>
              {leftoverSource && (
                <p className="text-xs text-muted-foreground">
                  Cooks a double batch of <span className="font-semibold text-foreground">{baseMealName(leftoverSource.mealName)}</span> at {leftoverSource.mealType.toLowerCase()} and reuses one serving at the slot you pick.
                </p>
              )}
            </SheetHeader>
            <div className="space-y-1.5">
              {leftoverSource && (() => {
                const opts: Array<{ date: string; mealType: MealType; label: string }> = [];
                // Same-day later slots
                const srcIdx = MEAL_TYPES.indexOf(leftoverSource.mealType);
                for (let i = srcIdx + 1; i < MEAL_TYPES.length; i++) {
                  opts.push({ date: leftoverSource.date, mealType: MEAL_TYPES[i], label: `Today's ${MEAL_TYPES[i]}` });
                }
                // Tomorrow's slots
                const tomorrow = format(addDays(new Date(leftoverSource.date), 1), 'yyyy-MM-dd');
                for (const mt of MEAL_TYPES) {
                  opts.push({ date: tomorrow, mealType: mt, label: `Tomorrow's ${mt}` });
                }
                return opts.map(o => {
                  const dp = plans?.find(p => p.plan_date === o.date);
                  const occupant = dp?.[o.mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner'];
                  return (
                    <button
                      key={`${o.date}-${o.mealType}`}
                      onClick={() => markAsLeftover(o.date, o.mealType)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-border bg-card hover:bg-emerald-50 hover:border-emerald-200 text-left"
                    >
                      <span className="text-sm font-semibold">{o.label}</span>
                      <span className="text-[11px] text-muted-foreground truncate max-w-[55%]">
                        {occupant ? `replaces: ${occupant}` : 'empty'}
                      </span>
                    </button>
                  );
                });
              })()}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* ─── Meal Picker Sheet ───────────────────────────────── */}
      <Sheet open={pickerOpen} onOpenChange={setPickerOpen}>
        <SheetContent side="bottom" className="glass rounded-t-[28px] h-[78vh] max-h-[78vh] p-0 overflow-hidden">
          <div className="flex h-full flex-col">
            <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20 flex-shrink-0" />
            <SheetHeader className="mb-3 px-4 pt-4">
            <SheetTitle className="text-xl font-bold">
              {pickerTarget && `Select ${pickerTarget.mealType}`}
            </SheetTitle>
            {pickerTarget && (
              <p className="text-sm text-muted-foreground">
                {format(new Date(pickerTarget.date + 'T00:00:00'), 'EEEE, d MMMM')} · {culture} · {diet}
              </p>
            )}
          </SheetHeader>

            <ScrollArea className="flex-1">
              <div className="space-y-2 px-4 pb-4 pr-3">
              {pickerTarget && (
                <div className="rounded-xl border border-secondary/30 bg-secondary/5 p-3 mb-2">
                  <p className="text-[11px] text-muted-foreground mb-1.5">Browse and pick from:</p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPendingPlannerPick({ date: pickerTarget.date, mealType: pickerTarget.mealType });
                        setPickerOpen(false);
                        setLocation('/app/community');
                      }}
                      className="flex-1 text-xs px-3 py-2 rounded-lg bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-100 font-semibold"
                    >
                      👥 Community
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingPlannerPick({ date: pickerTarget.date, mealType: pickerTarget.mealType });
                        setPickerOpen(false);
                        setLocation('/app/recipes');
                      }}
                      className="flex-1 text-xs px-3 py-2 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 font-semibold"
                    >
                      📚 Recipes
                    </button>
                  </div>
                </div>
              )}
              {mealOptions.length === 0 ? (
                <div className="text-center py-6 text-muted-foreground space-y-2">
                  <p className="text-sm">No saved recipes for this slot yet.</p>
                  <p className="text-xs">Use the buttons above to find one in Community or Recipes — you'll be able to pick it straight into this slot.</p>
                </div>
              ) : (
                mealOptions.map(meal => {
                  const rec = recipeByName.get(meal.name.toLowerCase().trim());
                  const recipeHref = rec
                    ? (rec.source === 'community'
                        ? `/app/community?recipe=${encodeURIComponent(rec.title)}`
                        : `/app/recipes?recipe=${encodeURIComponent(rec.title)}`)
                    : null;
                  const sourceBadge =
                    meal.source === 'community'
                      ? { label: '👥 My recipe', cls: 'bg-violet-50 text-violet-700 border-violet-200' }
                      : meal.source === 'library'
                        ? { label: '📚 Library', cls: 'bg-blue-50 text-blue-700 border-blue-200' }
                        : meal.source === 'meal-db'
                          ? { label: '🍽️ Suggested', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
                          : null;
                  return (
                    <div
                      key={meal.name}
                      className="w-full px-3 py-2 rounded-xl border border-border hover:bg-primary/5 hover:border-primary/60 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => selectMeal(meal.name)}
                        className="w-full text-left"
                      >
                        <div className="flex justify-between items-center gap-2">
                          <span className="font-medium text-sm flex-1 min-w-0 truncate">{meal.name}</span>
                          {meal.kcal > 0 && (
                            <span className="text-xs text-muted-foreground font-semibold flex-shrink-0">{meal.kcal} kcal</span>
                          )}
                        </div>
                        <div className="flex gap-1 mt-1 flex-wrap items-center">
                          {sourceBadge && (
                            <span className={`text-[10px] border px-1.5 py-0 rounded-full ${sourceBadge.cls}`}>{sourceBadge.label}</span>
                          )}
                          {meal.allergens.map(a => (
                            <span key={a} className="text-[10px] bg-orange-50 text-orange-600 border border-orange-200 px-1.5 py-0 rounded-full">{a}</span>
                          ))}
                        </div>
                      </button>
                      <div className="flex items-center gap-3 mt-1.5 pt-1.5 border-t border-dashed border-border/60">
                        <button
                          type="button"
                          onClick={() => selectMeal(meal.name)}
                          className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900"
                        >
                          ✓ Use this
                        </button>
                        {recipeHref ? (
                          <button
                            type="button"
                            onClick={() => { setPickerOpen(false); setLocation(recipeHref); }}
                            className="text-[11px] text-blue-700 hover:text-blue-900 hover:underline"
                          >
                            📖 View recipe
                          </button>
                        ) : (
                          <span className="text-[11px] text-muted-foreground italic">No recipe saved</span>
                        )}
                        <button
                          type="button"
                          onClick={() => { setPickerOpen(false); setLocation(`/app/community?q=${encodeURIComponent(meal.name)}`); }}
                          className="text-[11px] text-violet-700 hover:text-violet-900 hover:underline ml-auto"
                        >
                          👥 Community
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
              </div>
            </ScrollArea>
          </div>
        </SheetContent>
      </Sheet>

      {/* ─── Extras / Add-ons Sheet ──────────────────────────── */}
      <Sheet open={!!addonTarget} onOpenChange={open => { if (!open) setAddonTarget(null); }}>
        <SheetContent side="bottom" className="glass rounded-t-[28px] h-[84vh] max-h-[84vh] p-0 overflow-hidden">
          <div className="flex h-full flex-col">
            <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20 flex-shrink-0" />
            <SheetHeader className="mb-3 px-4 pt-4">
            <SheetTitle className="text-xl font-bold">
              {addonTarget && `${addonTarget.mealType} Extras`}
            </SheetTitle>
            <p className="text-sm text-muted-foreground">Track additional food items and their calories.</p>
          </SheetHeader>

            <ScrollArea className="flex-1">
              <div className="space-y-3 px-4 pb-4 pr-3">
              {Object.keys(currentAddons).length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Added</p>
                  <div className="space-y-1.5">
                    {Object.entries(currentAddons).map(([name, v]) => (
                      <div key={name} className="flex items-center justify-between px-3 py-2 bg-orange-50 rounded-xl border border-orange-100">
                        <span className="text-sm font-medium">{v.emoji ? `${v.emoji} ` : ''}{name}</span>
                        <div className="flex items-center gap-3">
                          <span className="text-xs font-bold text-orange-600">
                            {v.kcal} kcal{v.cost > 0 ? ` · ${currencySymbol}${v.cost.toFixed(2)}` : ''}
                          </span>
                          <button onClick={() => removeAddon(name)} className="text-muted-foreground hover:text-destructive text-xs">✕</button>
                        </div>
                      </div>
                    ))}
                    <div className="text-xs text-right text-muted-foreground pt-1 font-semibold">
                      Total add-ons: {addonKcalTotal(currentAddons)} kcal{addonCostTotal(currentAddons) > 0 ? ` · ${currencySymbol}${addonCostTotal(currentAddons).toFixed(2)}` : ''}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Quick Add</p>
                <div className="grid grid-cols-2 gap-2">
                  {QUICK_ADDONS.filter(a => !currentAddons[a.name]).map(a => (
                    <button
                      key={a.name}
                      onClick={() => addQuickAddon(a.name, a.kcal)}
                      className="flex justify-between items-center px-3 py-2.5 rounded-xl border border-border bg-card hover:bg-primary/5 hover:border-primary transition-colors text-left"
                    >
                      <span className="text-sm font-medium">{a.name}</span>
                      <span className="text-xs text-muted-foreground ml-1 flex-shrink-0">{a.kcal} kcal</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Custom</p>
                <div className="flex gap-2">
                  <div className="flex-1">
                    <Label htmlFor="addon-name" className="sr-only">Item name</Label>
                    <Input id="addon-name" placeholder="Item name" value={customAddonName} onChange={e => setCustomAddonName(e.target.value)} className="rounded-[10px]" />
                  </div>
                  <div className="w-24">
                    <Label htmlFor="addon-kcal" className="sr-only">kcal</Label>
                    <Input id="addon-kcal" type="number" placeholder="kcal" value={customAddonKcal} onChange={e => setCustomAddonKcal(e.target.value)} className="rounded-[10px]" />
                  </div>
                  <Button
                    className="bg-secondary text-white rounded-[10px] px-3 h-10"
                    disabled={!customAddonName.trim() || !customAddonKcal}
                    onClick={addCustomAddon}
                  >
                    Add
                  </Button>
                </div>
              </div>
            </div>
            </ScrollArea>
          </div>
        </SheetContent>
      </Sheet>

      {/* ─── Edit Grocery List Sheet ─────────────────────────── */}
      <Sheet open={editListOpen} onOpenChange={setEditListOpen}>
        <SheetContent side="bottom" className="glass rounded-t-[28px] max-h-[90vh]">
          <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20" />
          <SheetHeader className="mb-4">
            <SheetTitle className="text-xl font-bold">Edit Grocery List</SheetTitle>
            <p className="text-sm text-muted-foreground">Change quantities, remove items, or add anything extra.</p>
          </SheetHeader>

          <ScrollArea className="h-[calc(90vh-220px)]">
            <div className="space-y-4 pr-2 pb-6">

              {/* Existing items */}
              {draftItems.length > 0 && (
                <div className="space-y-2">
                  {draftItems.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-2 bg-muted/30 rounded-xl px-3 py-2.5">
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium truncate">{item.name}</div>
                        {item.qty_have > 0 && (
                          <div className="text-[10px] text-muted-foreground">Have {item.qty_have} {item.unit}</div>
                        )}
                        <div className="text-[10px] text-muted-foreground">{item.category}</div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <Input
                          type="number"
                          min="0"
                          step="0.1"
                          value={item.qty_to_buy === 0 ? '' : item.qty_to_buy}
                          onChange={e => updateDraftQty(idx, e.target.value)}
                          className="w-20 h-8 text-sm text-center rounded-lg px-2"
                          placeholder="0"
                        />
                        <span className="text-xs text-muted-foreground w-7 flex-shrink-0">{item.unit}</span>
                        <button
                          onClick={() => removeDraftItem(idx)}
                          className="text-muted-foreground hover:text-red-500 transition-colors p-1"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Add new item */}
              <div className="border border-dashed border-border rounded-xl p-3 space-y-2.5">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Add Custom Item</p>
                <div className="flex gap-2">
                  <Input
                    placeholder="Item name"
                    value={addName}
                    onChange={e => setAddName(e.target.value)}
                    className="flex-1 h-9 rounded-lg text-sm"
                    onKeyDown={e => e.key === 'Enter' && addDraftItem()}
                  />
                </div>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    min="0"
                    step="0.1"
                    placeholder="Qty"
                    value={addQty}
                    onChange={e => setAddQty(e.target.value)}
                    className="w-24 h-9 rounded-lg text-sm"
                    onKeyDown={e => e.key === 'Enter' && addDraftItem()}
                  />
                  <Input
                    placeholder="Unit (kg, L, pcs…)"
                    value={addUnit}
                    onChange={e => setAddUnit(e.target.value)}
                    className="w-32 h-9 rounded-lg text-sm"
                    onKeyDown={e => e.key === 'Enter' && addDraftItem()}
                  />
                  <Input
                    placeholder="Category"
                    value={addCategory}
                    onChange={e => setAddCategory(e.target.value)}
                    className="flex-1 h-9 rounded-lg text-sm"
                    onKeyDown={e => e.key === 'Enter' && addDraftItem()}
                  />
                </div>
                <Button
                  variant="outline"
                  className="w-full rounded-xl h-9 text-sm gap-1.5"
                  disabled={!addName.trim() || !addQty || parseFloat(addQty) <= 0}
                  onClick={addDraftItem}
                >
                  <Plus size={14} />
                  Add to List
                </Button>
              </div>
            </div>
          </ScrollArea>

          {/* Save / Cancel */}
          <div className="flex gap-3 pt-3 border-t border-border">
            <Button
              variant="outline"
              className="flex-1 rounded-[14px] h-11"
              onClick={() => setEditListOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="flex-1 rounded-[14px] h-11 bg-secondary text-white font-semibold gap-2"
              onClick={saveEditedList}
              disabled={updateProvisionList.isPending}
            >
              <Check size={16} />
              {updateProvisionList.isPending ? 'Saving…' : 'Save Changes'}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {/* ─── Allergy Sheet ───────────────────────────────────── */}
      <Sheet open={showAllergySheet} onOpenChange={setShowAllergySheet}>
        <SheetContent side="bottom" className="glass rounded-t-[28px]">
          <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20" />
          <SheetHeader className="mb-4">
            <SheetTitle className="text-xl font-bold">Allergy Filters</SheetTitle>
            <p className="text-sm text-muted-foreground">Select allergens to exclude from meal options.</p>
          </SheetHeader>
          <div className="flex flex-wrap gap-3 pb-6">
            {ALLERGY_OPTS.map(a => (
              <button
                key={a}
                onClick={() => toggleAllergen(a)}
                className={excludeAllergens.includes(a) ? 'chip-glass chip-glass-active' : 'glass chip-glass text-foreground'}
              >
                {a}
              </button>
            ))}
          </div>
          {excludeAllergens.length > 0 && (
            <button onClick={() => setExcludeAllergens([])} className="text-sm text-muted-foreground underline underline-offset-2">
              Clear all
            </button>
          )}
        </SheetContent>
      </Sheet>

      {/* Sticky "Add to cart" footer — only when the grocery panel is open and
          has unpurchased to-buy items. Tapping it opens the first cart item in
          the user's preferred external grocery app (Blinkit/Zepto/Instamart…). */}
      {groceryOpen && cartCount > 0 && (
        <div className="fixed bottom-[calc(var(--sab,env(safe-area-inset-bottom))+16px)] left-1/2 -translate-x-1/2 w-full max-w-[390px] px-4 z-[60]">
          <button
            type="button"
            // iOS: if a qty <input> is focused (keyboard up), tapping this
            // fixed CTA dismisses the keyboard and repositions the button
            // between touchstart and touchend, which cancels the click — the
            // tap looks like it does nothing. Acting on pointerdown fires
            // before that reflow so the first tap always works. preventDefault
            // stops the synthetic click from firing the handler twice; the
            // onClick fallback keeps it keyboard-accessible (Enter/Space).
            onPointerDown={(e) => {
              e.preventDefault();
              openFirstCartItemInStore();
            }}
            onClick={openFirstCartItemInStore}
            className="w-full glass glass-bar rounded-[24px] text-foreground py-3.5 px-5 flex items-center justify-center gap-2 font-bold text-sm active:scale-[0.99] transition-transform"
          >
            <ShoppingBag size={18} />
            Add {cartCount} item{cartCount === 1 ? '' : 's'} to cart
            <ExternalLink size={18} />
          </button>
        </div>
      )}

      {/* Meal cost breakdown — opens when user taps the ₹ chip on a meal row */}
      <Sheet open={!!costSheet} onOpenChange={(o) => !o && setCostSheet(null)}>
        <SheetContent side="bottom" className="glass rounded-t-[28px] max-h-[85vh] overflow-y-auto">
          <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20" />
          {costSheet && (
            <>
              <SheetHeader>
                <div className="flex items-center justify-between gap-2">
                  <SheetTitle className="text-left flex-1 min-w-0 truncate">{costSheet.mealName}</SheetTitle>
                  {costSheet.date && costSheet.mealType && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 px-3 text-xs rounded-full flex-shrink-0"
                      onClick={() => {
                        const d = costSheet.date!; const m = costSheet.mealType!;
                        setCostSheet(null);
                        openPicker(d, m);
                      }}
                    >
                      Change menu
                    </Button>
                  )}
                </div>
              </SheetHeader>
              <div className="mt-3 space-y-3">
                {costSheet.cost ? (
                  <>
                    <div className="flex items-baseline justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
                      <div>
                        <div className="text-2xl font-bold text-emerald-800">
                          {renderMark()}{costSheet.cost.costPerServing.toFixed(2)}
                        </div>
                        <div className="text-[11px] text-emerald-700 font-medium">per serving</div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                          {costSheet.cost.confidence}
                        </div>
                        <div className="text-[10px] text-emerald-600">
                          {Math.round(costSheet.cost.exactWeightPct * 100)}% from your receipts
                        </div>
                      </div>
                    </div>
                    {householdSize > 1 && (() => {
                      // Money is simple serving math: per-serving × people.
                      // personScale now carries ONLY the leftover-batch count
                      // (cooking today for N slots); calorie portion-scaling
                      // affects kcal/grams, never cost.
                      const batch = costSheet.personScale && costSheet.personScale > 0 ? costSheet.personScale : 1;
                      const perPerson = costSheet.cost.costPerServing * batch;
                      const fam = perPerson * householdSize;
                      return (
                        <div className="text-xs text-muted-foreground px-1">
                          {batch > 1.05 && (
                            <span className="block text-[11px] mb-0.5">
                              Cooking ×{batch.toFixed(batch % 1 ? 1 : 0)} today — leftovers cover later meals (those show {renderMark()}0)
                            </span>
                          )}
                          {renderMark()}{perPerson.toFixed(2)}/person × {householdSize} = <span className="font-semibold text-foreground">{renderMark()}{fam.toFixed(2)} for the family today</span>
                        </div>
                      );
                    })()}
                  </>
                ) : (
                  <div className="flex items-baseline justify-between bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
                    <div>
                      <div className="text-2xl font-bold text-slate-700">—</div>
                      <div className="text-[11px] text-slate-600 font-medium">no ingredients yet</div>
                    </div>
                    <div className="text-[10px] text-slate-500 text-right max-w-[55%] leading-snug">
                      We don't have a recipe for this dish yet. Use Gemini below to build one.
                    </div>
                  </div>
                )}
                {(() => {
                  // Trigger the pair/build-ingredients callout when:
                  //  (a) there's no cost/recipe at all (e.g. Murukku) — let Gemini
                  //      build an ingredient list, OR
                  //  (b) the dish is a standalone staple (chappathi, naan, …), OR
                  //  (c) the cost is just a single "From recipe library" row,
                  //      meaning the planner is using a stored total instead of
                  //      real ingredient prices.
                  const name = costSheet.mealName.toLowerCase().trim();
                  const isStaplePattern = /^(chapp?ath?i|chapp?atti|roti|phulka|naan|dosa|idli|appam|puttu|paratha|paratha?s?|rice|pulao|plain rice|bread)s?$/.test(name);
                  const noRecipe = !costSheet.cost;
                  const isStoredOnly = !!costSheet.cost
                    && costSheet.cost.breakdown.length === 1
                    && costSheet.cost.breakdown[0].source === 'From recipe library';
                  const needsHelp = noRecipe || isStaplePattern || isStoredOnly;
                  if (!needsHelp && !enrichResult && !enrichLoading) return null;
                  const ctaLabel = noRecipe
                    ? '✨ Build ingredients & price'
                    : '✨ Pair with a side dish';
                  const heading = noRecipe
                    ? `We have no ingredients for "${costSheet.mealName}" yet. Let Gemini fill them in so you can price it.`
                    : isStoredOnly
                      ? 'This cost comes from the recipe’s stored total — not from ingredient prices. Pair it with a side so the planner can compute a real cost from your price book.'
                      : 'This looks like just a staple on its own. Nobody eats chappathi without a curry. Let Gemini suggest a proper combo.';
                  return (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 space-y-2">
                      {!enrichResult && !enrichLoading && (
                        <>
                          <div className="text-[12px] text-amber-900 leading-snug">
                            <span className="font-semibold">Heads up:</span> {heading}
                          </div>
                          <Button
                            size="sm"
                            variant="default"
                            className="h-8 text-xs bg-amber-600 hover:bg-amber-700"
                            onClick={() => void runEnrich()}
                          >
                            {ctaLabel}
                          </Button>
                        </>
                      )}
                      {enrichLoading && (
                        <div className="text-[12px] text-amber-900">Asking Gemini for a sensible combo…</div>
                      )}
                      {enrichError && (
                        <div className="text-[12px] text-red-700">{enrichError}</div>
                      )}
                      {enrichResult && (
                        <div className="space-y-2">
                          <div>
                            <div className="text-[11px] uppercase tracking-wide text-amber-800 font-semibold">Suggested combo</div>
                            <div className="text-sm font-semibold text-foreground">{enrichResult.suggestedName}</div>
                            {enrichResult.reason && (
                              <div className="text-[11px] text-amber-900/80 leading-snug">{enrichResult.reason}</div>
                            )}
                          </div>
                          <div>
                            <div className="text-[11px] uppercase tracking-wide text-amber-800 font-semibold mb-1">Ingredients (for {enrichResult.servings} servings)</div>
                            <ul className="text-[11px] text-foreground/90 space-y-0.5 pl-3 list-disc">
                              {enrichResult.ingredients.map((i, idx) => (
                                <li key={idx} className="capitalize">
                                  {i.name}
                                  <span className="text-muted-foreground"> · {i.display_qty || `${i.grams}g`}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          {enrichResult.steps.length > 0 && (
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <div className="text-[11px] uppercase tracking-wide text-amber-800 font-semibold">Recipe — edit any step</div>
                                <button
                                  type="button"
                                  className="text-[10px] text-amber-700 hover:underline"
                                  onClick={() => setEnrichResult(r => r ? { ...r, steps: [...r.steps, ''] } : r)}
                                >
                                  + Add step
                                </button>
                              </div>
                              <ol className="space-y-1.5 list-decimal pl-5">
                                {enrichResult.steps.map((s, idx) => (
                                  <li key={idx} className="text-[11px] text-foreground/90">
                                    <div className="flex items-start gap-1.5">
                                      <textarea
                                        value={s}
                                        onChange={e => setEnrichResult(r => {
                                          if (!r) return r;
                                          const next = [...r.steps];
                                          next[idx] = e.target.value;
                                          return { ...r, steps: next };
                                        })}
                                        rows={Math.max(1, Math.ceil(s.length / 60))}
                                        className="flex-1 min-w-0 text-[11px] leading-snug bg-card border border-amber-200 rounded-md px-2 py-1 resize-y"
                                      />
                                      <button
                                        type="button"
                                        aria-label="Remove step"
                                        className="text-amber-700 hover:text-red-600 text-base leading-none px-1"
                                        onClick={() => setEnrichResult(r => r ? { ...r, steps: r.steps.filter((_, i) => i !== idx) } : r)}
                                      >
                                        ×
                                      </button>
                                    </div>
                                  </li>
                                ))}
                              </ol>
                            </div>
                          )}
                          <div className="flex items-center gap-2 pt-1">
                            <Button
                              size="sm"
                              variant="default"
                              className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700"
                              disabled={enrichApplying}
                              onClick={() => void applyEnrich()}
                            >
                              {enrichApplying ? 'Applying…' : 'Use this combo'}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 text-xs"
                              disabled={enrichApplying}
                              onClick={() => setEnrichResult(null)}
                            >
                              Dismiss
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
                {costSheet.cost && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground px-1">Ingredients</p>
                  {costSheet.cost.breakdown.map((b, i) => {
                    const onPantry = pantryOverrides.has(canon(b.name));
                    const tierIcon = onPantry ? '🏠' : b.tier === 'exact' ? '✅' : b.tier === 'stale' ? '🟡' : b.tier === 'default' ? '🟠' : b.tier === 'pantry' ? '⚪' : '❓';
                    // Every ingredient is priceable. Lines with a real unit are
                    // priced per kg/L/piece; lines with no parseable quantity get
                    // a single flat amount (saved as a per-piece price, qty 1).
                    const bigUnit = b.unit === 'g' ? 'kg' : b.unit === 'ml' ? 'L' : b.unit === 'pc' ? 'piece' : null;
                    const saveUnit: 'g' | 'ml' | 'pc' = (b.unit as 'g' | 'ml' | 'pc' | null) ?? 'pc';
                    // Quantity label. Prefer the recipe's own words ("1 cup",
                    // "1 teaspoon") since that's what the user recognises. When
                    // we converted a vague measure into a weight for pricing
                    // (e.g. "1 cup" → 200g) show the gram estimate alongside so
                    // the per-kg price makes sense. Pure-number measures ("1")
                    // fall back to the parsed qty+unit ("1pc").
                    const measureText = b.measure && /[a-zA-Z]/.test(b.measure) ? b.measure : null;
                    const qtyText = b.qty != null && b.unit ? `${b.qty}${b.unit}` : null;
                    // Only annotate with the gram estimate when we actually
                    // converted a volume ("1 cup" → 200g). Weight ("100g") and
                    // count ("1 pc") measures already match the parsed qty, so
                    // appending would just duplicate it ("1pc (~1pc)").
                    const measureIsVolume = measureText ? /\bcups?\b/i.test(measureText) : false;
                    const qtyLabel = measureText
                      ? (qtyText && measureIsVolume ? `${measureText} (~${qtyText})` : measureText)
                      : qtyText;
                    const draftVal = priceDraft[b.name] ?? '';
                    const isSaving = savingPriceFor === b.name;
                    return (
                      <div key={i} className="py-1.5 px-2 rounded-lg hover:bg-muted/40 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium truncate capitalize">
                              {tierIcon} {b.name}
                              {qtyLabel && (
                                <span className="text-muted-foreground font-normal lowercase"> · {qtyLabel}</span>
                              )}
                            </div>
                            <div className="text-[10px] text-muted-foreground truncate">{onPantry ? 'On pantry — excluded from cost' : b.source}</div>
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <div className="text-sm font-semibold text-foreground tabular-nums">
                              {onPantry ? 'pantry' : b.cost > 0 ? <>{renderMark()}{b.cost.toFixed(2)}</> : b.tier === 'pantry' ? 'pantry' : b.tier === 'missing' ? '—' : <>{renderMark()}0</>}
                            </div>
                            <button
                              type="button"
                              onClick={() => togglePantryOverride(b.name)}
                              className={`text-[10px] px-2 py-1 rounded-full border whitespace-nowrap ${onPantry ? 'bg-amber-100 border-amber-300 text-amber-800' : 'bg-card border-input text-muted-foreground hover:bg-muted/60'}`}
                              title={onPantry ? 'Remove from pantry and price it' : 'Mark as a pantry staple you already have at home'}
                            >
                              {onPantry ? '🏠 On pantry' : '+ Pantry'}
                            </button>
                          </div>
                        </div>
                        {!onPantry && (
                          <div className="flex items-center gap-1.5 pl-5">
                            <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                              {b.tier === 'exact' || b.tier === 'stale' ? 'Fix price:' : 'Set price:'}
                            </span>
                            <span className="text-[10px] text-muted-foreground">{currencySymbol}</span>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              inputMode="decimal"
                              placeholder="0.00"
                              value={draftVal}
                              onChange={e => setPriceDraft(d => ({ ...d, [b.name]: e.target.value }))}
                              className="h-7 w-20 text-xs text-right tabular-nums border border-input rounded-md px-2 bg-card"
                            />
                            <span className="text-[10px] text-muted-foreground whitespace-nowrap">{bigUnit ? `/ ${bigUnit}` : 'for this dish'}</span>
                            <Button
                              size="sm"
                              variant="default"
                              className="h-7 px-2 text-[10px]"
                              disabled={isSaving || !(Number(draftVal) > 0)}
                              onClick={() => void saveIngredientPrice(b.name, saveUnit, Number(draftVal))}
                            >
                              {isSaving ? '…' : 'Save'}
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {costSheet.cost.pantryTax > 0 && (
                    <div className="flex items-center justify-between gap-2 py-1.5 px-2 border-t border-dashed mt-2 pt-2">
                      <div className="text-xs text-muted-foreground">⚪ Pantry tax (spices, salt, oil)</div>
                      <div className="text-sm font-semibold tabular-nums">{renderMark()}{costSheet.cost.pantryTax.toFixed(2)}</div>
                    </div>
                  )}
                </div>
                )}
                {(() => {
                  const rec = recipeByName.get(costSheet.mealName.toLowerCase().trim());
                  if (!rec) return null;
                  const dest = rec.source === 'community'
                    ? `/app/community?recipe=${encodeURIComponent(rec.title)}`
                    : `/app/recipes?recipe=${encodeURIComponent(rec.title)}`;
                  const sourceLabel = rec.source === 'community' ? 'Open in Community' : 'Open in Recipes';
                  return (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/40 px-3 py-2 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setRecipeExpanded(v => !v)}
                          className="flex-1 flex items-center justify-between text-left"
                        >
                          <span className="text-[12px] font-semibold text-blue-900">
                            📖 Recipe · {rec.steps.length > 0 ? `${rec.steps.length} ${rec.steps.length === 1 ? 'step' : 'steps'}` : 'no steps yet'}
                          </span>
                          {rec.steps.length > 0 && (
                            <span className="text-[11px] text-blue-700 ml-2">
                              {recipeExpanded ? 'Hide' : 'View'}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setCostSheet(null); setLocation(dest); }}
                          className="text-[11px] font-semibold text-blue-700 hover:text-blue-900 underline underline-offset-2 flex-shrink-0"
                        >
                          {sourceLabel} →
                        </button>
                      </div>
                      {recipeExpanded && rec.steps.length > 0 && (
                        <ol className="space-y-1.5 list-decimal pl-5">
                          {rec.steps.map((s, i) => (
                            <li key={i} className="text-[11.5px] leading-snug text-foreground/90">
                              {s}
                            </li>
                          ))}
                        </ol>
                      )}
                      <div className="text-[10px] text-blue-700/80">
                        Saved in <span className="font-medium">{rec.source === 'community' ? 'your Community recipes' : 'the Recipes library'}</span>. Open it to edit ingredients or steps.
                      </div>
                    </div>
                  );
                })()}
                <button
                  onClick={() => void cookCurrentMeal()}
                  disabled={cooking}
                  className="w-full mt-2 inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-800 text-sm font-semibold hover:bg-amber-100 disabled:opacity-60"
                  title="Mark this meal as cooked and subtract its ingredients from your Kitchen Inventory"
                >
                  <ChefHat size={16} />
                  {cooking ? 'Deducting…' : 'Cook & deduct from Kitchen'}
                </button>
                <p className="text-[10px] text-muted-foreground italic px-1 pt-2">
                  Scan more grocery receipts in <strong>SpendLens</strong> — every new receipt makes this estimate more accurate.
                </p>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

    </div>
  );
}
