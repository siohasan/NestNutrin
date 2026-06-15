import { useState } from 'react';
import { Link } from 'wouter';
import {
  ChevronLeft,
  HeartPulse,
  Sparkles,
  Leaf,
  Drumstick,
  AlertTriangle,
} from 'lucide-react';
import {
  useGetNutritionPulse,
  type PulseNutrient,
  type PulseSuggestion,
} from '@workspace/api-client-react';
import { Skeleton } from '@/components/ui/skeleton';

type Diet = 'all' | 'veg' | 'nonveg';

const STATUS_STYLE: Record<string, { pill: string; bar: string; label: string }> = {
  short:    { pill: 'bg-[#E65100]/10 text-[#E65100]', bar: 'bg-[#E65100]', label: 'Short' },
  on_track: { pill: 'bg-emerald-100 text-emerald-700', bar: 'bg-emerald-500', label: 'On track' },
  ahead:    { pill: 'bg-sky-100 text-sky-700',         bar: 'bg-sky-500',     label: 'Ahead' },
};

/** Compact number: 4400 → "4.4k", 96 → "96". */
function compact(n: number): string {
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${Math.round(n)}`;
}

function NutrientBar({ n }: { n: PulseNutrient }) {
  const style = STATUS_STYLE[n.status] ?? STATUS_STYLE.on_track;
  const fill = Math.max(0, Math.min(1, n.pct)) * 100;
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-border/40 px-4 py-3">
      <div className="flex items-center justify-between mb-1.5">
        <span className="font-bold text-sm text-foreground">{n.label}</span>
        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${style.pill}`}>
          {style.label} · {Math.round(n.pct * 100)}%
        </span>
      </div>
      <div className="h-2.5 rounded-full bg-muted overflow-hidden">
        <div className={`h-full rounded-full ${style.bar}`} style={{ width: `${fill}%` }} />
      </div>
      <div className="flex items-center justify-between mt-1.5 text-[11px] text-muted-foreground">
        <span>{compact(n.intake)} {n.unit} eaten</span>
        <span>target {compact(n.pace_target)} {n.unit}</span>
      </div>
    </div>
  );
}

function SuggestionCard({
  s,
  unitOf,
  labelOf,
}: {
  s: PulseSuggestion;
  unitOf: (k: string) => string;
  labelOf: (k: string) => string;
}) {
  const closes = Object.entries(s.closes ?? {});
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-border/40 p-3.5">
      <div className="flex items-start gap-3">
        <span className="w-11 h-11 rounded-xl bg-[#D4EDBC] flex items-center justify-center text-xl flex-shrink-0">
          {s.emoji ?? '🥗'}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-sm text-foreground truncate">{s.food}</span>
            {s.veg ? (
              <Leaf size={12} className="text-emerald-600 flex-shrink-0" />
            ) : (
              <Drumstick size={12} className="text-[#E65100] flex-shrink-0" />
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            ~{compact(s.weeklyQtyG)} g / week ·{' '}
            {s.weeklyCostInr == null ? (
              <span className="italic">price unknown</span>
            ) : (
              <span className="font-semibold text-foreground">₹{s.weeklyCostInr}</span>
            )}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 mt-2.5">
        {closes.map(([k, v]) => (
          <span
            key={k}
            className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F9FFF5] border border-emerald-200 text-emerald-800"
          >
            {labelOf(k)} +{compact(v)} {unitOf(k)}
          </span>
        ))}
      </div>
    </div>
  );
}

const DIET_TABS: { key: Diet; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'veg', label: 'Veg' },
  { key: 'nonveg', label: 'Non-veg' },
];

export default function NutritionPulse() {
  const [diet, setDiet] = useState<Diet>('all');
  const { data, isLoading, isError } = useGetNutritionPulse({ window: 90, diet });

  const nutrients = data?.nutrients ?? [];
  const unitOf = (k: string) => nutrients.find((n) => n.key === k)?.unit ?? 'mg';
  const labelOf = (k: string) => nutrients.find((n) => n.key === k)?.label ?? k;
  const hero = nutrients.find((n) => n.key === data?.weakest) ?? null;

  return (
    <div className="flex flex-col min-h-full pb-40 bg-background">
      {/* Header */}
      <div className="px-6 pt-12 pb-5 bg-gradient-to-br from-[#2f5d20] to-[#E65100] text-white">
        <div className="flex items-center justify-between mb-3">
          <Link href="/app/home" className="inline-flex items-center gap-1 text-white/90 text-sm">
            <ChevronLeft size={16} /> Home
          </Link>
        </div>
        <div className="flex items-center gap-2 mb-1">
          <HeartPulse size={20} />
          <h1 className="text-xl font-bold">Nutrition Pulse</h1>
        </div>
        <p className="text-xs text-white/80">
          Your family's micronutrients over the last {data?.window_days ?? 90} days vs an
          ICMR-based pace target.
        </p>
      </div>

      <div className="px-5 -mt-3">
        {/* Diet toggle */}
        <div className="bg-white rounded-full shadow-sm border border-border/40 p-1 flex mb-4">
          {DIET_TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setDiet(t.key)}
              className={`flex-1 text-xs font-bold py-1.5 rounded-full transition-colors ${
                diet === t.key ? 'bg-[#E65100] text-white' : 'text-muted-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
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
          <div className="bg-white rounded-2xl border border-border/40 p-6 text-center text-sm text-muted-foreground">
            Couldn't load Nutrition Pulse. Pull to refresh or try again later.
          </div>
        )}

        {!isLoading && !isError && data && (
          <>
            {data.member_count === 0 && (
              <div className="bg-white rounded-2xl border border-border/40 p-5 text-center text-sm text-muted-foreground mb-4">
                Add your family members in Profile to see personalized targets.
              </div>
            )}

            {!data.cache_ready && (
              <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-4 text-[11px] text-amber-800">
                <AlertTriangle size={13} className="flex-shrink-0 mt-0.5" />
                Micronutrient data is still warming up — run the Nutrition Pulse migration to
                see full intake.
              </div>
            )}

            {/* Hero — weakest nutrient */}
            {hero && (
              <div className="rounded-2xl p-4 mb-4 bg-[#D4EDBC] border border-emerald-200">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-800/80">
                  <Sparkles size={12} /> Needs attention most
                </div>
                <div className="flex items-end justify-between mt-1">
                  <div>
                    <p className="text-2xl font-black text-foreground">{hero.label}</p>
                    <p className="text-xs text-emerald-900/70">
                      At {Math.round(hero.pct * 100)}% of pace · {compact(hero.deficit)}{' '}
                      {hero.unit} behind
                    </p>
                  </div>
                  <span className="text-3xl">{hero.pct < 0.5 ? '🚨' : '⚠️'}</span>
                </div>
              </div>
            )}

            {/* Nutrient bars */}
            <div className="space-y-2.5">
              {nutrients.map((n) => (
                <NutrientBar key={n.key} n={n} />
              ))}
            </div>

            {/* Secondary context — macros (informational, not red/green gaps) */}
            {(data.secondary?.length ?? 0) > 0 && (
              <div className="mt-5">
                <h2 className="text-xs font-black uppercase tracking-wider mb-2 text-foreground">
                  Secondary context
                </h2>
                <div className="grid grid-cols-3 gap-2">
                  {data.secondary!.map((m) => (
                    <div
                      key={m.key}
                      className="bg-white rounded-2xl shadow-sm border border-border/40 p-3 text-center"
                    >
                      <div className="text-xl leading-none">{m.emoji}</div>
                      <div className="text-[11px] font-bold text-foreground mt-1">{m.label}</div>
                      <div className="text-[9.5px] text-muted-foreground leading-tight mt-0.5">
                        {compact(m.intake)} / {compact(m.target)} {m.unit}
                      </div>
                      <div className="text-sm font-black text-foreground mt-0.5">
                        {Math.round(m.pct * 100)}%
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Suggestions */}
            {data.suggestions.length > 0 && (
              <div className="mt-6">
                <h2 className="text-xs font-black uppercase tracking-wider mb-1 text-foreground">
                  Cheapest ways to close the gap
                </h2>
                <p className="text-[11px] text-muted-foreground mb-3">
                  Best value first — most micronutrients per rupee for what you're short on.
                </p>
                <div className="space-y-2.5">
                  {data.suggestions.map((s) => (
                    <SuggestionCard key={s.food} s={s} unitOf={unitOf} labelOf={labelOf} />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
