import React, { useState, useEffect, useMemo } from 'react';
import { useGetHomeStats, useGetProfile, useGetMealPlans } from '@workspace/api-client-react';
import type { MealPlan } from '@workspace/api-client-react';
import { format } from 'date-fns';
import {
  Search, Flame, ShieldCheck, Camera, BadgeCheck, ShoppingBag, Wallet,
  TrendingUp, Trophy, Drumstick, Wheat, Droplet, ChevronRight,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Link } from 'wouter';
import { Skeleton } from '@/components/ui/skeleton';
import { MEAL_DB, SNACK_DB } from '@/lib/mealDB';
import { supabase } from '@/lib/supabase';
import { availableStores, currencyForCountry, profileCountry } from '@/lib/region';
import { STORE_LABEL } from '@/pages/shopping';
import MealAnalyzerSheet from '@/components/MealAnalyzerSheet';

const MEAL_EMOJIS: Record<string, string> = {
  Breakfast: '🌅',
  Lunch: '🍱',
  Snack: '🫙',
  Dinner: '🌙',
};

const COURSE_THUMB: Record<string, string> = {
  Breakfast: '🥞',
  Lunch: '🍛',
  Dinner: '🍲',
  Snack: '🍪',
};

const TRENDING_CHIPS = [
  'High-Protein Meals', 'Under 400 kcal', 'Weeknight Dinners', 'Budget Eats',
];

function getMealKcal(name: string): number {
  const db = MEAL_DB.find(m => m.name === name);
  if (db) return db.kcal;
  const snack = Object.values(SNACK_DB).flat().find(s => s.name === name);
  return snack?.kcal ?? 0;
}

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
    <div className="bg-white rounded-2xl py-3 px-2 shadow-sm border border-border/40 flex flex-col items-center gap-1">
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

export default function Home() {
  const { data: profile, isLoading: profileLoading } = useGetProfile();
  const { data: stats, isLoading: statsLoading } = useGetHomeStats();
  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const { data: todayPlans, isLoading: plansLoading } = useGetMealPlans({ from: todayStr, to: todayStr });
  const todayPlan: MealPlan | undefined = todayPlans?.[0];

  const [search, setSearch] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [analyzerOpen, setAnalyzerOpen] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsAdmin(session?.user?.app_metadata?.['role'] === 'admin');
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      setIsAdmin(session?.user?.app_metadata?.['role'] === 'admin');
    });
    return () => subscription.unsubscribe();
  }, []);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good Morning' : hour < 18 ? 'Good Afternoon' : 'Good Evening';

  const meals = useMemo(() => ([
    { type: 'Breakfast', value: todayPlan?.breakfast },
    { type: 'Lunch',     value: todayPlan?.lunch },
    { type: 'Snack',     value: todayPlan?.snack },
    { type: 'Dinner',    value: todayPlan?.dinner },
  ] as const).filter(m => !!m.value), [todayPlan]);
  const totalKcal = meals.reduce((s, m) => s + getMealKcal(m.value!), 0);
  const calorieGoal = 2000;

  const streak = calcStreak(stats?.meals_planned_this_week);
  // Level / XP are placeholder gamification until a real system lands.
  const xp = ((stats?.saved_recipes_count ?? 0) * 40) + ((stats?.meals_planned_this_week ?? 0) * 30);
  const level = Math.max(1, Math.floor(xp / 500) + 1);
  const xpInLevel = xp % 500;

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

  const partnersBlurb = useMemo(() => {
    const stores = availableStores(country);
    const names = stores.map(s => STORE_LABEL[s]);
    if (names.length === 0) return 'partner stores';
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]} & ${names[1]}`;
    return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
  }, [country]);

  return (
    <div className="flex flex-col min-h-full pb-24 bg-gradient-to-b from-emerald-50/40 via-background to-background">
      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className="px-5 pt-10 pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-muted-foreground tracking-wide">
              {format(new Date(), 'EEEE, d MMM')}
            </p>
            <h1 className="text-[22px] font-black text-foreground leading-tight mt-0.5">
              {greeting},{' '}
              {profileLoading ? (
                <Skeleton className="h-6 w-20 inline-block align-middle" />
              ) : (
                <>{profile?.name?.split(' ')[0] || 'Chef'}!</>
              )}{' '}
              <span className="inline-block">👋</span>
            </h1>
            <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
              {streak > 0 && (
                <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-700 rounded-full px-2 py-0.5 text-[10px] font-bold border border-amber-200">
                  <Flame size={10} className="text-amber-600" />
                  STREAK · {String(streak).padStart(2, '0')}
                </span>
              )}
              {(profile as unknown as { member_id?: string })?.member_id && (
                <span className="inline-flex items-center gap-1 bg-white border border-secondary/20 rounded-full px-2 py-0.5 text-[9px] font-bold text-secondary tracking-widest font-mono">
                  <BadgeCheck size={10} className="text-secondary" />
                  {(profile as unknown as { member_id: string }).member_id}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {/* Lv / XP pill */}
            <div className="flex items-center gap-1.5 bg-white rounded-2xl px-2 py-1 shadow-sm border border-border/60">
              <div className="relative w-6 h-6 rounded-full bg-gradient-to-br from-emerald-500 to-green-700 flex items-center justify-center">
                <ShieldCheck size={12} className="text-white" />
              </div>
              <div className="flex flex-col leading-none">
                <span className="text-[10px] font-black text-emerald-700">Lv. {level}</span>
                <span className="text-[8px] text-muted-foreground tabular-nums font-semibold">
                  {xpInLevel}/500 XP
                </span>
              </div>
            </div>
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

        {/* Search */}
        <div className="relative mt-3">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search recipes, ingredients..."
            className="w-full pl-10 h-10 rounded-full border-border/60 shadow-sm bg-white focus-visible:ring-secondary text-sm"
          />
        </div>

        {/* Trending chips */}
        <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto scrollbar-none -mx-1 px-1">
          <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex-shrink-0">
            Trending:
          </span>
          {TRENDING_CHIPS.map(c => (
            <button
              key={c}
              onClick={() => setSearch(c)}
              className="flex-shrink-0 text-[10px] font-semibold text-secondary bg-secondary/10 hover:bg-secondary/20 rounded-full px-2.5 py-1 transition-colors"
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {/* ── Two-up action grid ─────────────────────────────────────── */}
      <div className="px-5 mt-1 grid grid-cols-2 gap-2.5">
        <button
          onClick={() => setAnalyzerOpen(true)}
          className="rounded-2xl overflow-hidden bg-gradient-to-br from-emerald-600 to-green-700 shadow-md active:scale-[0.98] transition-transform text-left p-3"
        >
          <div className="bg-white/20 rounded-xl w-9 h-9 flex items-center justify-center mb-2">
            <Camera size={18} className="text-white" />
          </div>
          <p className="font-bold text-white text-sm leading-tight">Snap &amp; Analyze</p>
          <p className="text-white/75 text-[10px] mt-0.5 leading-tight">
            Photo se meal nutrition instantly
          </p>
        </button>

        <Link
          href="/app/receipts"
          aria-label="Open Spending Tracker"
          className="w-full h-full rounded-2xl overflow-hidden bg-gradient-to-br from-emerald-700 to-green-800 shadow-md active:scale-[0.98] transition-transform text-left p-3 block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <div className="bg-white/20 rounded-xl w-9 h-9 flex items-center justify-center mb-2">
            <Wallet size={18} className="text-white" />
          </div>
          <p className="font-bold text-white text-sm leading-tight">Spending Tracker</p>
          <p className="text-white/75 text-[10px] mt-0.5 leading-tight">
            Grocery spending tracker
          </p>
        </Link>
      </div>

      {/* ── SpendLens mini chart ───────────────────────────────────── */}
      <div className="px-5 mt-3">
        <Link href="/app/receipts">
          <div className="bg-gradient-to-br from-amber-50 to-orange-50 border border-amber-200/60 rounded-2xl p-3 shadow-sm active:scale-[0.99] transition-transform cursor-pointer">
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-1.5">
                <div className="w-6 h-6 rounded-lg bg-amber-500 flex items-center justify-center">
                  <TrendingUp size={12} className="text-white" />
                </div>
                <span className="text-xs font-black text-amber-900">SpendLens</span>
              </div>
              <ChevronRight size={14} className="text-amber-700" />
            </div>
            <Sparkline points={spendSeries} color="#d97706" />
            <p className="text-[10px] text-amber-800 font-semibold mt-0.5">
              Avg {currency.symbol}{avgSpend}/month
            </p>
          </div>
        </Link>
      </div>

      {/* ── Today's Summary ────────────────────────────────────────── */}
      <div className="px-5 mt-3">
        <div className="flex items-center justify-between mb-1.5">
          <h2 className="text-xs font-black uppercase tracking-wider">Today's Summary</h2>
          <Link href="/app/planner" className="text-[10px] font-bold text-secondary flex items-center gap-0.5">
            Full Week <ChevronRight size={11} />
          </Link>
        </div>
        {plansLoading ? (
          <Skeleton className="h-32 w-full rounded-2xl" />
        ) : (
          <div className="bg-white rounded-2xl p-3 shadow-sm border border-border/40">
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
                className="mt-3 flex items-center justify-center gap-1.5 h-9 rounded-xl bg-emerald-600 text-white text-xs font-bold"
              >
                Plan your meals
              </Link>
            ) : (
              <div className="mt-3 space-y-1.5">
                {meals.slice(0, 3).map(m => (
                  <div key={m.type} className="flex items-center gap-2">
                    <span className="text-sm">{MEAL_EMOJIS[m.type]}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[9px] text-muted-foreground font-bold uppercase tracking-wider leading-none">
                        {m.type}
                      </p>
                      <p className="text-xs font-semibold truncate leading-tight mt-0.5">{m.value}</p>
                    </div>
                    <span className="text-[10px] font-bold text-emerald-700 tabular-nums flex-shrink-0">
                      {getMealKcal(m.value!)} kcal
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Quick Overview ────────────────────────────────────────── */}
      <div className="px-5 mt-3">
        <h2 className="text-xs font-black uppercase tracking-wider mb-1.5">Quick Overview</h2>
        <div className="grid grid-cols-3 gap-2">
          <StatTile
            icon={ShoppingBag}
            color="bg-emerald-600"
            value={statsLoading ? <Skeleton className="h-5 w-6" /> : (stats?.kitchen_items_count ?? 0)}
            label="Kitchen Items"
          />
          <StatTile
            icon={Trophy}
            color="bg-amber-500"
            value={statsLoading ? <Skeleton className="h-5 w-6" /> : (stats?.meals_planned_this_week ?? 0)}
            label="Meals Planned"
          />
          <StatTile
            icon={BadgeCheck}
            color="bg-secondary"
            value={statsLoading ? <Skeleton className="h-5 w-6" /> : (stats?.saved_recipes_count ?? 0)}
            label="Recipes Saved"
          />
        </div>
      </div>

      {/* ── Smart Shopping + Household Expenses (compact) ───────────── */}
      <div className="px-5 mt-3 grid grid-cols-2 gap-2">
        <Link href="/app/shop">
          <div className="bg-white rounded-2xl p-2.5 shadow-sm border border-border/40 flex items-center gap-2 cursor-pointer active:scale-[0.98] transition-transform">
            <div className="w-8 h-8 rounded-full bg-orange-500 flex items-center justify-center flex-shrink-0">
              <ShoppingBag size={14} className="text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-[11px] leading-tight">Smart Shopping</p>
              <p className="text-[9px] text-muted-foreground truncate">via {partnersBlurb}</p>
            </div>
          </div>
        </Link>
        <Link href="/app/expenses">
          <div className="bg-white rounded-2xl p-2.5 shadow-sm border border-border/40 flex items-center gap-2 cursor-pointer active:scale-[0.98] transition-transform">
            <div className="w-8 h-8 rounded-full bg-fuchsia-600 flex items-center justify-center flex-shrink-0">
              <Wallet size={14} className="text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-[11px] leading-tight">Household Expenses</p>
              <p className="text-[9px] text-muted-foreground truncate">Rent, internet, maid…</p>
            </div>
          </div>
        </Link>
      </div>

      {/* ── Discover Recipes ──────────────────────────────────────── */}
      <div className="px-5 mt-3">
        <div className="flex items-center justify-between mb-1.5">
          <h2 className="text-xs font-black uppercase tracking-wider">Discover Recipes</h2>
          <Link href="/app/recipes" className="text-[10px] font-bold text-secondary flex items-center gap-0.5">
            See All <ChevronRight size={11} />
          </Link>
        </div>
        <div className="flex gap-2 overflow-x-auto scrollbar-none -mx-1 px-1 pb-1">
          {(['Breakfast', 'Lunch', 'Dinner', 'Snack'] as const).map(course => (
            <Link key={course} href="/app/recipes">
              <div className="w-[88px] flex-shrink-0 bg-white rounded-2xl p-2 shadow-sm border border-border/40 cursor-pointer active:scale-[0.97] transition-transform">
                <div className="aspect-square rounded-xl bg-gradient-to-br from-emerald-100 to-amber-50 flex items-center justify-center text-3xl mb-1.5">
                  {COURSE_THUMB[course]}
                </div>
                <p className="text-[11px] font-bold leading-tight">{course}</p>
                <p className="text-[8px] text-muted-foreground uppercase tracking-wider mt-0.5">Browse</p>
              </div>
            </Link>
          ))}
        </div>
      </div>

      <MealAnalyzerSheet open={analyzerOpen} onClose={() => setAnalyzerOpen(false)} />
    </div>
  );
}
