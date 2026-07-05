import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { useGetHomeStats, useGetProfile, useGetMealPlans, useUpdateProfile, useGetHouseholdMembers, useGetRecipes, useGetProvisionLists, getGetHomeStatsQueryKey, getGetProfileQueryKey } from '@workspace/api-client-react';
import { calculateTDEE, healthOverall } from '@/lib/nutrition';
import type { MealPlan, HomeStats } from '@workspace/api-client-react';
import { useQueryClient, useQuery, useMutation } from '@tanstack/react-query';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Check, Lock, Sparkles, Heart, Clock } from 'lucide-react';
import { format } from 'date-fns';
import {
  Flame, ShieldCheck, Camera, BadgeCheck, ShoppingBag, Wallet,
  TrendingUp, Trophy, Drumstick, Wheat, Droplet, ChevronRight, ScanLine,
  ShoppingCart,
} from 'lucide-react';
import BarcodeScanner from '@/components/BarcodeScanner';
import BarcodeResultSheet from '@/components/BarcodeResultSheet';
import { lookupBarcode, type BarcodeResult } from '@/lib/ingredientApi';
const MoodScoreStudio = lazy(() => import('@/components/MoodScoreStudio'));
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Link } from 'wouter';
import GetStarted from '@/components/GetStarted';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { MEAL_DB, SNACK_DB } from '@/lib/mealDB';
import { supabase } from '@/lib/supabase';
import { availableStores, currencyForCountry, profileCountry } from '@/lib/region';
import { usePreferredProviders, getProviderMeta } from '@/lib/uaeProviders';
import { STORE_LABEL } from '@/pages/shopping';
import MealAnalyzerSheet from '@/components/MealAnalyzerSheet';
import { type ScoreNutrition } from '@/components/HealthScoreCard';
import { useMoodScore } from '@/lib/mood';
import { recipeImage } from '@/lib/foodImages';

// ── Recipe-of-the-Day helpers ────────────────────────────────────────────
// Local fetch helper (mirrors the pattern used in community.tsx) so the
// Home page can hit the imports API without bringing in the heavier
// generated react-query client for these endpoints.
async function rodGetToken(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? '';
}
async function rodApi<T>(path: string, opts?: RequestInit): Promise<T> {
  const token = await rodGetToken();
  const res = await fetch(path, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(opts?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((err as { error?: string }).error ?? res.statusText);
  }
  return res.json() as Promise<T>;
}
// Stored recipe costs are captured in the app's base currency (INR) against the
// seeded price book. Convert into the user's display currency so a UAE user sees
// AED, not ₹ — mirrors the planner's conversion so the two surfaces agree.
const ROD_INR_PER: Record<string, number> = { INR: 1, AED: 25.34, USD: 93 };
function rodToUserCurrency(val: number, from: string | null | undefined, to: string): number {
  const f = (from ?? 'INR').toUpperCase();
  if (f === to) return val;
  const inr = val * (ROD_INR_PER[f] ?? 1);
  return inr / (ROD_INR_PER[to] ?? 1);
}
function rodNum(v: unknown): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
}
// Day-of-year (UTC) — used to pick a deterministic recipe per calendar day.
function rodDayOfYear(d = new Date()): number {
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  const diff = d.getTime() - start;
  return Math.floor(diff / 86400000);
}

interface RodRow {
  id: string;
  name: string;
  servings: number | string;
  time_minutes: number;
  total_calories: number | string;
  total_protein: number | string | null;
  total_carbs: number | string | null;
  total_fat: number | string | null;
  total_fiber?: number | string | null;
  total_sodium?: number | string | null;
  gl?: number | string | null;
  total_cost: number | string | null;
  currency: string | null;
  is_favorite?: boolean;
}
interface RodIngredient {
  name: string;
  display_qty: string | null;
  grams: number | string;
}
interface RodDetail extends RodRow {
  ingredients: RodIngredient[];
}

function RecipeOfDayCard({ userCurrency }: { userCurrency: { code: string; symbol: string } }) {
  const qc = useQueryClient();
  const {
    data: list,
    isLoading: listLoading,
    isError: listError,
  } = useQuery<RodRow[]>({
    queryKey: ['home', 'imported-recipes'],
    queryFn: () => rodApi<RodRow[]>('/api/imports/recipes'),
    staleTime: 5 * 60 * 1000,
  });

  // Local-date key (yyyy-MM-dd). Re-evaluated on a per-minute tick so a
  // long-mounted session still rotates the pick at midnight.
  const [dayKey, setDayKey] = useState<string>(() => format(new Date(), 'yyyy-MM-dd'));
  useEffect(() => {
    const tick = () => {
      const k = format(new Date(), 'yyyy-MM-dd');
      setDayKey(prev => (prev === k ? prev : k));
    };
    const id = window.setInterval(tick, 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  // Deterministic daily pick — same recipe for the whole calendar day,
  // rotates to the next one tomorrow. Depends on dayKey so a session
  // that crosses midnight updates without a refresh.
  const picked = useMemo<RodRow | null>(() => {
    if (!list || list.length === 0) return null;
    const idx = rodDayOfYear(new Date(dayKey)) % list.length;
    return list[idx] ?? null;
  }, [list, dayKey]);

  const {
    data: detail,
    isLoading: detailLoading,
    isError: detailError,
  } = useQuery<RodDetail>({
    queryKey: ['home', 'imported-recipe', picked?.id],
    queryFn: () => rodApi<RodDetail>(`/api/imports/recipes/${picked!.id}`),
    enabled: !!picked?.id,
    staleTime: 5 * 60 * 1000,
  });

  const { toast } = useToast();
  const favMut = useMutation({
    mutationFn: async (next: boolean) => {
      if (!picked) return;
      await rodApi(`/api/imports/recipes/${picked.id}/favorite`, {
        method: 'PATCH',
        body: JSON.stringify({ is_favorite: next }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['home', 'imported-recipes'] });
      qc.invalidateQueries({ queryKey: ['home', 'imported-recipe', picked?.id] });
    },
    onError: () => {
      toast({ title: "Couldn't update favorite", description: 'Please try again.', variant: 'destructive' });
    },
  });

  // Health Score needs the household's primary member profile; Mood Score
  // comes from the shared mood endpoint (resolves the imported recipe id
  // server-side). Both mirror the community detail sheet.
  const { data: members } = useGetHouseholdMembers();
  const primaryMember = members && members.length > 0 ? members[0] : undefined;
  const { data: mood } = useMoodScore(picked?.id);

  const loading = listLoading || (!!picked && detailLoading);

  return (
    <div className="px-5 mt-2 mb-3">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-xs font-black uppercase tracking-wider">Recipe of the Day</h2>
        <span className="text-[10px] font-bold text-muted-foreground">
          {format(new Date(), 'EEE, MMM d')}
        </span>
      </div>

      {loading ? (
        <Skeleton className="h-56 w-full rounded-2xl" />
      ) : listError || (picked && detailError) ? (
        <button
          type="button"
          onClick={() => {
            qc.invalidateQueries({ queryKey: ['home', 'imported-recipes'] });
            if (picked?.id) qc.invalidateQueries({ queryKey: ['home', 'imported-recipe', picked.id] });
          }}
          className="block w-full bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] text-center active:scale-[0.98] transition-all duration-150"
        >
          <p className="text-xs font-bold mb-1">Could not load today's recipe</p>
          <p className="text-[11px] text-muted-foreground mb-2">
            Check your connection and try again.
          </p>
          <span className="inline-flex items-center justify-center h-8 px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold">
            Retry
          </span>
        </button>
      ) : !picked ? (
        <Link
          href="/app/import"
          className="block bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] text-center active:scale-[0.98] transition-all duration-150"
        >
          <p className="text-xs font-bold mb-1">No recipes yet</p>
          <p className="text-[11px] text-muted-foreground mb-2">
            Import your first recipe to see a fresh pick here every day.
          </p>
          <span className="inline-flex items-center justify-center h-8 px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold">
            Import a recipe
          </span>
        </Link>
      ) : (() => {
        const servings = Math.max(1, rodNum(detail?.servings ?? picked.servings));
        const kcalTotal = rodNum(detail?.total_calories ?? picked.total_calories);
        const protTotal = rodNum(detail?.total_protein ?? picked.total_protein);
        const carbTotal = rodNum(detail?.total_carbs ?? picked.total_carbs);
        const fatTotal  = rodNum(detail?.total_fat ?? picked.total_fat);
        const costTotal = rodNum(detail?.total_cost ?? picked.total_cost);
        const perPortion = (n: number) => Math.round(n / servings);
        const storedCur = detail?.currency ?? picked.currency ?? 'INR';
        const perPortionCost = rodToUserCurrency(costTotal / servings, storedCur, userCurrency.code);
        const sym = userCurrency.symbol;
        const fav = !!(detail?.is_favorite ?? picked.is_favorite);
        // Per-portion nutrition for the Health Score (mirrors the community
        // detail sheet). Imported recipes don't track fiber/sodium, and GL
        // falls back to the carbs/2 estimate when not persisted.
        const scoreNutrition: ScoreNutrition | null = kcalTotal > 0 ? {
          cal: kcalTotal / servings,
          protein: protTotal / servings,
          fiber: rodNum(detail?.total_fiber) / servings,
          sodium: rodNum(detail?.total_sodium) / servings,
          gl: detail?.gl != null ? rodNum(detail.gl) / servings : (carbTotal / servings) / 2,
        } : null;
        // Whole card opens the recipe in the community page's detail
        // view (the dialog auto-opens via ?recipe=<id> URL param).
        return (
          <>
          <Link href={`/app/community?recipe=${picked.id}`}>
            <div className="bg-card/90 rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] overflow-hidden cursor-pointer active:scale-[0.98] transition-all duration-150">
              {/* Header strip */}
              <div className="px-3 pt-2.5 pb-2 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-black leading-tight truncate">{picked.name}</p>
                  <div className="flex items-center gap-2 mt-0.5 text-[10px] text-muted-foreground font-semibold">
                    <span className="inline-flex items-center gap-0.5">
                      <Clock size={10} /> {picked.time_minutes || 0} min
                    </span>
                    <span>·</span>
                    <span>{servings} {servings === 1 ? 'portion' : 'portions'}</span>
                    <span className="ml-auto inline-flex items-center gap-0.5 text-secondary">
                      View recipe <ChevronRight size={11} />
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); favMut.mutate(!fav); }}
                  disabled={favMut.isPending}
                  aria-label={fav ? 'Remove from favorites' : 'Add to favorites'}
                  className={`w-8 h-8 rounded-full flex items-center justify-center border transition-colors ${
                    fav ? 'bg-rose-50 border-rose-200' : 'bg-card border-border'
                  }`}
                >
                  <Heart
                    size={16}
                    className={fav ? 'fill-rose-500 text-rose-500' : 'text-muted-foreground'}
                  />
                </button>
              </div>

              {/* Per-portion headline + cost */}
              <div className="px-3 grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-emerald-50 border border-emerald-100 px-2.5 py-1.5">
                  <p className="text-[8px] uppercase tracking-wider font-bold text-emerald-700/80">
                    Per portion
                  </p>
                  <p className="text-base font-black leading-none text-emerald-700">
                    {perPortion(kcalTotal).toLocaleString()}
                    <span className="text-[9px] font-bold ml-1">kcal</span>
                  </p>
                </div>
                <div className="rounded-xl bg-amber-50 border border-amber-100 px-2.5 py-1.5">
                  <p className="text-[8px] uppercase tracking-wider font-bold text-amber-700/80">
                    Cost / portion
                  </p>
                  <p className="text-base font-black leading-none text-amber-700">
                    {costTotal > 0
                      ? `${sym}${perPortionCost.toFixed(perPortionCost < 10 ? 2 : 1)}`
                      : '—'}
                  </p>
                </div>
              </div>

              {/* Macros per portion */}
              <div className="px-3 mt-2 pb-3 grid grid-cols-3 gap-1.5">
                {[
                  { label: 'Protein', v: perPortion(protTotal), color: 'bg-blue-500' },
                  { label: 'Carbs',   v: perPortion(carbTotal), color: 'bg-orange-500' },
                  { label: 'Fat',     v: perPortion(fatTotal),  color: 'bg-amber-400' },
                ].map(m => (
                  <div key={m.label} className="rounded-lg border border-border/40 px-1.5 py-1 text-center">
                    <div className="flex items-center justify-center gap-1">
                      <span className={`inline-block w-1.5 h-1.5 rounded-full ${m.color}`} />
                      <span className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                        {m.label}
                      </span>
                    </div>
                    <p className="text-[12px] font-black leading-tight">{m.v}<span className="text-[9px] font-bold text-muted-foreground">g</span></p>
                  </div>
                ))}
              </div>
            </div>
          </Link>
          {/* Compact score summary only — the full Health/Mood breakdown lives
              inside the recipe (tap the card → community detail view). */}
          {(() => {
            const healthScore = healthOverall(scoreNutrition, primaryMember);
            const moodScore = mood?.score ?? null;
            if (healthScore == null && moodScore == null) return null;
            return (
              <Link href={`/app/community?recipe=${picked.id}`}>
                <div className="mt-2 flex items-center gap-2">
                  {healthScore != null && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                      ❤️ Health {healthScore}/10
                    </span>
                  )}
                  {moodScore != null && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 border border-violet-200 px-2.5 py-1 text-[11px] font-bold text-violet-700">
                      🧠 Mood {moodScore}/10
                    </span>
                  )}
                  <span className="ml-auto inline-flex items-center gap-0.5 text-[10px] font-semibold text-secondary">
                    Details <ChevronRight size={11} />
                  </span>
                </div>
              </Link>
            );
          })()}
          </>
        );
      })()}
    </div>
  );
}

function readMealKcalMap(): Record<string, number> {
  try {
    const cached = localStorage.getItem('nn_mealKcalMap');
    return cached ? JSON.parse(cached) : {};
  } catch { return {}; }
}
// Library recipes store calories in a `nutrition` JSON, not a flat column.
// Mirror the planner's per-serving normalisation so the home summary agrees
// with the planner instead of falling back to 0. NOMINAL serving = 300g.
const HOME_NOMINAL_SERVING_G = 300;
function libKcalPerServing(nutrition: unknown): number {
  if (!nutrition || typeof nutrition !== 'object') return 0;
  const n = nutrition as Record<string, unknown>;
  const cal = Number(n.cal) || 0;
  if (cal <= 0) return 0;
  const per100 = Number(n.cal_per_100g) || 0;
  const totalGrams = Number(n.total_grams) || 0;
  let perServing: number;
  if (per100 > 0) perServing = per100 * (HOME_NOMINAL_SERVING_G / 100);
  else if (totalGrams > 0) perServing = (cal / totalGrams) * HOME_NOMINAL_SERVING_G;
  else perServing = cal / 4;
  return Math.round(Math.min(1500, Math.max(0, perServing)));
}

// A combined slot is stored as one comma/and/&/+-joined string (e.g.
// "Sultan Ibrahim Fish Fry, Rice, Sambar"). The planner resolves each
// component separately and sums them; the home summary must do the same or
// the slot shows 0 because no single recipe is named the whole composite.
const HOME_LEFTOVER_TAG = ' (Leftovers)';
function homeBaseMealName(name: string): string {
  return name.endsWith(HOME_LEFTOVER_TAG) ? name.slice(0, -HOME_LEFTOVER_TAG.length) : name;
}
function homeSplitComponents(name: string): string[] {
  return homeBaseMealName(name)
    .split(/\s+(?:and|&|\+)\s+|\s*,\s*/i)
    .map(s => s.trim())
    .filter(Boolean);
}
// Per-serving kcal for standalone mains/gravies/sides — mirror of the
// planner's SIDE_CATALOG so components like "Rice"/"Sambar" contribute their
// real calories instead of 0.
const HOME_SIDE_KCAL: Record<string, number> = {
  rice: 200, chapati: 120, parotta: 260, paratha: 220, idli: 120, dosa: 170,
  appam: 130, puttu: 200, semiya: 220, upma: 250, poori: 220, naan: 280,
  'jeera rice': 280, 'ghee rice': 340, payasam: 280, halwa: 320,
  sambar: 120, rasam: 60, salna: 160, dal: 150, 'dal tadka': 180,
  kuzhambu: 140, 'mor kuzhambu': 120, kadhi: 140, 'veg kurma': 200,
  'egg curry': 220, 'fish curry': 240, 'chicken curry': 280,
  poriyal: 110, thoran: 110, kootu: 140, avial: 160, 'cabbage poriyal': 90,
  'beans poriyal': 100, 'beetroot poriyal': 110, pickle: 30, papad: 50,
  curd: 80, 'buttermilk (1 glass)': 35, 'chai (1 cup)': 60, 'coffee (1 cup)': 40,
  banana: 90, apple: 80, 'coconut water': 45, 'fish fry': 240,
  'chilli chicken': 280, 'mutton fry': 320, 'egg roast': 200,
};

// ── Calorie ring ──────────────────────────────────────────────────────────
function CalorieRing({ value, goal }: { value: number; goal: number }) {
  const radius = 34;
  const stroke = 7;
  const circ = 2 * Math.PI * radius;
  const pct = Math.min(1, value / Math.max(1, goal));
  const dash = circ * pct;
  return (
    <div className="relative flex items-center justify-center" style={{ width: 84, height: 84 }}>
      <svg width={84} height={84} viewBox="0 0 84 84" className="-rotate-90">
        <circle cx={42} cy={42} r={radius} stroke="hsl(var(--muted))" strokeWidth={stroke} fill="none" />
        <circle
          cx={42}
          cy={42}
          r={radius}
          stroke="#16a34a"
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circ - dash}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[14px] font-black leading-none">{value}</span>
        <span className="text-[9px] text-muted-foreground font-semibold leading-tight">/{goal}</span>
        <span className="text-[8px] text-muted-foreground font-medium uppercase tracking-wider">kcal</span>
      </div>
    </div>
  );
}

// ── Sparkline (inline SVG) ────────────────────────────────────────────────
function Sparkline({ points, color = '#16a34a' }: { points: number[]; color?: string }) {
  if (points.length < 2) return null;
  const w = 220;
  const h = 56;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = Math.max(1, max - min);
  const step = w / (points.length - 1);
  const coords = points.map((p, i) => [i * step, h - ((p - min) / range) * (h - 8) - 4] as const);
  const linePath = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${w},${h} L0,${h} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-14" preserveAspectRatio="none">
      <defs>
        <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill="url(#sparkFill)" />
      <path d={linePath} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {coords.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i === coords.length - 1 ? 3 : 1.6} fill={color} />
      ))}
    </svg>
  );
}

// ── Macro pill ────────────────────────────────────────────────────────────
function MacroPill({ icon: Icon, label, value, color }: {
  icon: React.ElementType; label: string; value: string; color: string;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5">
      <div className={`w-7 h-7 rounded-full flex items-center justify-center ${color}`}>
        <Icon size={13} className="text-white" />
      </div>
      <span className="text-[10px] font-bold leading-none">{value}</span>
      <span className="text-[8px] text-muted-foreground uppercase tracking-wider leading-none">{label}</span>
    </div>
  );
}

// ── Stat tile ─────────────────────────────────────────────────────────────
function StatTile({ icon: Icon, value, label, color }: {
  icon: React.ElementType; value: React.ReactNode; label: string; color: string;
}) {
  return (
    <div className="bg-card/90 rounded-3xl py-3 px-2 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] flex flex-col items-center gap-1">
      <div className={`w-8 h-8 rounded-full flex items-center justify-center ${color}`}>
        <Icon size={14} className="text-white" />
      </div>
      <div className="text-lg font-black leading-none">{value}</div>
      <div className="text-[9px] text-muted-foreground font-semibold uppercase tracking-wider text-center leading-tight">
        {label}
      </div>
    </div>
  );
}

// ── Streak helper (derive from this-week meal-plan count) ─────────────────
function calcStreak(mealsPlannedThisWeek: number | undefined): number {
  if (!mealsPlannedThisWeek) return 0;
  // Up to 7 days of streak; cheap proxy until real streak math exists.
  return Math.min(7, Math.ceil(mealsPlannedThisWeek / 4));
}

// ── Level guide sheet ─────────────────────────────────────────────────────
type LevelGuideProps = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  stats: HomeStats | undefined;
  nextHint: string | null;
  currencySymbol: string;
};

const LEVEL_DEFS: { n: number; title: string; desc: string }[] = [
  { n: 1, title: 'Getting started',     desc: 'Welcome aboard! Just by using the app you’re Level 1.' },
  { n: 2, title: 'Stocked kitchen',     desc: 'Add at least 5 items to your kitchen so we can plan around what you have.' },
  { n: 3, title: 'Knows the prices',    desc: 'Scan a receipt or add 5 items to your price book.' },
  { n: 4, title: 'Weekly meal planner', desc: 'Plan a full 7-day week of meals.' },
  { n: 5, title: 'Budget master',       desc: 'Set a monthly grocery budget — unlocks auto meal-planning from your budget.' },
];

function LevelGuideSheet({ open, onOpenChange, stats, nextHint, currencySymbol }: LevelGuideProps) {
  const qc = useQueryClient();
  const level = stats?.level ?? 1;
  const updateProfile = useUpdateProfile({
    mutation: {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getGetHomeStatsQueryKey() });
        qc.invalidateQueries({ queryKey: getGetProfileQueryKey() });
      },
    },
  });

  const [budgetDraft, setBudgetDraft] = useState<string>(
    stats?.monthly_budget ? String(stats.monthly_budget) : ''
  );
  useEffect(() => {
    setBudgetDraft(stats?.monthly_budget ? String(stats.monthly_budget) : '');
  }, [stats?.monthly_budget, open]);

  const submitBudget = () => {
    const n = Number(budgetDraft);
    if (!Number.isFinite(n) || n <= 0) return;
    updateProfile.mutate({ data: { monthly_budget: n } });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="glass rounded-t-[28px] max-h-[88vh] overflow-y-auto">
        <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20" />
        <SheetHeader className="text-left">
          <SheetTitle className="flex items-center gap-2 text-lg">
            <Trophy size={18} className="text-emerald-600" />
            Your kitchen level
          </SheetTitle>
          <SheetDescription>
            Level up by using more of the app — each milestone unlocks the next.
          </SheetDescription>
        </SheetHeader>

        {/* Progress bar */}
        <div className="mt-4">
          <div className="flex items-center justify-between text-[11px] font-bold text-muted-foreground mb-1.5">
            <span>Level {level} of 5</span>
            {nextHint && <span className="text-emerald-700">Next step</span>}
          </div>
          <div className="h-2 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 to-green-600 transition-all"
              style={{ width: `${(level / 5) * 100}%` }}
            />
          </div>
          {nextHint && (
            <p className="mt-2 text-[12px] text-foreground/80 leading-snug" data-testid="text-next-hint">
              {nextHint}
            </p>
          )}
        </div>

        {/* Level checklist */}
        <ol className="mt-4 space-y-2.5">
          {LEVEL_DEFS.map(({ n, title, desc }) => {
            const reached = level >= n;
            const isCurrent = level + 1 === n;
            return (
              <li
                key={n}
                className={`flex gap-3 rounded-2xl p-3 border ${
                  reached
                    ? 'bg-emerald-50 border-emerald-200'
                    : isCurrent
                    ? 'bg-card border-emerald-300 ring-1 ring-emerald-200'
                    : 'bg-muted/40 border-border/50'
                }`}
                data-testid={`row-level-${n}`}
              >
                <div
                  className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center font-black text-[12px] ${
                    reached
                      ? 'bg-emerald-600 text-white'
                      : 'bg-card border border-border text-muted-foreground'
                  }`}
                >
                  {reached ? <Check size={14} /> : n}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[13px] font-bold leading-tight">{title}</p>
                    {!reached && !isCurrent && <Lock size={11} className="text-muted-foreground" />}
                  </div>
                  <p className="text-[11.5px] text-muted-foreground leading-snug mt-0.5">{desc}</p>
                </div>
              </li>
            );
          })}
        </ol>

        {/* Budget setter — shown once L4 is reached so the user can unlock L5 */}
        {level >= 4 && (
          <div className="mt-4 rounded-2xl border border-emerald-300 bg-emerald-50/60 p-3">
            <div className="flex items-center gap-2 mb-1.5">
              <Sparkles size={14} className="text-emerald-700" />
              <p className="text-[12px] font-bold text-emerald-800">
                {stats?.budget_set ? 'Your monthly grocery budget' : 'Unlock Level 5'}
              </p>
            </div>
            <p className="text-[11px] text-muted-foreground mb-2 leading-snug">
              {stats?.budget_set
                ? 'Update your budget any time — auto meal-planning uses this number.'
                : 'Set a monthly grocery budget so NestNutrin can auto-plan meals that fit.'}
            </p>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 bg-card border border-border rounded-xl px-2 h-9 flex-1">
                <span className="text-[12px] font-semibold text-muted-foreground">{currencySymbol}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={100}
                  value={budgetDraft}
                  onChange={(e) => setBudgetDraft(e.target.value)}
                  placeholder="e.g. 8000"
                  className="flex-1 bg-transparent outline-none text-[13px] font-semibold tabular-nums"
                  data-testid="input-monthly-budget"
                />
              </div>
              <Button
                type="button"
                size="sm"
                onClick={submitBudget}
                disabled={updateProfile.isPending || !budgetDraft || Number(budgetDraft) <= 0}
                data-testid="button-save-budget"
              >
                {updateProfile.isPending ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default function Home() {
  const { data: profile, isLoading: profileLoading } = useGetProfile();
  const { data: stats, isLoading: statsLoading } = useGetHomeStats();
  // Cart badge — count of unpurchased "to buy" items in the latest cart.
  const { data: provisionLists } = useGetProvisionLists();
  const cartCount = (provisionLists?.[0]?.items ?? []).filter(
    i => i.qty_to_buy > 0 && !i.purchased,
  ).length;
  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const { data: todayPlans, isLoading: plansLoading } = useGetMealPlans({ from: todayStr, to: todayStr });
  const todayPlan: MealPlan | undefined = todayPlans?.[0];

  // Calorie sources for the day summary. The static MEAL_DB/SNACK_DB cover
  // built-in dishes; imported (AI) and library recipes don't live there, so we
  // resolve them here — otherwise their slots show 0 kcal even though the
  // planner (which has the same waterfall) shows the real value.
  const { data: importedForKcal } = useQuery<RodRow[]>({
    queryKey: ['imported-recipes'],
    queryFn: () => rodApi<RodRow[]>('/api/imports/recipes'),
    refetchOnWindowFocus: false,
  });
  const { data: libRecipes } = useGetRecipes({});
  const resolveMealKcal = useMemo(() => (name: string): number => {
    if (!name) return 0;
    const kcalMap = readMealKcalMap();
    // Resolve a single dish (no commas) through the same waterfall the planner
    // uses: built-in DBs → imported (AI) recipe → library recipe → side
    // catalog → planner's localStorage cache.
    const lookupOne = (base: string): number => {
      if (!base) return 0;
      const db = MEAL_DB.find(m => m.name === base);
      if (db) return db.kcal;
      const snack = Object.values(SNACK_DB).flat().find(s => s.name === base);
      if (snack) return snack.kcal;
      const key = base.toLowerCase().trim();
      const imp = (importedForKcal ?? []).find(r => r?.name?.toLowerCase().trim() === key);
      if (imp) {
        const servings = Number(imp.servings) || 1;
        const total = Number(imp.total_calories) || 0;
        if (servings > 0 && total > 0) return Math.round(total / servings);
      }
      const lib = (libRecipes ?? []).find(
        r => (r as unknown as { name?: string })?.name?.toLowerCase().trim() === key,
      );
      const libK = lib ? libKcalPerServing((lib as unknown as { nutrition?: unknown }).nutrition) : 0;
      if (libK > 0) return libK;
      const cached = kcalMap[base];
      if (cached && cached > 0) return cached;
      const side = HOME_SIDE_KCAL[key];
      if (side) return side;
      return 0;
    };
    // Primary: whole-slot lookup (combined recipes saved as one row).
    const whole = lookupOne(homeBaseMealName(name));
    if (whole > 0) return whole;
    // Fallback: sum each comma/and/&/+-joined component.
    const parts = homeSplitComponents(name);
    if (parts.length <= 1) return kcalMap[name] ?? 0;
    return parts.reduce((s, p) => s + lookupOne(homeBaseMealName(p)), 0);
  }, [importedForKcal, libRecipes]);

  // Household calorie context — mirrors the planner so Home scales each meal's
  // portion to the family's real per-person calorie target instead of showing
  // the raw per-serving base value (which made Home undercount vs the planner).
  const { data: householdMembers } = useGetHouseholdMembers();
  const { familyTdee, householdSize } = useMemo(() => {
    const list = householdMembers ?? [];
    if (list.length === 0) return { familyTdee: 0, householdSize: 1 };
    const total = list.reduce(
      (s, m) => s + calculateTDEE(m as Parameters<typeof calculateTDEE>[0]),
      0,
    );
    return { familyTdee: total, householdSize: list.length };
  }, [householdMembers]);
  // Per-slot calorie split — read from the same localStorage key the planner
  // writes, so a user's custom split keeps Home and Planner in sync.
  const mealSplitPct = useMemo<Record<'Breakfast' | 'Lunch' | 'Snack' | 'Dinner', number>>(() => {
    try {
      const cached = localStorage.getItem('nn_mealSplitPct');
      if (cached) {
        const raw = JSON.parse(cached) as Partial<Record<'Breakfast' | 'Lunch' | 'Snack' | 'Dinner', number>>;
        const keys = ['Breakfast', 'Lunch', 'Snack', 'Dinner'] as const;
        const sum = keys.reduce((s, k) => s + (raw[k] ?? 0), 0);
        if (sum === 100) return raw as Record<'Breakfast' | 'Lunch' | 'Snack' | 'Dinner', number>;
      }
    } catch { /* ignore */ }
    return { Breakfast: 25, Lunch: 35, Snack: 10, Dinner: 30 };
  }, []);

  const [isAdmin, setIsAdmin] = useState(false);
  const [analyzerOpen, setAnalyzerOpen] = useState(false);

  // Barcode scanning → shared ingredient library.
  const [scanOpen, setScanOpen] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanResult, setScanResult] = useState<BarcodeResult | null>(null);
  const [moodCalcOpen, setMoodCalcOpen] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scannedCode, setScannedCode] = useState<string | null>(null);

  const handleScanned = async (code: string) => {
    setScanOpen(false);
    setScannedCode(code);
    setScanResult(null);
    setScanError(null);
    setScanLoading(true);
    setResultOpen(true);
    try {
      setScanResult(await lookupBarcode(code));
    } catch (e) {
      setScanError(e instanceof Error ? e.message : 'Lookup failed');
    } finally {
      setScanLoading(false);
    }
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsAdmin(session?.user?.app_metadata?.['role'] === 'admin');
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      setIsAdmin(session?.user?.app_metadata?.['role'] === 'admin');
    });
    return () => subscription.unsubscribe();
  }, []);

  const greeting = 'Hi';

  const meals = useMemo(() => {
    // Per-meal portion factor — same formula as the planner: scale a dish
    // toward the per-person calorie target for its slot (+10% cook buffer,
    // capped 3×). Light dishes scale up, calorie-dense ones scale down.
    const splitFactor = (mealType: 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner', mealKcal: number): number => {
      if (mealKcal <= 0 || familyTdee <= 0) return 1;
      const avgTarget = (familyTdee / Math.max(1, householdSize)) * (mealSplitPct[mealType] / 100);
      if (avgTarget <= 0) return 1;
      return Math.min((avgTarget * 1.1) / mealKcal, 3);
    };
    return (([
      { type: 'Breakfast', value: todayPlan?.breakfast },
      { type: 'Lunch',     value: todayPlan?.lunch },
      { type: 'Snack',     value: todayPlan?.snack },
      { type: 'Dinner',    value: todayPlan?.dinner },
    ] as const).filter(m => !!m.value)).map(m => {
      const base = resolveMealKcal(m.value!);
      return { ...m, kcal: Math.round(base * splitFactor(m.type, base)) };
    });
  }, [todayPlan, resolveMealKcal, familyTdee, householdSize, mealSplitPct]);
  const totalKcal = meals.reduce((s, m) => s + m.kcal, 0);
  // Per-person daily goal = household TDEE ÷ members (matches the planner's
  // per-person target). Falls back to 2000 before members load.
  const calorieGoal = familyTdee > 0 ? Math.round(familyTdee / Math.max(1, householdSize)) : 2000;

  const streak = calcStreak(stats?.meals_planned_this_week);

  // Real 5-level system — values come from /home/stats.
  const level = stats?.level ?? 1;
  const nextHint = stats?.next_level_hint ?? null;
  const [levelOpen, setLevelOpen] = useState(false);

  // Sparkline placeholder series — uses any available signal so it animates
  // when real data exists, else a flat illustrative line.
  const spendSeries = useMemo<number[]>(() => {
    const base = stats?.kitchen_items_count ?? 0;
    if (base > 0) {
      return [base * 0.9, base * 1.05, base * 0.95, base * 1.15, base * 1.0, base * 1.2, base * 1.1];
    }
    return [120, 132, 110, 145, 128, 150, 138];
  }, [stats?.kitchen_items_count]);
  const country = profileCountry(profile);
  const currency = currencyForCountry(country);
  const avgSpend = Math.round(spendSeries.reduce((a, b) => a + b, 0) / spendSeries.length);
  const { picks: uaePicks } = usePreferredProviders();

  const partnersBlurb = useMemo(() => {
    const isUAE = country === 'United Arab Emirates' || country === 'UAE';
    // UAE users see the two partners they actually picked (e.g. Talabat &
    // Noon), not the legacy hardcoded Noon/InstaShop pair.
    const names = isUAE
      ? uaePicks.map(p => getProviderMeta(p).label)
      : availableStores(country).map(s => STORE_LABEL[s]);
    if (names.length === 0) return 'partner stores';
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]} & ${names[1]}`;
    return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
  }, [country, uaePicks]);

  return (
    <div className="flex flex-col bg-gradient-to-b from-emerald-50/40 via-background to-background pt-[env(safe-area-inset-top)]">
      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className="px-5 pt-4 pb-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-muted-foreground tracking-wide">
              {format(new Date(), 'EEEE, d MMM')}
            </p>
            <h1 className="large-title text-foreground leading-tight mt-0.5 whitespace-nowrap truncate">
              {greeting},{' '}
              {profileLoading ? (
                <Skeleton className="h-5 w-20 inline-block align-middle" />
              ) : (
                <>{profile?.name?.split(' ')[0] || 'Chef'}!</>
              )}{' '}
              <span className="inline-block">👋</span>
            </h1>
            <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
              {(profile as unknown as { member_id?: string })?.member_id && (
                <span className="inline-flex items-center gap-1 bg-card border border-secondary/20 rounded-full px-2 py-0.5 text-[9px] font-bold text-secondary tracking-widest font-mono">
                  <BadgeCheck size={10} className="text-secondary" />
                  {(profile as unknown as { member_id: string }).member_id}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {/* Cart — jump to the My Cart sheet on the Planner */}
            <Link href="/app/planner?tab=cart">
              <div className="relative h-9 w-9 rounded-full bg-card shadow-sm border border-border/60 flex items-center justify-center hover-elevate active-elevate-2">
                <ShoppingCart size={16} className="text-secondary" />
                {cartCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-secondary text-white text-[9px] font-black flex items-center justify-center">
                    {cartCount > 99 ? '99+' : cartCount}
                  </span>
                )}
              </div>
            </Link>
            {/* Lv pill — tap to open level guide */}
            <button
              type="button"
              onClick={() => setLevelOpen(true)}
              className="flex items-center gap-1.5 bg-card rounded-2xl px-2 py-1 shadow-sm border border-border/60 hover-elevate active-elevate-2"
              data-testid="button-level-pill"
              aria-label={`Level ${level}. Tap for details.`}
            >
              <div className="relative w-6 h-6 rounded-full bg-gradient-to-br from-emerald-500 to-green-700 flex items-center justify-center">
                <ShieldCheck size={12} className="text-white" />
              </div>
              <div className="flex flex-col leading-none items-start">
                <span className="text-[10px] font-black text-emerald-700">Lv. {level}</span>
                <span className="text-[8px] text-muted-foreground font-semibold">
                  {level === 5 ? 'MAX' : `${level}/5`}
                </span>
              </div>
            </button>
            {isAdmin && (
              <Link href="/app/admin">
                <div className="h-9 w-9 rounded-full bg-amber-500 shadow flex items-center justify-center">
                  <ShieldCheck size={16} className="text-white" />
                </div>
              </Link>
            )}
            <Link href="/app/profile">
              <Avatar className="h-10 w-10 border-2 border-white shadow ring-1 ring-secondary/20">
                <AvatarFallback className="bg-secondary text-white font-bold text-base">
                  {profile?.name?.charAt(0) || 'K'}
                </AvatarFallback>
              </Avatar>
            </Link>
          </div>
        </div>

      </div>

      {/* ── Activation onboarding (new users only; auto-hides) ──────── */}
      <GetStarted
        hasMembers={(householdMembers?.length ?? 0) > 0}
        hasTodayPlan={!!(todayPlan?.breakfast || todayPlan?.lunch || todayPlan?.dinner || todayPlan?.snack)}
        hasShoppingList={(provisionLists?.length ?? 0) > 0}
        loading={profileLoading || plansLoading}
      />

      {/* ── Two-up action grid ─────────────────────────────────────── */}
      <div className="px-5 mt-1.5 grid grid-cols-2 gap-2">
        <button
          onClick={() => setAnalyzerOpen(true)}
          className="rounded-2xl overflow-hidden bg-gradient-to-br from-emerald-600 to-green-700 shadow-md active:scale-[0.98] transition-transform text-left p-2.5"
        >
          <div className="bg-white/15 backdrop-blur-md border border-white/20 rounded-lg w-7 h-7 flex items-center justify-center mb-1">
            <Camera size={15} className="text-white" />
          </div>
          <p className="font-bold text-white text-xs leading-tight">Snap &amp; Analyze</p>
          <p className="text-white/75 text-[9px] leading-tight">
            Photo se meal nutrition
          </p>
        </button>

        <Link
          href="/app/receipts"
          aria-label="Open SpendLens"
          className="w-full h-full rounded-2xl overflow-hidden bg-gradient-to-br from-emerald-700 to-green-800 shadow-md active:scale-[0.98] transition-transform text-left p-2.5 block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <div className="bg-white/15 backdrop-blur-md border border-white/20 rounded-lg w-7 h-7 flex items-center justify-center mb-1">
            <Wallet size={15} className="text-white" />
          </div>
          <p className="font-bold text-white text-xs leading-tight">SpendLens</p>
          <p className="text-white/75 text-[9px] leading-tight">
            Household spending tracker
          </p>
        </Link>

        <button
          onClick={() => setScanOpen(true)}
          aria-label="Scan a product barcode"
          className="col-span-2 rounded-2xl overflow-hidden bg-gradient-to-br from-violet-400 to-purple-500 shadow-md active:scale-[0.98] transition-transform text-left p-2.5 flex items-center gap-2.5"
        >
          <div className="bg-white/15 backdrop-blur-md border border-white/20 rounded-lg w-9 h-9 flex items-center justify-center flex-shrink-0">
            <ScanLine size={18} className="text-white" />
          </div>
          <div className="min-w-0">
            <p className="font-bold text-white text-xs leading-tight">Scan Barcode</p>
            <p className="text-white/75 text-[9px] leading-tight">
              Add to the shared ingredient library
            </p>
          </div>
        </button>
      </div>

      {/* ── Mood Score calculator ──────────────────────────────────── */}
      <div className="px-5 mt-1.5">
        <button
          onClick={() => setMoodCalcOpen(true)}
          className="w-full bg-[#E6E6FA] rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] px-3 py-2.5 flex items-center gap-2.5 text-left active:scale-[0.98] transition-all duration-150"
        >
          <span className="w-9 h-9 rounded-full bg-secondary/15 flex items-center justify-center flex-shrink-0 text-base">🧮</span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-xs leading-tight">Mood Score calculator</span>
            <span className="block text-[10px] text-muted-foreground leading-tight">Check any meal's mood-support nutrients</span>
          </span>
          <ChevronRight size={14} className="text-muted-foreground flex-shrink-0" />
        </button>
      </div>

      {/* ── Nutrition Pulse ────────────────────────────────────────── */}
      <div className="px-5 mt-1.5">
        <Link
          href="/app/nutrition-pulse"
          aria-label="Open Nutrition Pulse"
          className="w-full bg-[#D4EDBC] rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] px-3 py-2.5 flex items-center gap-2.5 text-left active:scale-[0.98] transition-all duration-150 block"
        >
          <span className="w-9 h-9 rounded-full bg-[#E65100]/15 flex items-center justify-center flex-shrink-0 text-base">💓</span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-xs leading-tight">Nutrition Pulse</span>
            <span className="block text-[10px] text-muted-foreground leading-tight">Family micronutrients from your receipts</span>
          </span>
          <ChevronRight size={14} className="text-muted-foreground flex-shrink-0" />
        </Link>
      </div>

      {/* ── Smart Shopping (below Nutrition Pulse) ─────────────────── */}
      <div className="px-5 mt-1.5">
        <Link href="/app/shop">
          <div className="bg-card/90 rounded-3xl p-2.5 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] flex items-center gap-3 cursor-pointer active:scale-[0.98] transition-all duration-150">
            <div className="w-9 h-9 rounded-full bg-orange-500 flex items-center justify-center flex-shrink-0">
              <ShoppingBag size={16} className="text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-xs leading-tight">Smart Shopping</p>
              <p className="text-[10px] text-muted-foreground truncate">Restock from {partnersBlurb} in 2 taps</p>
            </div>
            <ChevronRight size={14} className="text-muted-foreground flex-shrink-0" />
          </div>
        </Link>
      </div>

      {/* ── Today's Summary ────────────────────────────────────────── */}
      <div className="px-5 mt-1.5">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-xs font-black uppercase tracking-wider">Today's Summary</h2>
          <Link href="/app/planner" className="text-[10px] font-bold text-secondary flex items-center gap-0.5">
            Full Week <ChevronRight size={11} />
          </Link>
        </div>
        {plansLoading ? (
          <Skeleton className="h-28 w-full rounded-2xl" />
        ) : (
          <div className="bg-card/90 rounded-3xl p-2.5 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)]">
            <div className="flex items-center gap-3">
              <CalorieRing value={totalKcal} goal={calorieGoal} />
              <div className="flex-1 grid grid-cols-3 gap-1">
                <MacroPill icon={Drumstick} label="Protein" value={`${Math.round(totalKcal * 0.20 / 4)}g`} color="bg-blue-500" />
                <MacroPill icon={Wheat}     label="Carbs"   value={`${Math.round(totalKcal * 0.55 / 4)}g`} color="bg-orange-500" />
                <MacroPill icon={Droplet}   label="Fat"     value={`${Math.round(totalKcal * 0.25 / 9)}g`} color="bg-amber-400" />
              </div>
            </div>
            {meals.length === 0 ? (
              <Link
                href="/app/planner"
                className="mt-2 flex items-center justify-center gap-1.5 h-8 rounded-xl bg-emerald-600 text-white text-xs font-bold active:scale-[0.97] transition-transform"
              >
                Plan your meals
              </Link>
            ) : (
              <div className="mt-2 space-y-1.5">
                {meals.map(m => (
                  <div key={m.type} className="flex items-center gap-2">
                    <div className="w-10 h-10 rounded-lg overflow-hidden flex-shrink-0 shadow-sm">
                      <img
                        src={recipeImage(m.value ?? '')}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex items-baseline gap-1.5">
                      <span className="text-[8px] text-muted-foreground font-bold uppercase tracking-wider flex-shrink-0">
                        {m.type.slice(0, 3)}
                      </span>
                      <p className="text-[11px] font-semibold truncate leading-tight">{m.value}</p>
                    </div>
                    <span className="text-[10px] font-bold text-emerald-700 tabular-nums flex-shrink-0">
                      {m.kcal}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Recipe of the Day ─────────────────────────────────────────
          Picks one of the user's imported recipes per calendar day and
          shows per-portion kcal, cost, and macros. Tap the card to
          open the full recipe in the community page. */}
      <RecipeOfDayCard userCurrency={currency} />

      <MealAnalyzerSheet open={analyzerOpen} onClose={() => setAnalyzerOpen(false)} />

      <Sheet open={moodCalcOpen} onOpenChange={setMoodCalcOpen}>
        <SheetContent side="bottom" className="h-[100dvh] p-0 gap-0 flex flex-col">
          <SheetHeader className="px-5 pt-5 pb-3 border-b border-border text-left space-y-0.5">
            <SheetTitle className="flex items-center gap-2 text-base">
              <span className="text-secondary">🧮</span> Mood Score calculator
            </SheetTitle>
            <SheetDescription className="text-xs">
              Check any meal's mood-support nutrients
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[calc(var(--sab,env(safe-area-inset-bottom))+24px)]">
            <Suspense fallback={<p className="text-sm text-muted-foreground py-6 text-center">Loading calculator…</p>}>
              {moodCalcOpen && <MoodScoreStudio />}
            </Suspense>
          </div>
        </SheetContent>
      </Sheet>

      <BarcodeScanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onScan={(code) => void handleScanned(code)}
      />
      <BarcodeResultSheet
        open={resultOpen}
        onClose={() => setResultOpen(false)}
        loading={scanLoading}
        result={scanResult}
        error={scanError}
        scannedCode={scannedCode}
      />

      <LevelGuideSheet
        open={levelOpen}
        onOpenChange={setLevelOpen}
        stats={stats}
        nextHint={nextHint}
        currencySymbol={currency.symbol}
      />
    </div>
  );
}
