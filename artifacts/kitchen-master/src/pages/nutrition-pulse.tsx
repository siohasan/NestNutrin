import { useState } from 'react';
import { Link } from 'wouter';
import {
  ChevronLeft,
  HeartPulse,
  Sparkles,
  Leaf,
  Drumstick,
  AlertTriangle,
  ShieldCheck,
  Sun,
  Plus,
  Check,
  X,
  RefreshCw,
  ArrowRight,
} from 'lucide-react';
import {
  useGetNutritionPulse,
  type PulseNutrient,
  type PulseSuggestion,
} from '@workspace/api-client-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useAddToCart } from '@/hooks/useAddToCart';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';

// One alternative food returned by /api/nutrition-pulse/alternative.
interface PulseAlternative {
  food: string;
  emoji: string;
  veg: boolean;
  tip: string;
  reason: string;
}
// Per-suggestion swap state: while the user is replacing a refused food.
interface SwapState {
  loading: boolean;
  alt: PulseAlternative | null;
  tried: string[]; // alternatives already shown, so "Try another" can skip them
}

async function fetchAlternative(
  food: string,
  gaps: string[],
  veg: boolean,
  diet: Diet,
  exclude: string[],
): Promise<{ alternative: PulseAlternative | null }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? '';
  const qs = new URLSearchParams({
    food,
    gaps: gaps.join(','),
    veg: String(veg),
    diet,
    exclude: exclude.join(','),
  });
  const res = await fetch(`/api/nutrition-pulse/alternative?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('alt lookup failed');
  return res.json();
}

type Diet = 'all' | 'veg' | 'nonveg';

// Per-nutrient icon + short label (for the suggestion chips), matching the
// original model.
const NUTRIENT_EMOJI: Record<string, string> = {
  calcium: '🦴', iron: '🩸', fiber: '🌾', zinc: '⚡', magnesium: '💪', vitc: '🍊',
  omega3: '🐟', vite: '🥜', vita: '🥕', selenium: '🌰',
};
const SHORT_LABEL: Record<string, string> = {
  calcium: 'Ca', iron: 'Fe', fiber: 'Fib', zinc: 'Zn', magnesium: 'Mg', vitc: 'Vit C',
  omega3: 'Ω3', vite: 'Vit E', vita: 'Vit A', selenium: 'Se',
};
// IFCT/USDA send "ug" for micrograms; render the proper symbol.
const prettyUnit = (u: string) => (u === 'ug' ? 'µg' : u);

// Friendly status word from how far along the pace target you are.
function statusOf(pct: number): { word: string; pill: string; bar: string } {
  if (pct < 0.5) return { word: 'Low', pill: 'bg-[#E65100]/10 text-[#E65100]', bar: 'bg-[#E65100]' };
  if (pct < 0.85) return { word: 'Fair', pill: 'bg-amber-100 text-amber-700', bar: 'bg-amber-500' };
  return { word: 'Excellent', pill: 'bg-emerald-100 text-emerald-700', bar: 'bg-emerald-500' };
}

/** Compact number: 4400 → "4.4k", 96 → "96". */
function compact(n: number): string {
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${Math.round(n)}`;
}

/** Format an amount in the account's display currency. */
function money(amount: number, currency: string): string {
  const c = (currency || 'INR').toUpperCase();
  const v = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  if (c === 'INR') return `₹${v}`;
  if (c === 'USD') return `$${v}`;
  return `${c} ${v}`; // AED / EUR / GBP → "AED 0.6"
}

function fmtDate(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function NutrientBar({ n, days }: { n: PulseNutrient; days: number }) {
  const st = statusOf(n.pct);
  const fill = Math.max(0, Math.min(1, n.pct)) * 100;
  return (
    <div className="bg-card/90 rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] px-4 py-3">
      <div className="flex items-center justify-between mb-1.5">
        <span className="flex items-center gap-1.5 font-bold text-sm text-foreground">
          <span className="text-base leading-none">{NUTRIENT_EMOJI[n.key] ?? '•'}</span>
          {n.label}
        </span>
        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${st.pill}`}>{st.word}</span>
      </div>
      <div className="h-2.5 rounded-full bg-muted overflow-hidden">
        <div className={`h-full rounded-full ${st.bar}`} style={{ width: `${fill}%` }} />
      </div>
      <div className="flex items-center justify-between mt-1.5 text-[11px] text-muted-foreground">
        <span>{compact(n.intake)} / {compact(n.pace_target)} {prettyUnit(n.unit)}</span>
        <span>{Math.round(n.pct * 100)}% of {days}-day target</span>
      </div>
    </div>
  );
}

function SuggestionCard({
  s,
  best,
  deficitOf,
  currency,
  onAdd,
  added,
  adding,
  onDismiss,
}: {
  s: PulseSuggestion;
  best: boolean;
  deficitOf: (k: string) => number;
  currency: string;
  onAdd: () => void;
  added: boolean;
  adding: boolean;
  onDismiss: () => void;
}) {
  const gaps = s.gapNutrients?.length ?? 0;
  const closes = Object.entries(s.closes ?? {});
  return (
    <div className="bg-card/90 rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-3.5 relative">
      {best && (
        <span className="absolute -top-2 right-3 text-[9px] font-black tracking-wide px-2 py-0.5 rounded-full bg-[#E65100] text-white shadow-sm">
          ★ BEST FOR YOU
        </span>
      )}
      <div className="flex items-start gap-3">
        <span className="w-11 h-11 rounded-xl bg-[#D4EDBC] flex items-center justify-center text-xl flex-shrink-0">
          {s.emoji ?? '🥗'}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-sm text-foreground truncate">{s.food}</span>
            <span className={`text-[8px] font-black px-1.5 py-0.5 rounded ${s.veg ? 'bg-emerald-100 text-emerald-700' : 'bg-[#E65100]/10 text-[#E65100]'}`}>
              {s.veg ? 'VEG' : 'NON-VEG'}
            </span>
            {s.veg
              ? <Leaf size={11} className="text-emerald-600 flex-shrink-0" />
              : <Drumstick size={11} className="text-[#E65100] flex-shrink-0" />}
          </div>
          {s.tip && <p className="text-[11px] text-muted-foreground italic leading-tight mt-0.5">{s.tip}</p>}
          <p className="text-[11px] text-muted-foreground mt-0.5">
            ~{compact(s.weeklyQtyG)} g/week ·{' '}
            {s.weeklyCost == null
              ? <span className="italic">price unknown</span>
              : (
                <span className="font-semibold text-foreground">
                  {money(s.weeklyCost, currency)}/wk
                  {s.estimated && <span className="font-normal italic text-muted-foreground"> (est.)</span>}
                </span>
              )}
          </p>
        </div>
        {/* Won't eat it? Dismiss → we offer a same-nutrient alternative. */}
        <button
          onClick={onDismiss}
          aria-label={`Not for us — replace ${s.food}`}
          title="Won't eat this — show an alternative"
          className="flex-shrink-0 -mt-1 -mr-1 p-1 rounded-full text-muted-foreground/60 hover:text-foreground hover:bg-muted transition-colors"
        >
          <X size={15} />
        </button>
      </div>
      <p className="text-[10px] font-bold text-emerald-700 mt-2">
        {gaps >= 4 ? 'all-rounder · ' : ''}helps {gaps} {gaps === 1 ? 'gap' : 'gaps'}
      </p>
      <div className="flex flex-wrap gap-1.5 mt-1.5">
        {closes
          .map(([k, v]) => {
            const deficit = deficitOf(k);
            const pct = deficit > 0 ? Math.min(100, Math.round((v / deficit) * 100)) : 0;
            return [k, pct] as const;
          })
          .filter(([, pct]) => pct > 0) // never show a "+0%" chip
          .map(([k, pct]) => {
          return (
            <span
              key={k}
              className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F9FFF5] border border-emerald-200 text-emerald-800"
            >
              {SHORT_LABEL[k] ?? k} +{pct}%
            </span>
          );
        })}
      </div>
      {/* Send this food to the grocery list — tagged so Smart Shopping shows
          it came from a Pulse suggestion. */}
      <button
        onClick={onAdd}
        disabled={added || adding}
        className={`mt-3 w-full inline-flex items-center justify-center gap-1.5 rounded-xl h-9 text-[12px] font-bold transition-all active:scale-[0.97] ${
          added
            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            : 'bg-[#2f5d20] text-white hover:bg-[#26491a] disabled:opacity-60'
        }`}
      >
        {added ? (
          <><Check size={14} /> Added to shopping list</>
        ) : (
          <><Plus size={14} /> {adding ? 'Adding…' : 'Add to shopping list'}</>
        )}
      </button>
    </div>
  );
}

// Shown in place of a dismissed suggestion: the same-nutrient swap we found.
function AlternativeCard({
  original,
  state,
  onAdd,
  added,
  adding,
  onAnother,
  onUndo,
}: {
  original: string;
  state: SwapState;
  onAdd: () => void;
  added: boolean;
  adding: boolean;
  onAnother: () => void;
  onUndo: () => void;
}) {
  const { loading, alt } = state;
  return (
    <div className="bg-[#F9FFF5] rounded-3xl border border-emerald-200 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-3.5">
      <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground mb-2">
        <span className="line-through">{original}</span>
        <ArrowRight size={11} className="text-emerald-600" />
        <span className="font-bold text-emerald-700 uppercase tracking-wide">Alternative</span>
      </div>

      {loading ? (
        <p className="text-[12px] text-muted-foreground py-2">Finding a swap with the same nutrients…</p>
      ) : alt ? (
        <>
          <div className="flex items-start gap-3">
            <span className="w-11 h-11 rounded-xl bg-[#D4EDBC] flex items-center justify-center text-xl flex-shrink-0">
              {alt.emoji}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm text-foreground truncate">{alt.food}</span>
                <span className={`text-[8px] font-black px-1.5 py-0.5 rounded ${alt.veg ? 'bg-emerald-100 text-emerald-700' : 'bg-[#E65100]/10 text-[#E65100]'}`}>
                  {alt.veg ? 'VEG' : 'NON-VEG'}
                </span>
              </div>
              <p className="text-[11px] font-semibold text-emerald-700 mt-0.5">{alt.reason}</p>
              {alt.tip && <p className="text-[11px] text-muted-foreground italic leading-tight mt-0.5">{alt.tip}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2 mt-3">
            <button
              onClick={onAdd}
              disabled={added || adding}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl h-9 text-[12px] font-bold transition-all active:scale-[0.97] ${
                added
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-[#2f5d20] text-white hover:bg-[#26491a] disabled:opacity-60'
              }`}
            >
              {added ? <><Check size={14} /> Added</> : <><Plus size={14} /> {adding ? 'Adding…' : 'Add to list'}</>}
            </button>
            <button
              onClick={onAnother}
              className="inline-flex items-center gap-1 rounded-xl h-9 px-3 text-[12px] font-semibold text-foreground border border-border hover:bg-muted transition-colors"
              title="Show a different alternative"
            >
              <RefreshCw size={13} /> Another
            </button>
          </div>
        </>
      ) : (
        <p className="text-[12px] text-muted-foreground py-2">
          No good alternative found for {original}.
        </p>
      )}

      <button onClick={onUndo} className="mt-2 text-[11px] text-muted-foreground underline">
        Keep {original} instead
      </button>
    </div>
  );
}

const DIET_TABS: { key: Diet; label: string }[] = [
  { key: 'all', label: 'Veg + Non-veg' },
  { key: 'veg', label: 'Veg' },
  { key: 'nonveg', label: 'Non-veg' },
];

const WINDOW_TABS: { days: number; label: string }[] = [
  { days: 30, label: '1 month' },
  { days: 90, label: '3 months' },
  { days: 365, label: '1 year' },
];

export default function NutritionPulse() {
  const [diet, setDiet] = useState<Diet>('all');
  const [windowDays, setWindowDays] = useState(90);
  const [showAllBought, setShowAllBought] = useState(false);
  const { data, isLoading, isError } = useGetNutritionPulse({ window: windowDays, diet });

  const { addItem } = useAddToCart();
  const { toast } = useToast();
  // Track which suggested foods the user has already pushed to the grocery list
  // (keyed by food name) so the button flips to "Added" and can't double-add.
  const [addedFoods, setAddedFoods] = useState<Record<string, boolean>>({});
  const [addingFood, setAddingFood] = useState<string | null>(null);
  // Foods the user dismissed ("won't eat") → the same-nutrient swap we offer.
  const [swaps, setSwaps] = useState<Record<string, SwapState>>({});

  // Core add: drop a food onto the grocery list, tagged as a Pulse suggestion.
  // `key` is the card identity (the original suggestion's food) used for the
  // added/adding flags, so an alternative's button tracks against its own card.
  const addFood = async (key: string, name: string, weeklyQtyG: number) => {
    if (addedFoods[key]) return;
    setAddingFood(key);
    // Pulse portions are grams/week; the grocery list works in kg. Round to a
    // shoppable quantity (min 50 g) so tiny micro-portions still add a real row.
    const kg = Math.max(0.05, Math.round((weeklyQtyG / 1000) * 100) / 100);
    try {
      await addItem({
        name,
        category: 'Other',
        qty_needed: kg,
        qty_have: 0,
        qty_to_buy: kg,
        unit: 'kg',
        purchased: false,
        source: 'pulse',
      });
      setAddedFoods(prev => ({ ...prev, [key]: true }));
      toast({ title: `Added ${name} to your shopping list` });
    } catch {
      toast({ title: 'Could not add to list', variant: 'destructive' });
    } finally {
      setAddingFood(null);
    }
  };

  const addSuggestionToList = (s: PulseSuggestion) => addFood(s.food, s.food, s.weeklyQtyG);

  // Dismiss a suggestion → fetch a same-nutrient alternative and show it in
  // place of the card. `exclude` carries foods already tried so "Another"
  // cycles through options instead of repeating one.
  const loadAlternative = async (s: PulseSuggestion, exclude: string[]) => {
    setSwaps(prev => ({ ...prev, [s.food]: { loading: true, alt: null, tried: exclude } }));
    try {
      const { alternative } = await fetchAlternative(
        s.food,
        s.gapNutrients ?? [],
        s.veg,
        diet,
        exclude,
      );
      setSwaps(prev => ({
        ...prev,
        [s.food]: {
          loading: false,
          alt: alternative,
          tried: alternative ? [...exclude, alternative.food] : exclude,
        },
      }));
    } catch {
      setSwaps(prev => ({ ...prev, [s.food]: { loading: false, alt: null, tried: exclude } }));
    }
  };
  const dismissSuggestion = (s: PulseSuggestion) => void loadAlternative(s, []);
  const anotherAlternative = (s: PulseSuggestion) =>
    void loadAlternative(s, swaps[s.food]?.tried ?? []);
  const undoSwap = (food: string) =>
    setSwaps(prev => {
      const next = { ...prev };
      delete next[food];
      return next;
    });

  const nutrients = data?.nutrients ?? [];
  const deficitOf = (k: string) => nutrients.find((n) => n.key === k)?.deficit ?? 0;
  const hero = nutrients.find((n) => n.key === data?.weakest) ?? null;

  const days = data?.days_elapsed ?? 90;
  const end = new Date();
  const start = new Date(Date.now() - days * 86400000);

  return (
    <div className="flex flex-col min-h-full pb-40 bg-background">
      {/* Header */}
      <div className="relative overflow-hidden px-6 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-5 bg-gradient-to-br from-[#2f5d20] to-[#E65100] text-white">
        <div className="pointer-events-none absolute -top-12 -right-12 w-44 h-44 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute top-16 -left-10 w-32 h-32 rounded-full bg-white/10 blur-xl" />
        <div className="flex items-center justify-between mb-3">
          <Link href="/app/home" className="inline-flex items-center gap-1 text-white/90 text-sm">
            <ChevronLeft size={16} /> Home
          </Link>
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-white/15 backdrop-blur-md border border-white/20 rounded-full px-2 py-0.5">
            <ShieldCheck size={11} /> Free for life
          </span>
        </div>
        <div className="flex items-center gap-2 mb-1">
          <HeartPulse size={20} />
          <h1 className="text-xl font-bold">Nutrition Pulse</h1>
        </div>
        <p className="text-xs text-white/85">Your family's micronutrients from your real NestNutrin receipts.</p>
        {data && (
          <div className="flex flex-wrap gap-1.5 mt-2.5">
            {data.member_count > 0 && (
              <span className="text-[10px] bg-white/15 backdrop-blur-md border border-white/20 rounded-full px-2 py-0.5">
                👨‍👩‍👧 {data.adults} adult{data.adults === 1 ? '' : 's'} + {data.children} child{data.children === 1 ? '' : 'ren'}
              </span>
            )}
            <span className="text-[10px] bg-white/15 backdrop-blur-md border border-white/20 rounded-full px-2 py-0.5">🎯 ICMR-NIN 2020</span>
            <span className="text-[10px] bg-white/15 backdrop-blur-md border border-white/20 rounded-full px-2 py-0.5">
              📅 {days} days ({fmtDate(start)} – {fmtDate(end)})
            </span>
            <span className="text-[10px] bg-white/15 backdrop-blur-md border border-white/20 rounded-full px-2 py-0.5">🧾 {data.items_matched} items matched</span>
          </div>
        )}
      </div>

      <div className="px-5 -mt-3">
        {/* Diet toggle */}
        <div className="bg-card/90 rounded-full border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-1 flex mb-2">
          {DIET_TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setDiet(t.key)}
              className={`flex-1 text-[11px] font-bold py-1.5 rounded-full transition-colors ${
                diet === t.key ? 'bg-[#E65100] text-white' : 'text-muted-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Time-range selector */}
        <div className="flex items-center gap-2 mb-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Range</span>
          <div className="bg-card/90 rounded-full border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-1 flex flex-1">
            {WINDOW_TABS.map((w) => (
              <button
                key={w.days}
                onClick={() => setWindowDays(w.days)}
                className={`flex-1 text-[11px] font-bold py-1.5 rounded-full transition-colors ${
                  windowDays === w.days ? 'bg-[#2f5d20] text-white' : 'text-muted-foreground'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>
        </div>

        {isLoading && (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full rounded-2xl" />
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-20 w-full rounded-2xl" />
            ))}
          </div>
        )}

        {isError && (
          <div className="bg-card/90 rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-6 text-center text-sm text-muted-foreground">
            Couldn't load Nutrition Pulse. The first load can take a moment while we read your
            receipts — try again.
          </div>
        )}

        {!isLoading && !isError && data && (
          <>
            {data.member_count === 0 && (
              <div className="bg-card/90 rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-5 text-center text-sm text-muted-foreground mb-4">
                Add your family members in Profile to see personalized targets.
              </div>
            )}

            {!data.cache_ready && (
              <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-4 text-[11px] text-amber-800">
                <AlertTriangle size={13} className="flex-shrink-0 mt-0.5" />
                Warming up your nutrition data from your receipts — reload in a moment for full intake.
              </div>
            )}

            {/* Hero — weakest nutrient */}
            {hero && (
              <div className="rounded-3xl p-4 mb-4 bg-[#D4EDBC] border border-emerald-200 shadow-[0_8px_24px_rgba(0,0,0,0.06)]">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-800/80">
                  <Sparkles size={12} /> {statusOf(hero.pct).word} · weakest nutrient
                </div>
                <div className="flex items-end justify-between mt-1">
                  <div>
                    <p className="text-lg font-black text-foreground leading-tight">
                      {hero.label} is your biggest gap ({Math.round(hero.pct * 100)}%)
                    </p>
                    <p className="text-xs text-emerald-900/70 mt-0.5">
                      Cheapest foods to close every red gap are below.
                    </p>
                  </div>
                  <span className="text-3xl">{hero.pct < 0.5 ? '🚨' : '⚠️'}</span>
                </div>
              </div>
            )}

            {/* Nutrient bars */}
            <h2 className="text-xs font-black uppercase tracking-wider mb-2 text-foreground">Your 6 food nutrients</h2>
            <div className="space-y-2.5">
              {nutrients.map((n) => (
                <NutrientBar key={n.key} n={n} days={days} />
              ))}
            </div>

            {/* Secondary context — macros */}
            {(data.secondary?.length ?? 0) > 0 && (
              <div className="mt-5">
                <h2 className="text-xs font-black uppercase tracking-wider mb-2 text-foreground">Secondary context</h2>
                <div className="grid grid-cols-3 gap-2">
                  {data.secondary!.map((m) => (
                    <div key={m.key} className="bg-card/90 rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-3 text-center">
                      <div className="text-xl leading-none">{m.emoji}</div>
                      <div className="text-[11px] font-bold text-foreground mt-1">{m.label}</div>
                      <div className="text-[9.5px] text-muted-foreground leading-tight mt-0.5">
                        {compact(m.intake)} / {compact(m.target)} {m.unit}
                      </div>
                      <div className="text-sm font-black text-foreground mt-0.5">{Math.round(m.pct * 100)}%</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Suggestions */}
            {data.suggestions.length > 0 && (
              <div className="mt-6">
                <h2 className="text-xs font-black uppercase tracking-wider mb-1 text-foreground">
                  Close your gaps — what to buy next
                </h2>
                <p className="text-[11px] text-muted-foreground mb-3">
                  Best value first — a few cheap, nutrient-dense foods do most of the work. The chips
                  show how much of each short nutrient one weekly portion delivers.
                </p>
                <div className="space-y-3">
                  {data.suggestions.map((s, i) => {
                    const swap = swaps[s.food];
                    if (swap) {
                      return (
                        <AlternativeCard
                          key={s.food}
                          original={s.food}
                          state={swap}
                          added={!!addedFoods[s.food]}
                          adding={addingFood === s.food}
                          onAdd={() => swap.alt && addFood(s.food, swap.alt.food, s.weeklyQtyG)}
                          onAnother={() => anotherAlternative(s)}
                          onUndo={() => undoSwap(s.food)}
                        />
                      );
                    }
                    return (
                      <SuggestionCard
                        key={s.food}
                        s={s}
                        best={i === 0}
                        deficitOf={deficitOf}
                        currency={data.currency}
                        onAdd={() => addSuggestionToList(s)}
                        added={!!addedFoods[s.food]}
                        adding={addingFood === s.food}
                        onDismiss={() => dismissSuggestion(s)}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {/* What you actually bought */}
            {(data.purchases?.length ?? 0) > 0 && (
              <div className="mt-6">
                <h2 className="text-xs font-black uppercase tracking-wider mb-2 text-foreground">
                  What you actually bought
                </h2>
                <p className="text-[11px] text-muted-foreground mb-2">
                  Every food counted toward your nutrients · {data.purchases!.length} items, waste-adjusted grams.
                </p>
                <div className="bg-card/90 rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-3 flex flex-wrap gap-1.5">
                  {(showAllBought ? data.purchases! : data.purchases!.slice(0, 24)).map((p) => (
                    <span key={p.name} className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted text-foreground/80">
                      <span className="capitalize">{p.name}</span> · {compact(p.grams)} g
                    </span>
                  ))}
                </div>
                {data.purchases!.length > 24 && (
                  <button
                    onClick={() => setShowAllBought((v) => !v)}
                    className="mt-2 text-[11px] font-bold text-[#E65100]"
                  >
                    {showAllBought ? 'Show less' : `Show all ${data.purchases!.length} items`}
                  </button>
                )}
              </div>
            )}

            {/* Why these nutrients */}
            <div className="mt-6 bg-card/90 rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-4">
              <h3 className="flex items-center gap-1.5 text-xs font-black text-foreground mb-1.5">
                <Sun size={13} className="text-[#E65100]" /> Why these 6 nutrients (and not Vitamin D)
              </h3>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Calcium, Iron, Fiber, Zinc, Magnesium and Vitamin C are the micronutrients that
                genuinely come from the groceries you buy, so your receipts can track them honestly.
                Vitamin D is left out on purpose — it comes mostly from sunlight, not food, so a
                grocery-based score can't measure it fairly. Protein, calories and fat are shown
                above as secondary context, not red/green gaps.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
