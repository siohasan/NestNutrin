import React, { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useGetMealPlans, useUpsertMealPlan, useGenerateProvisionList, useGetProfile, useGetProvisionLists, useUpdateProvisionList, useGetRecipes } from '@workspace/api-client-react';
import { computeMealCost, type PriceEntry, type MealCost } from '@/lib/mealCost';
import type { MealPlan, ProvisionList } from '@workspace/api-client-react';
import { format, addDays } from 'date-fns';
import { ShoppingBag, Plus, Minus, Flame, ChevronRight, Wand2, RefreshCw, Users, ChevronDown, Check, Share2, Pencil, Trash2, ExternalLink, Sparkles, SlidersHorizontal } from 'lucide-react';
import { Link } from 'wouter';
import { trackShoppingClick, buildPartnerUrl, STORE_LABEL, type Store } from './shopping';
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
import { availableStores, profileCountry, currencyForCountry } from '@/lib/region';
import ShoppingAssistant, { type ShoppingAssistantItem } from '@/components/ShoppingAssistant';
import aedSymbolUrl from '@assets/IMG_2379_1778592803706.jpeg';

const GEN_CULTURES = ['South Indian', 'North Indian', 'Kerala', 'Bengali', 'Gujarati', 'Pan-Indian'];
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
type MealType = typeof MEAL_TYPES[number];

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

type AddonMap = Record<string, number>;

function getAddonsFromPlan(plan: MealPlan | undefined, mealType: MealType): AddonMap {
  const key = `${mealType.toLowerCase()}_addons` as keyof MealPlan;
  const raw = plan?.[key];
  if (!raw || typeof raw !== 'object') return {};
  const result: AddonMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number') result[k] = v;
  }
  return result;
}

function addonKcalTotal(addons: AddonMap): number {
  return Object.values(addons).reduce((s, v) => s + v, 0);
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
  const [showAllergySheet, setShowAllergySheet] = useState(false);
  const [addonTarget, setAddonTarget] = useState<{ date: string; mealType: MealType } | null>(null);
  const [customAddonName, setCustomAddonName] = useState('');
  const [customAddonKcal, setCustomAddonKcal] = useState('');

  // ─── Auto-Generate state ──────────────────────────────────────────────────
  const [generateOpen, setGenerateOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generatedThisSession, setGeneratedThisSession] = useState(false);
  const [familyTdee, setFamilyTdee] = useState(0);
  const [householdSize, setHouseholdSize] = useState(1);
  // Per-member TDEE breakdown so each meal can show personalised gram amounts
  // (e.g. "hasan 250g · ansi 250g · rayy 150g"). Falls back gracefully when
  // names are missing.
  const [familyMembers, setFamilyMembers] = useState<Array<{ name: string; tdee: number }>>([]);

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
  const [costSheet, setCostSheet] = useState<{ mealName: string; cost: MealCost } | null>(null);

  useEffect(() => {
    async function loadLedger() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) return;
        const BASE = (import.meta.env.VITE_API_URL as string) ?? '';
        const res = await fetch(`${BASE}/api/ingredient-prices`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (!res.ok) return;
        const data = await res.json() as { prices: PriceEntry[] };
        setPriceLedger(data.prices ?? []);
        // Receipt currency wins if present; otherwise the profile-country
        // default (set by the effect below) sticks.
        if (data.prices?.[0]?.currency) setPriceCurrency(data.prices[0].currency);
      } catch { /* non-fatal — fall back to seed prices only */ }
    }
    void loadLedger();
  }, []);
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

  const [groceryOpen, setGroceryOpen] = useState(false);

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
  }>>({
    queryKey: ['planner-community-recipes'],
    queryFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token ?? '';
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      // The community endpoint defaults to is_public=true; ?mine=true returns the
      // user's own (including private). Fetch both and de-dupe so a private
      // "My Recipe" with a stored cost still drives the planner cost chip.
      const [pubRes, mineRes] = await Promise.all([
        fetch('/api/community/recipes', { headers }),
        fetch('/api/community/recipes?mine=true', { headers }),
      ]);
      const pub = pubRes.ok ? await pubRes.json() : [];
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

  const recipeByName = React.useMemo(() => {
    const m = new Map<string, { ingredients: string[]; servings: number; cost: number | null }>();
    // Community first — master library wins on conflict (added below).
    for (const r of communityRecipes ?? []) {
      if (!r?.title) continue;
      const rawCost = r.cost;
      const cost = rawCost == null ? null : Number(rawCost);
      m.set(r.title.toLowerCase().trim(), {
        ingredients: (r.ingredients ?? []) as string[],
        servings: 2,
        cost: cost != null && Number.isFinite(cost) ? cost : null,
      });
    }
    for (const r of allRecipes ?? []) {
      if (!r?.name) continue;
      const rawCost = (r as unknown as { cost?: number | string | null }).cost;
      const cost = rawCost == null || rawCost === '' ? null : Number(rawCost);
      m.set(r.name.toLowerCase().trim(), {
        ingredients: (r.ingredients ?? []) as string[],
        servings: r.servings ?? 2,
        cost: cost != null && Number.isFinite(cost) ? cost : null,
      });
    }
    return m;
  }, [allRecipes, communityRecipes]);

  // Compute meal cost (₹/serving) for a given dish.
  // If the recipe has a manually-set cost, use it directly (highest priority).
  // Otherwise fall back to the receipt → seed → pantry-tax waterfall.
  const getMealCost = React.useCallback((mealName: string | null | undefined): MealCost | null => {
    if (!mealName) return null;
    const recipe = recipeByName.get(mealName.toLowerCase().trim());
    if (!recipe) return null;
    if (recipe.cost != null) {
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
          cost: recipe.cost,
          tier: 'exact',
          source: 'From recipe library',
        }],
        pantryTax: 0,
      };
    }
    if (recipe.ingredients.length === 0) return null;
    return computeMealCost(recipe.ingredients, recipe.servings, priceLedger, priceCurrency);
  }, [recipeByName, priceLedger, priceCurrency]);
  const upsertMealPlan = useUpsertMealPlan();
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
  const visibleCount = visibleStores.length;
  const gridColsClass =
    visibleCount === 1 ? 'grid-cols-1'
    : visibleCount === 2 ? 'grid-cols-2'
    : visibleCount === 3 ? 'grid-cols-3'
    : 'grid-cols-4';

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

  // In-app Shopping Assistant — see shopping.tsx for the matching flow.
  // Tapping "Buy all" opens a fullscreen split-screen modal that walks
  // through the basket one item at a time without leaving NestNutrin.
  const [assistant, setAssistant] = useState<{
    store: Store;
    items: ShoppingAssistantItem[];
  } | null>(null);
  const startBuyAllPartner = (store: Store) => {
    if (basket.open.length === 0) return;
    const items: ShoppingAssistantItem[] = basket.open.map(it => {
      const offer = store !== 'noon' ? offerFor(it.name, it.unit, store) : undefined;
      const detail = offer
        ? `${offer.packs_needed} × ${offer.pack_qty}${offer.pack_unit} · ₹${offer.line_total}`
        : `${it.quantity} ${it.unit}`;
      return { name: it.name, detail };
    });
    setAssistant({ store, items });
    setGroceryOpen(false);
  };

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
      const aKcal = addonKcalTotal(addons);
      totalKcal += mealKcal + aKcal;
      lines.push(`${emojiFor[mealType]} *${mealType}*`);
      if (mealName) {
        const c = getMealCost(mealName);
        const costStr = c
          ? `  ·  ${currencySymbol}${(c.costPerServing * Math.max(1, householdSize)).toFixed(0)}${c.confidence !== 'exact' ? '*' : ''}`
          : '';
        lines.push(`   ${mealName}${mealKcal > 0 ? ` (${mealKcal} kcal)` : ''}${costStr}`);
      }
      if (addonNames.length > 0) {
        lines.push(`   _Add-ons:_ ${addonNames.join(', ')}${aKcal > 0 ? ` (+${aKcal} kcal)` : ''}`);
      }
      // Per-member gram portions, matched to each person's calorie needs.
      if (mealName && mealKcal > 0 && familyMembers.length > 0) {
        const refServingGrams: Record<MealType, number> = {
          Breakfast: 250, Lunch: 350, Snack: 100, Dinner: 300,
        };
        const portions = familyMembers.map(mem => {
          const memMealTarget = mem.tdee * (mealSplitPct[mealType] / 100);
          const grams = Math.round((memMealTarget / mealKcal) * refServingGrams[mealType] / 5) * 5;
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
        const c = getMealCost(dayPlan?.[k]);
        if (c) { dayCost += c.costPerServing * Math.max(1, householdSize); costAny = true; }
      }
      if (costAny) {
        lines.push(`💰 *Cost:* ${currencySymbol}${dayCost.toFixed(0)} for the day${householdSize > 1 ? ` (family of ${householdSize})` : ''}`);
        lines.push(`   _* = estimate (scan more receipts in SpendLens for exact ${currencySymbol.trim()})_`);
      }
      lines.push('');
    }

    lines.push('_Shared from NestNutrin_');
    const text = encodeURIComponent(lines.join('\n'));
    window.open(`https://wa.me/?text=${text}`, '_blank');
  }

  function shareGroceryListOnWhatsApp() {
    if (!currentList?.items?.length) return;

    const toBuy = currentList.items.filter(i => i.qty_to_buy > 0);
    const have  = currentList.items.filter(i => i.qty_to_buy === 0 && i.qty_have > 0);

    // Group by category
    const groupByCategory = (items: typeof toBuy) =>
      items.reduce<Record<string, typeof toBuy>>((acc, item) => {
        const cat = item.category || 'Other';
        (acc[cat] = acc[cat] || []).push(item);
        return acc;
      }, {});

    const lines: string[] = [];
    lines.push('🛒 *NestNutrin – Weekly Grocery List*');
    lines.push(`📅 Week of ${weekStart}`);
    lines.push('');

    if (toBuy.length > 0) {
      lines.push('*🛍️ Need to Purchase*');
      Object.entries(groupByCategory(toBuy)).forEach(([cat, items]) => {
        lines.push(`\n*${cat}*`);
        items.forEach(i => {
          const done = i.purchased ? '✅' : '☐';
          lines.push(`${done} ${i.name} – ${i.qty_to_buy} ${i.unit}`);
        });
      });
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

  // Pre-fill generate form from profile
  useEffect(() => {
    if (profile?.food_culture) setGenCulture(profile.food_culture);
    if (profile?.household_size && profile.household_size > 0) setHouseholdSize(profile.household_size);
  }, [profile?.food_culture, profile?.household_size]);

  // Fetch household members on mount to compute familyTdee immediately —
  // this makes calorie bars visible on every page load, not just after generate.
  useEffect(() => {
    async function loadFamilyTdee() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) return;
        const BASE = (import.meta.env.VITE_API_URL as string) ?? '';
        const res = await fetch(`${BASE}/api/household-members`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (!res.ok) return;
        const members = await res.json() as Array<{
          name?: string;
          age?: number; gender?: string; weight_kg?: number; height_cm?: number;
          health_goal?: string; health_conditions?: string[];
        }>;
        if (!Array.isArray(members) || members.length === 0) return;
        const breakdown = members.map((m, i) => ({
          name: (m.name?.trim() || `Member ${i + 1}`).toLowerCase(),
          tdee: calculateTDEE(m),
        }));
        const total = breakdown.reduce((sum, m) => sum + m.tdee, 0);
        setFamilyMembers(breakdown);
        setFamilyTdee(total);
        setHouseholdSize(members.length);
      } catch {
        // Non-fatal — bars will appear after first generate
      }
    }
    void loadFamilyTdee();
  }, []);

  // kcal lookup: mealKcalMap (from generate) → MEAL_DB → SNACK_DB
  function getMealKcal(mealName: string): number {
    // MEAL_DB and SNACK_DB are the authoritative source for known meals.
    // mealKcalMap is only used for novel saved/community meals not in those DBs.
    const found = MEAL_DB.find(m => m.name === mealName);
    if (found) return found.kcal;
    const snack = Object.values(SNACK_DB).flat().find(s => s.name === mealName);
    if (snack) return snack.kcal;
    return mealKcalMap[mealName] ?? 0;
  }

  const addonPlan = addonTarget ? plans?.find(p => p.plan_date === addonTarget.date) : undefined;
  const currentAddons = addonTarget ? getAddonsFromPlan(addonPlan, addonTarget.mealType) : {};

  function getMealOptions(mealType: MealType): Array<{ name: string; kcal: number; allergens: string[] }> {
    if (mealType === 'Snack') {
      return (SNACK_DB[culture] ?? [])
        .filter(s => !excludeAllergens.some(a => (s as { allergens?: string[] }).allergens?.includes(a)))
        .map(s => ({ name: s.name, kcal: s.kcal, allergens: [] }));
    }
    return MEAL_DB
      .filter(m => {
        if (m.culture !== culture || m.course !== mealType) return false;
        if (diet === 'Non-Veg') {
          // show all
        } else if (diet === 'Vegan') {
          if (m.diet !== 'Vegan') return false;
        } else if (diet === 'Eggetarian') {
          // Allow Veg, Vegan, and egg-only Non-Veg dishes.
          // Egg dishes in MEAL_DB are tagged Non-Veg but list 'Egg' in allergens.
          if (m.diet === 'Non-Veg' && !m.allergens.includes('Egg')) return false;
        } else {
          // Veg: exclude all Non-Veg
          if (m.diet === 'Non-Veg') return false;
        }
        if (excludeAllergens.some(a => m.allergens.includes(a))) return false;
        return true;
      })
      .map(m => ({ name: m.name, kcal: m.kcal, allergens: m.allergens }));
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
    const updated = { ...currentAddons, [name]: kcal };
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
    const updated = { ...currentAddons, [customAddonName.trim()]: kcal };
    saveAddons(updated);
    setCustomAddonName('');
    setCustomAddonKcal('');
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

  async function generateWeekPlan() {
    setGenerating(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error('Not authenticated');

      const BASE = (import.meta.env.VITE_API_URL as string) ?? '';

      const genRes = await fetch(`${BASE}/api/meal-plans/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ diet: genDiet, culture: genCulture, prefer_saved: preferSaved }),
      });
      const genData = (await genRes.json()) as {
        plans: { plan_date: string; breakfast: string; lunch: string; snack: string; dinner: string }[];
        family_tdee: number;
        household_size: number;
        meal_kcal_map?: Record<string, number>;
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
        body: JSON.stringify({ plans: genData.plans }),
      });
      if (!bulkRes.ok) throw new Error('Failed to save generated plans');

      setGeneratedThisSession(true);
      setGenerateOpen(false);
      void refetch();
      toast({
        title: '7-day plan generated!',
        description: `Family calorie target: ${genData.family_tdee.toLocaleString()} kcal/day`,
      });
    } catch (e) {
      toast({ title: 'Generation failed', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setGenerating(false);
    }
  }

  const mealOptions = pickerTarget ? getMealOptions(pickerTarget.mealType) : [];

  return (
    <div className="flex flex-col min-h-full pb-40 bg-background">
      {/* ─── Header ─────────────────────────────────────────── */}
      <div className="bg-white px-6 pt-12 pb-4 shadow-sm sticky top-0 z-20">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-2xl font-bold">Meal Planner</h1>
          <button
            onClick={() => setGenerateOpen(true)}
            className="flex items-center gap-1.5 text-xs font-semibold text-white bg-green-800 rounded-full px-3 py-1.5 hover:bg-green-900 transition-colors shadow-sm"
          >
            {generatedThisSession ? <RefreshCw size={13} /> : <Wand2 size={13} />}
            {generatedThisSession ? 'Regenerate' : 'Auto-Generate 7-Day Plan'}
          </button>
        </div>

        {/* Family TDEE bar */}
        {familyTdee > 0 && (
          <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground bg-green-50 rounded-xl px-3 py-2">
            <Users size={12} className="text-green-600 flex-shrink-0" />
            <span className="font-semibold text-green-700">
              {householdSize > 1
                ? `${Math.round(familyTdee / householdSize).toLocaleString()} kcal/person · ${familyTdee.toLocaleString()} kcal family`
                : `${familyTdee.toLocaleString()} kcal/day target`}
            </span>
            {householdSize > 1 && (
              <span className="ml-auto text-green-600">{householdSize} members</span>
            )}
          </div>
        )}

        {/* Meal calorie split — adjust % per meal in 5% steps */}
        {familyTdee > 0 && (
          <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50/60">
            <button
              onClick={() => setSplitPanelOpen(o => !o)}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs"
            >
              <SlidersHorizontal size={12} className="text-emerald-700 flex-shrink-0" />
              <span className="font-semibold text-emerald-800">Meal calorie split</span>
              <span className="text-[10px] text-emerald-700">
                B {mealSplitPct.Breakfast}% · L {mealSplitPct.Lunch}% · S {mealSplitPct.Snack}% · D {mealSplitPct.Dinner}%
              </span>
              <ChevronDown
                size={14}
                className={`ml-auto text-emerald-700 transition-transform ${splitPanelOpen ? 'rotate-180' : ''}`}
              />
            </button>
            {splitPanelOpen && (
              <div className="px-3 pb-3 space-y-2">
                <p className="text-[10px] text-emerald-700/80">
                  Tap − or + to shift 5% between meals. Total always stays at 100%.
                </p>
                {MEAL_TYPES.map(m => {
                  const perPersonTdee = householdSize > 0 ? familyTdee / householdSize : 0;
                  const targetKcal = Math.round(perPersonTdee * (mealSplitPct[m] / 100));
                  return (
                    <div key={m} className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold text-emerald-900 w-20 flex-shrink-0">
                        {m}
                      </span>
                      <div className="flex-1 h-2 bg-white rounded-full overflow-hidden border border-emerald-200">
                        <div
                          className="h-full bg-emerald-500 rounded-full transition-all duration-200"
                          style={{ width: `${mealSplitPct[m]}%` }}
                        />
                      </div>
                      <button
                        onClick={() => adjustMealSplit(m, -5)}
                        className="w-6 h-6 rounded-full bg-white border border-emerald-300 text-emerald-700 flex items-center justify-center active:scale-95 disabled:opacity-30"
                        aria-label={`Decrease ${m} by 5%`}
                      >
                        <Minus size={11} />
                      </button>
                      <span className="text-[11px] font-bold text-emerald-800 w-9 text-center tabular-nums">
                        {mealSplitPct[m]}%
                      </span>
                      <button
                        onClick={() => adjustMealSplit(m, 5)}
                        className="w-6 h-6 rounded-full bg-white border border-emerald-300 text-emerald-700 flex items-center justify-center active:scale-95 disabled:opacity-30"
                        aria-label={`Increase ${m} by 5%`}
                      >
                        <Plus size={11} />
                      </button>
                      <span className="text-[10px] text-emerald-700 w-16 text-right flex-shrink-0">
                        {targetKcal} kcal
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ─── Main content ────────────────────────────────────── */}
      <div className="px-6 mt-4 space-y-4">
        <Link
          href="/app/shop"
          className="w-full flex items-center justify-center gap-2 rounded-[14px] h-11 border border-orange-300 bg-orange-50 text-orange-700 hover:bg-orange-100 font-semibold text-sm transition-colors"
        >
          <Sparkles size={16} className="text-orange-500" />
          Suggested restock from receipts
          <ChevronRight size={14} />
        </Link>

        {/* ── Grocery List Panel ──────────────────────────────────── */}
        {currentList && (
          <div className="rounded-[16px] border border-border bg-white shadow-sm overflow-hidden">
            <div className="flex items-center px-4 py-3 gap-2">
              <button
                className="flex-1 flex items-center gap-2 text-left"
                onClick={() => setGroceryOpen(true)}
              >
                <ShoppingBag size={16} className="text-secondary flex-shrink-0" />
                <span className="font-semibold text-sm text-foreground">This Week's Grocery List</span>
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
              <SheetHeader className="px-4 pt-4 pb-3 bg-white border-b border-border">
                <SheetTitle className="text-lg font-bold flex items-center gap-2">
                  <ShoppingBag size={18} className="text-secondary" />
                  This Week's Grocery List
                </SheetTitle>
                {currentList?.items && (
                  <p className="text-xs text-muted-foreground text-left">
                    {currentList.items.filter(i => i.qty_to_buy > 0).length} to buy · {currentList.items.filter(i => i.qty_to_buy === 0 && i.qty_have > 0).length} already in kitchen
                  </p>
                )}
              </SheetHeader>
              <div
                className="flex-1 overflow-y-auto bg-white"
                style={{ paddingBottom: basket.count > 0 ? 220 : 80 }}
              >
            {currentList && currentList.items && currentList.items.length > 0 && (() => {
              const allItems = currentList.items;
              const toBuyItems = allItems.filter(i => i.qty_to_buy > 0);
              const availableItems = allItems.filter(i => i.qty_to_buy === 0 && i.qty_have > 0);

              const toggleItem = (itemName: string) => {
                if (!currentList.id || !currentList.items) return;
                const updated = currentList.items.map(i =>
                  i.name === itemName ? { ...i, purchased: !i.purchased } : i,
                );
                updateProvisionList.mutate(
                  { id: currentList.id, data: { items: updated } },
                  { onSuccess: () => void refetchProvision() },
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
                <div className="border-t border-border/50">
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
                            {items.map(item => (
                              <div key={item.name} className="flex items-center gap-3 group">
                                <button
                                  onClick={() => toggleItem(item.name)}
                                  className="flex items-center gap-3 text-left flex-1 min-w-0"
                                >
                                  <div className={`flex-shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                                    item.purchased
                                      ? 'bg-secondary border-secondary'
                                      : 'border-border group-hover:border-secondary/50'
                                  }`}>
                                    {item.purchased && <Check size={10} className="text-white" strokeWidth={3} />}
                                  </div>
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
                                  <div className="text-right flex-shrink-0">
                                    <span className="text-sm font-bold text-secondary">{item.qty_to_buy}</span>
                                    <span className="text-[10px] text-muted-foreground ml-0.5">{item.unit}</span>
                                  </div>
                                </button>
                                {!item.purchased && (showInstamart || showBlinkit || showNoon || showInstashop) && (
                                  <div className="flex flex-col gap-1 flex-shrink-0 min-w-[120px]">
                                    {showInstamart && (
                                      <PackChip
                                        store="instamart"
                                        itemName={item.name}
                                        offer={offerFor(item.name, item.unit, 'instamart')}
                                      />
                                    )}
                                    {showBlinkit && (
                                      <PackChip
                                        store="blinkit"
                                        itemName={item.name}
                                        offer={offerFor(item.name, item.unit, 'blinkit')}
                                      />
                                    )}
                                    {showNoon && (
                                      <a
                                        href={buildPartnerUrl('noon', item.name)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          trackShoppingClick('noon', item.name, 'grocery_list');
                                        }}
                                        className="flex items-center justify-between gap-2 rounded-full pl-2 pr-2 py-0.5 text-[10px] font-bold transition-colors bg-fuchsia-600 hover:bg-fuchsia-700 text-white"
                                        title="Buy on Noon Minutes"
                                      >
                                        <span className="flex items-center gap-1">
                                          Noon
                                          <ExternalLink size={9} />
                                        </span>
                                        <span className="text-[10px] font-semibold opacity-95">Live AED</span>
                                      </a>
                                    )}
                                    {showInstashop && (
                                      <a
                                        href={buildPartnerUrl('instashop', item.name)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          trackShoppingClick('instashop', item.name, 'grocery_list');
                                        }}
                                        className="flex items-center justify-between gap-2 rounded-full pl-2 pr-2 py-0.5 text-[10px] font-bold transition-colors bg-emerald-600 hover:bg-emerald-700 text-white"
                                        title="Buy on InstaShop"
                                      >
                                        <span className="flex items-center gap-1">
                                          InstaShop
                                          <ExternalLink size={9} />
                                        </span>
                                        <span className="text-[10px] font-semibold opacity-95">Live AED</span>
                                      </a>
                                    )}
                                  </div>
                                )}
                              </div>
                            ))}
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
          const dayKcal = getDayCalories(dayPlan, dayPlan);
          // Scale per-serving dayKcal to family total, then compare against familyTdee
          const plannedFamilyKcal = dayKcal * Math.max(1, householdSize);
          const tdeeRatio = familyTdee > 0 && plannedFamilyKcal > 0
            ? plannedFamilyKcal / familyTdee
            : 0;

          return (
            <Card key={index} className={`border-none shadow-sm overflow-hidden ${isToday ? 'ring-2 ring-primary' : ''}`}>
              <div className="bg-muted/30 px-4 py-3 flex justify-between items-center border-b border-border/50">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-foreground">{format(date, 'EEEE')}</span>
                  <span className="text-xs font-medium text-muted-foreground">{format(date, 'd MMM')}</span>
                  {isToday && (
                    <Badge className="bg-primary text-primary-foreground text-[10px] px-1.5 py-0">Today</Badge>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {dayKcal > 0 && (
                    <div className="flex items-center gap-1 text-xs font-semibold text-orange-500">
                      <Flame size={13} />
                      {plannedFamilyKcal.toLocaleString()} kcal
                    </div>
                  )}
                  {(() => {
                    let total = 0;
                    let any = false;
                    for (const mt of MEAL_TYPES) {
                      const k = mt.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
                      const c = getMealCost(dayPlan?.[k]);
                      if (c) { total += c.costPerServing * Math.max(1, householdSize); any = true; }
                    }
                    if (!any) return null;
                    return (
                      <div className="flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 rounded-full px-2 py-0.5 border border-emerald-200">
                        {renderMark()}{total.toFixed(0)}
                      </div>
                    );
                  })()}
                  <button
                    onClick={() => shareDayPlanOnWhatsApp(date, dayPlan)}
                    className="flex items-center gap-1 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 px-2 py-1 text-[10px] font-semibold border border-emerald-200 transition-colors"
                    title="Share this day's plan on WhatsApp"
                  >
                    <Share2 size={11} />
                    Share
                  </button>
                </div>
              </div>

              <div className="p-4 space-y-3">
                {MEAL_TYPES.map(mealType => {
                  const key = mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
                  const mealName = dayPlan?.[key];
                  const kcal = mealName ? getMealKcal(mealName) : 0;
                  const addons = getAddonsFromPlan(dayPlan, mealType);
                  const addonTotal = addonKcalTotal(addons);
                  const addonCount = Object.keys(addons).length;
                  // Per-person serving recommendation based on standard meal
                  // calorie split: Breakfast 25%, Lunch 35%, Snack 10%, Dinner 30%.
                  const perPersonTdee = householdSize > 0 ? familyTdee / householdSize : 0;
                  const perPersonMealTarget = perPersonTdee * (mealSplitPct[mealType] / 100);
                  // Typical reference plate weight (grams) for one standard serving
                  // of an Indian meal — used to translate calories → grams so each
                  // family member sees a concrete portion size.
                  const refServingGrams: Record<MealType, number> = {
                    Breakfast: 250, Lunch: 350, Snack: 100, Dinner: 300,
                  };
                  // Per-member gram recommendation: each member's own meal-target
                  // calories ÷ dish kcal × reference plate weight, rounded to 5g.
                  const perMemberGrams = (kcal > 0 && familyMembers.length > 0)
                    ? familyMembers.map(mem => {
                        const memMealTarget = mem.tdee * (mealSplitPct[mealType] / 100);
                        const grams = Math.round((memMealTarget / kcal) * refServingGrams[mealType] / 5) * 5;
                        return { name: mem.name, grams };
                      })
                    : [];
                  const recommendedGrams = perPersonMealTarget > 0 && kcal > 0
                    ? Math.round((perPersonMealTarget / kcal) * refServingGrams[mealType] / 5) * 5
                    : 0;

                  return (
                    <div key={mealType} className="flex justify-between items-center group">
                      <div
                        className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer hover:bg-muted/30 rounded-lg p-1 -mx-1 transition-colors"
                        onClick={() => openPicker(dateStr, mealType)}
                      >
                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider w-16 flex-shrink-0">
                          {mealType}
                        </span>
                        <div className="flex-1 min-w-0">
                          <span className={`text-sm font-medium truncate block ${!mealName ? 'text-muted-foreground/50' : 'text-foreground'}`}>
                            {mealName ?? `Tap to select ${mealType.toLowerCase()}`}
                          </span>
                          {(kcal > 0 || addonTotal > 0) && (
                            <span className="text-[10px] text-muted-foreground block">
                              {kcal > 0 ? `${kcal}` : '0'}{addonTotal > 0 ? ` + ${addonTotal} add-ons` : ''} kcal{householdSize > 1 ? ` · ×${householdSize} servings` : ''}
                            </span>
                          )}
                          {(() => {
                            const cost = getMealCost(mealName);
                            if (!cost) return null;
                            const tone = cost.confidence === 'exact'
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                              : cost.confidence === 'estimate'
                              ? 'bg-amber-100 text-amber-800 border-amber-200'
                              : 'bg-orange-100 text-orange-800 border-orange-200';
                            const label = cost.confidence === 'exact' ? '' : cost.confidence === 'estimate' ? '*est.' : '*partial';
                            const familyTotal = cost.costPerServing * Math.max(1, householdSize);
                            return (
                              <button
                                onClick={(e) => { e.stopPropagation(); setCostSheet({ mealName: mealName!, cost }); }}
                                className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${tone}`}
                              >
                                {renderMark()}{cost.costPerServing.toFixed(0)}/serving{label}
                                {householdSize > 1 && (
                                  <span className="font-normal opacity-80">· {renderMark()}{familyTotal.toFixed(0)} today</span>
                                )}
                              </button>
                            );
                          })()}
                          {perMemberGrams.length > 0 ? (
                            <span className="text-[10px] font-semibold text-emerald-700 block mt-0.5 leading-snug">
                              🍽️{' '}
                              {perMemberGrams.map((m, i) => (
                                <span key={m.name + i}>
                                  {i > 0 && <span className="text-emerald-400"> · </span>}
                                  <span className="lowercase">{m.name}</span>{' '}
                                  <span className="tabular-nums">{m.grams}g</span>
                                </span>
                              ))}
                            </span>
                          ) : recommendedGrams > 0 && (
                            <span className="text-[10px] font-semibold text-emerald-700 block mt-0.5">
                              🍽️ Eat ~{recommendedGrams}g/person
                              <span className="text-muted-foreground font-normal"> · target {Math.round(perPersonMealTarget)} kcal</span>
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={(e) => openAddonPanel(dateStr, mealType, e)}
                        className={`ml-2 flex items-center gap-0.5 rounded-full px-2 py-1 text-[10px] font-semibold transition-colors flex-shrink-0 ${addonCount > 0 ? 'bg-orange-100 text-orange-600' : 'text-muted-foreground/50 hover:text-muted-foreground hover:bg-muted/40'}`}
                        title="Add extras"
                      >
                        <Plus size={10} />
                        {addonCount > 0 ? `${addonCount}` : 'extras'}
                        <ChevronRight size={10} />
                      </button>
                    </div>
                  );
                })}
              </div>

              {familyTdee > 0 && dayKcal > 0 && (
                <div className="px-4 pb-3">
                  <div className="flex justify-between text-[10px] text-muted-foreground mb-1">
                    <span className="font-medium">{plannedFamilyKcal.toLocaleString()} kcal planned</span>
                    <span>of {familyTdee.toLocaleString()} kcal target</span>
                  </div>
                  <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${calBarColor(tdeeRatio)}`}
                      style={{ width: `${Math.min(tdeeRatio * 100, 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </Card>
          );
        })}

        <Button
          className="w-full bg-secondary hover:bg-accent text-white rounded-[14px] h-12 shadow-md gap-2 font-semibold mt-2"
          onClick={() => generateProvisionList.mutate(
            { data: { week_start: weekStart } },
            {
              onSuccess: () => {
                void refetchProvision();
                setGroceryOpen(true);
                toast({ title: 'Grocery list ready!', description: 'Scroll down to see your list.' });
              },
              onError: () => toast({ title: 'Failed to generate list', variant: 'destructive' }),
            }
          )}
          disabled={generateProvisionList.isPending}
        >
          <ShoppingBag size={18} />
          {generateProvisionList.isPending ? 'Generating...' : 'Generate Grocery List'}
        </Button>
      </div>

      {/* ─── Auto-Generate Sheet ──────────────────────────────── */}
      <Sheet open={generateOpen} onOpenChange={setGenerateOpen}>
        <SheetContent side="bottom" className="rounded-t-[24px] h-[86vh] max-h-[86vh] p-0 overflow-hidden">
          <div className="flex h-full flex-col overflow-hidden">
            <SheetHeader className="mb-1 px-4 pt-3">
              <SheetTitle className="text-lg font-bold">✨ Auto-Generate Week</SheetTitle>
              <p className="text-xs text-muted-foreground">
                Builds a calorie-smart 7-day plan for your family. Existing meals will be replaced.
              </p>
            </SheetHeader>

            <ScrollArea className="flex-1">
              <div className="space-y-2 px-4 pb-3 pr-3">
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
                        className={`px-3 py-1 rounded-full cursor-pointer text-[13px] flex-shrink-0 whitespace-nowrap font-medium ${genCulture === c ? 'bg-secondary text-white hover:bg-secondary/90 shadow-sm' : 'bg-muted text-muted-foreground hover:bg-muted/80'}`}
                        onClick={() => setGenCulture(c)}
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
                        className={`px-3 py-1 rounded-full cursor-pointer text-[12px] flex-shrink-0 whitespace-nowrap ${genDiet === d ? 'bg-secondary text-white border-secondary shadow-sm' : 'text-muted-foreground border-border'}`}
                        onClick={() => setGenDiet(d)}
                      >
                        {d}
                      </Badge>
                    ))}
                  </div>
                </div>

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
                    <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${preferSaved ? 'left-5' : 'left-0.5'}`} />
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
                className="w-full bg-secondary text-white rounded-[14px] h-11 gap-2 font-semibold shadow-md"
                onClick={() => void generateWeekPlan()}
                disabled={generating}
              >
                <Wand2 size={18} />
                {generating ? 'Building your plan…' : '✨ Generate 7-Day Plan'}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* ─── Meal Picker Sheet ───────────────────────────────── */}
      <Sheet open={pickerOpen} onOpenChange={setPickerOpen}>
        <SheetContent side="bottom" className="rounded-t-[24px] h-[78vh] max-h-[78vh] p-0 overflow-hidden">
          <div className="flex h-full flex-col">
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
              {mealOptions.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <p>No options for selected filters.</p>
                  <p className="text-sm mt-1">Try changing culture, diet, or allergy filters.</p>
                </div>
              ) : (
                mealOptions.map(meal => (
                  <button
                    key={meal.name}
                    onClick={() => selectMeal(meal.name)}
                    className="w-full text-left px-4 py-3 rounded-xl border border-border hover:bg-primary/10 hover:border-primary transition-colors"
                  >
                    <div className="flex justify-between items-center">
                      <span className="font-medium text-sm">{meal.name}</span>
                      <span className="text-xs text-muted-foreground font-semibold">{meal.kcal} kcal</span>
                    </div>
                    {meal.allergens.length > 0 && (
                      <div className="flex gap-1 mt-1 flex-wrap">
                        {meal.allergens.map(a => (
                          <span key={a} className="text-[10px] bg-orange-50 text-orange-600 border border-orange-200 px-1.5 py-0 rounded-full">{a}</span>
                        ))}
                      </div>
                    )}
                  </button>
                ))
              )}
              </div>
            </ScrollArea>
          </div>
        </SheetContent>
      </Sheet>

      {/* ─── Extras / Add-ons Sheet ──────────────────────────── */}
      <Sheet open={!!addonTarget} onOpenChange={open => { if (!open) setAddonTarget(null); }}>
        <SheetContent side="bottom" className="rounded-t-[24px] h-[84vh] max-h-[84vh] p-0 overflow-hidden">
          <div className="flex h-full flex-col">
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
                    {Object.entries(currentAddons).map(([name, kcal]) => (
                      <div key={name} className="flex items-center justify-between px-3 py-2 bg-orange-50 rounded-xl border border-orange-100">
                        <span className="text-sm font-medium">{name}</span>
                        <div className="flex items-center gap-3">
                          <span className="text-xs font-bold text-orange-600">{kcal} kcal</span>
                          <button onClick={() => removeAddon(name)} className="text-muted-foreground hover:text-destructive text-xs">✕</button>
                        </div>
                      </div>
                    ))}
                    <div className="text-xs text-right text-muted-foreground pt-1 font-semibold">
                      Total add-ons: {addonKcalTotal(currentAddons)} kcal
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
                      className="flex justify-between items-center px-3 py-2.5 rounded-xl border border-border bg-white hover:bg-primary/5 hover:border-primary transition-colors text-left"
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
        <SheetContent side="bottom" className="rounded-t-[24px] max-h-[90vh]">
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
        <SheetContent side="bottom" className="rounded-t-[24px]">
          <SheetHeader className="mb-4">
            <SheetTitle className="text-xl font-bold">Allergy Filters</SheetTitle>
            <p className="text-sm text-muted-foreground">Select allergens to exclude from meal options.</p>
          </SheetHeader>
          <div className="flex flex-wrap gap-3 pb-6">
            {ALLERGY_OPTS.map(a => (
              <button
                key={a}
                onClick={() => toggleAllergen(a)}
                className={`px-5 py-2 rounded-full border text-sm font-semibold transition-colors ${excludeAllergens.includes(a) ? 'bg-orange-100 text-orange-700 border-orange-400' : 'bg-white text-foreground border-border'}`}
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

      {/* Sticky basket footer — only when the grocery panel is open and has
          unpurchased to-buy items with priced pack offers, and the buy-all
          queue is not active. */}
      {groceryOpen && basket.count > 0 && !assistant && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 w-full max-w-[390px] px-4 z-[60]">
          <div className="rounded-2xl bg-white shadow-2xl border border-border overflow-hidden">
            <div className="px-4 py-2 bg-gradient-to-r from-secondary to-accent text-white text-[11px] font-semibold flex items-center justify-between">
              <span>{basket.count} item{basket.count === 1 ? '' : 's'} in basket</span>
              {cheaperStore && basketSavings > 0 && (
                <span className="bg-white/20 rounded-full px-2 py-0.5 text-[10px]">
                  Save ₹{basketSavings} at {STORE_LABEL[cheaperStore]}
                </span>
              )}
            </div>
            <div className="px-4 py-1.5 bg-amber-50 text-amber-800 text-[10px] text-center border-b border-amber-200">
              Tap Buy all to open the first item; you'll get an "Open next" button for each remaining item.
            </div>
            <div className={`grid ${gridColsClass} divide-x divide-border`}>
              {showInstamart && (
                <button
                  onClick={() => startBuyAllPartner('instamart')}
                  className={`flex flex-col items-start gap-0.5 p-3 text-left transition-colors ${
                    cheaperStore === 'instamart' ? 'bg-orange-50' : ''
                  }`}
                >
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                    Instamart
                  </span>
                  <span className="text-base font-bold text-orange-600">₹{basket.im}</span>
                  <span className="text-[10px] text-orange-600 font-semibold flex items-center gap-1">
                    Buy all <ExternalLink size={10} />
                  </span>
                </button>
              )}
              {showBlinkit && (
                <button
                  onClick={() => startBuyAllPartner('blinkit')}
                  className={`flex flex-col items-start gap-0.5 p-3 text-left transition-colors ${
                    cheaperStore === 'blinkit' ? 'bg-yellow-50' : ''
                  }`}
                >
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                    Blinkit
                  </span>
                  <span className="text-base font-bold text-yellow-700">₹{basket.bl}</span>
                  <span className="text-[10px] text-yellow-700 font-semibold flex items-center gap-1">
                    Buy all <ExternalLink size={10} />
                  </span>
                </button>
              )}
              {showInstashop && (
                <button
                  onClick={() => startBuyAllPartner('instashop')}
                  className="flex flex-col items-start gap-0.5 p-3 text-left transition-colors"
                >
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                    InstaShop
                  </span>
                  <span className="text-[11px] font-bold text-emerald-600">Live AED prices</span>
                  <span className="text-[10px] text-emerald-600 font-semibold flex items-center gap-1">
                    Buy all <ExternalLink size={10} />
                  </span>
                </button>
              )}
              {showNoon && (
                <button
                  onClick={() => startBuyAllPartner('noon')}
                  className="flex flex-col items-start gap-0.5 p-3 text-left transition-colors"
                >
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                    Noon (UAE)
                  </span>
                  <span className="text-[11px] font-bold text-fuchsia-600">Live AED prices</span>
                  <span className="text-[10px] text-fuchsia-600 font-semibold flex items-center gap-1">
                    Buy all <ExternalLink size={10} />
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Meal cost breakdown — opens when user taps the ₹ chip on a meal row */}
      <Sheet open={!!costSheet} onOpenChange={(o) => !o && setCostSheet(null)}>
        <SheetContent side="bottom" className="rounded-t-3xl max-h-[85vh] overflow-y-auto">
          {costSheet && (
            <>
              <SheetHeader>
                <SheetTitle className="text-left">{costSheet.mealName}</SheetTitle>
              </SheetHeader>
              <div className="mt-3 space-y-3">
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
                {householdSize > 1 && (
                  <div className="text-xs text-muted-foreground px-1">
                    × {householdSize} servings = <span className="font-semibold text-foreground">{renderMark()}{(costSheet.cost.costPerServing * householdSize).toFixed(2)} for the family today</span>
                  </div>
                )}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground px-1">Ingredients</p>
                  {costSheet.cost.breakdown.map((b, i) => {
                    const tierIcon = b.tier === 'exact' ? '✅' : b.tier === 'stale' ? '🟡' : b.tier === 'default' ? '🟠' : b.tier === 'pantry' ? '⚪' : '❓';
                    return (
                      <div key={i} className="flex items-center justify-between gap-2 py-1.5 px-2 rounded-lg hover:bg-muted/40">
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium truncate capitalize">
                            {tierIcon} {b.name}
                            {b.qty != null && b.unit && (
                              <span className="text-muted-foreground font-normal"> · {b.qty}{b.unit}</span>
                            )}
                          </div>
                          <div className="text-[10px] text-muted-foreground truncate">{b.source}</div>
                        </div>
                        <div className="text-sm font-semibold text-foreground tabular-nums flex-shrink-0">
                          {b.cost > 0 ? <>{renderMark()}{b.cost.toFixed(2)}</> : b.tier === 'pantry' ? 'pantry' : b.tier === 'missing' ? '—' : <>{renderMark()}0</>}
                        </div>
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
                <p className="text-[10px] text-muted-foreground italic px-1 pt-2">
                  Scan more grocery receipts in <strong>SpendLens</strong> — every new receipt makes this estimate more accurate.
                </p>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* In-app Shopping Assistant — fullscreen modal, walks through the
          basket without leaving NestNutrin. */}
      {assistant && (
        <ShoppingAssistant
          open
          store={assistant.store}
          items={assistant.items}
          onClose={() => setAssistant(null)}
          onItemOpened={(item) => trackShoppingClick(assistant.store, item.name, 'bulk_basket')}
        />
      )}
    </div>
  );
}
