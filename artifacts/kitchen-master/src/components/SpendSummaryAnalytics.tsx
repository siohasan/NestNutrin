import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  TrendingUp, TrendingDown, CalendarDays, Tags, Store, Download,
  SlidersHorizontal, X, Utensils,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';

// ─── types (mirror the /api/spend/* endpoints) ────────────────────────────────

interface DayBucket {
  day: number;
  label: string;
  amount: number;
}

interface CategoryBucket {
  category: string;
  emoji: string;
  amount: number;
}

interface TopItem {
  name: string;
  amount: number;
  quantity: number;
}

interface SpendSummary {
  month: string | null;
  from: string | null;
  to: string | null;
  currency: string;
  total: number;
  budget_total: number;
  monthly_budget: number | null;
  budget_used_pct: number;
  projected_total: number;
  budget_projected_total: number;
  days_elapsed: number;
  days_in_month: number;
  last_month_total: number;
  vs_last_month_pct: number | null;
  by_day: DayBucket[];
  by_category: CategoryBucket[];
  top_items: TopItem[];
}

interface TrendPoint {
  month: string;
  total: number;
}

interface TrendResp {
  currency: string;
  months: TrendPoint[];
}

interface VendorBucket {
  vendor: string;
  amount: number;
  share_pct: number;
}

interface VendorResp {
  currency: string;
  by_vendor: VendorBucket[];
}

interface PerMeal {
  currency: string;
  grocery_total: number;
  meals_count: number;
  people: number;
  cost_per_person_per_meal: number | null;
}

interface DateRange {
  from: string;
  to: string;
}

// ─── helpers ──────────────────────────────────────────────────────────────────

function currencySymbol(code: string): string {
  const map: Record<string, string> = {
    INR: '₹', USD: '$', EUR: '€', GBP: '£', JPY: '¥', AED: 'د.إ', SGD: 'S$', AUD: 'A$',
  };
  return map[code] ?? code;
}

function fmtMoney(sym: string, n: number): string {
  return `${sym}${Math.round(n).toLocaleString()}`;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthShort(m: string): string {
  const mo = Number(m.split('-')[1]);
  return MONTH_SHORT[mo - 1] ?? m;
}

async function authToken(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? '';
}

async function getJSON<T>(path: string): Promise<T> {
  const token = await authToken();
  const res = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

/** Build the shared query string for window + category filters. */
function buildParams(month: string, range: DateRange | null, categories: string[]): string {
  const p = new URLSearchParams();
  if (range) {
    p.set('from', range.from);
    p.set('to', range.to);
  } else {
    p.set('month', month);
  }
  if (categories.length) p.set('categories', categories.join(','));
  return p.toString();
}

type HistMode = 'day' | 'category' | 'vendor';

const GREEN = '#D4EDBC';
const ORANGE = '#E65100';
const DARK_GREEN = '#1B5E20';

// Spend "heat": high spend → red, low spend → green (ratio 0 = low, 1 = high).
function heatColor(ratio: number): string {
  const r = Math.max(0, Math.min(1, ratio));
  const hue = 130 - 130 * r; // 130° green → 0° red
  return `hsl(${hue}, 68%, 44%)`;
}

// Dark-green → light-green shade by rank ratio (0 = highest spend = darkest).
function greenShade(ratio: number): string {
  const r = Math.max(0, Math.min(1, ratio));
  const light = 28 + r * 50; // 28% (dark) → 78% (light)
  return `hsl(125, 42%, ${light}%)`;
}

// ─── circular (donut) chart for category-wise spending ───────────────────────
function CategoryDonut({ cats, sym }: { cats: CategoryBucket[]; sym: string }) {
  const total = cats.reduce((s, c) => s + c.amount, 0);
  if (total <= 0) {
    return <div className="text-center py-4 text-[11px] text-emerald-900/40">No spend recorded yet</div>;
  }
  const R = 54;
  const SW = 22;
  const C = 2 * Math.PI * R;
  const n = cats.length;
  let acc = 0;

  return (
    <div className="flex items-center gap-4">
      <div className="relative w-32 h-32 shrink-0">
        <svg viewBox="0 0 140 140" className="w-32 h-32 -rotate-90">
          <circle cx="70" cy="70" r={R} fill="none" stroke="rgba(0,0,0,0.05)" strokeWidth={SW} />
          {cats.map((c, i) => {
            const dash = (c.amount / total) * C;
            const offset = -acc;
            acc += dash;
            return (
              <motion.circle
                key={c.category}
                cx="70"
                cy="70"
                r={R}
                fill="none"
                stroke={greenShade(n > 1 ? i / (n - 1) : 0)}
                strokeWidth={SW}
                strokeDasharray={`${dash} ${C - dash}`}
                strokeDashoffset={offset}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.4, delay: i * 0.05 }}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div className="text-[8px] uppercase tracking-wide text-emerald-900/45">Total</div>
          <div className="text-sm font-extrabold leading-none" style={{ color: DARK_GREEN }}>
            {fmtMoney(sym, total)}
          </div>
        </div>
      </div>
      <div className="flex-1 min-w-0 space-y-1">
        {cats.map((c, i) => (
          <div key={c.category} className="flex items-center gap-2 text-[11px]">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: greenShade(n > 1 ? i / (n - 1) : 0) }}
            />
            <span className="truncate text-emerald-900/80 flex-1">{c.emoji} {c.category}</span>
            <span className="font-semibold text-emerald-900">{fmtMoney(sym, c.amount)}</span>
            <span className="text-emerald-900/40 w-9 text-right">{Math.round((c.amount / total) * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── component ────────────────────────────────────────────────────────────────

export default function SpendSummaryAnalytics({
  month,
  onMonthChange,
}: {
  month: string;
  onMonthChange?: (month: string) => void;
}) {
  const [mode, setMode] = useState<HistMode>('day');
  const [selectedCats, setSelectedCats] = useState<string[]>([]);
  const [range, setRange] = useState<DateRange | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const params = useMemo(() => buildParams(month, range, selectedCats), [month, range, selectedCats]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['spend-summary', params],
    queryFn: () => getJSON<SpendSummary>(`/api/spend/summary?${params}`),
  });

  // Trend is always the last 6 calendar months, independent of filters.
  const { data: trend } = useQuery({
    queryKey: ['spend-trend'],
    queryFn: () => getJSON<TrendResp>(`/api/spend/trend?months=6`),
  });

  const { data: vendorData } = useQuery({
    queryKey: ['spend-by-vendor', params],
    queryFn: () => getJSON<VendorResp>(`/api/spend/by-vendor?${params}`),
  });

  const { data: perMeal } = useQuery({
    queryKey: ['spend-per-meal', params],
    queryFn: () => getJSON<PerMeal>(`/api/spend/per-meal?${params}`),
  });

  async function downloadStatement() {
    setDownloading(true);
    try {
      const token = await authToken();
      const res = await fetch(`/api/spend/export?format=csv&${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const label = range ? `${range.from}_to_${range.to}` : month;
      a.download = `nestnutrin-spend-${label}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      /* swallow — keep the summary screen alive on export failure */
    } finally {
      setDownloading(false);
    }
  }

  if (isLoading) {
    return <div className="h-44 rounded-2xl bg-black/5 animate-pulse" />;
  }
  if (isError || !data) {
    return null;
  }

  const sym = currencySymbol(data.currency);
  const { total, monthly_budget, budget_used_pct, vs_last_month_pct } = data;

  // The monthly budget covers food & provisions only, so the budget bar
  // tracks provision spend (budget_total) rather than the overall total.
  const budgetActual = data.budget_total;
  const budgetProjected = data.budget_projected_total;
  const overBudget = monthly_budget != null && budgetActual > monthly_budget;
  const projectedOver = monthly_budget != null && budgetProjected > monthly_budget;

  const barMax = monthly_budget != null
    ? Math.max(monthly_budget, budgetProjected, budgetActual, 1)
    : Math.max(budgetProjected, budgetActual, 1);
  const actualPct = Math.min(100, (budgetActual / barMax) * 100);
  const budgetMarkerPct = monthly_budget != null ? Math.min(100, (monthly_budget / barMax) * 100) : null;
  const projectionPct = Math.min(100, (budgetProjected / barMax) * 100);

  const vendors = vendorData?.by_vendor ?? [];
  const hasVendors = vendors.length > 0;
  const effMode: HistMode = mode === 'vendor' && !hasVendors ? 'day' : mode;

  const buckets =
    effMode === 'day'
      ? data.by_day.map(d => ({ label: d.label, amount: d.amount, key: `d${d.day}` }))
      : effMode === 'category'
        ? data.by_category.map(c => ({ label: `${c.emoji} ${c.category}`, amount: c.amount, key: c.category }))
        : vendors.map(v => ({ label: `${v.vendor} · ${v.share_pct}%`, amount: v.amount, key: v.vendor }));
  const histMax = Math.max(1, ...buckets.map(b => b.amount));

  const trendMax = Math.max(1, ...(trend?.months ?? []).map(m => m.total));
  const cppm = perMeal?.cost_per_person_per_meal ?? null;

  const catOptions = data.by_category.map(c => c.category);
  const filtersActive = selectedCats.length > 0 || range != null;

  function toggleCat(cat: string) {
    setSelectedCats(prev => (prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]));
  }

  return (
    <div
      className="rounded-2xl p-4 shadow-sm"
      style={{ backgroundColor: '#F9FFF5', fontFamily: 'Poppins, sans-serif' }}
    >
      {/* ── six-month trend strip ── */}
      {trend && trend.months.length > 0 && (
        <div className="mb-4">
          <div className="text-[11px] uppercase tracking-wider text-emerald-700/70 font-semibold mb-1.5">
            6-month trend
          </div>
          <div className="flex items-end gap-1.5 h-16">
            {trend.months.map(m => {
              const active = !range && m.month === month;
              return (
                <button
                  key={m.month}
                  onClick={() => {
                    setRange(null);
                    onMonthChange?.(m.month);
                  }}
                  className="flex-1 h-full flex flex-col items-center justify-end gap-1 group"
                  title={`${monthShort(m.month)}: ${fmtMoney(currencySymbol(trend.currency), m.total)}`}
                >
                  <div className="w-full flex-1 flex items-end">
                    <motion.div
                      className="w-full rounded-t-md"
                      style={{ backgroundColor: active ? ORANGE : GREEN }}
                      initial={{ height: 0 }}
                      animate={{ height: `${m.total > 0 ? Math.max(8, (m.total / trendMax) * 100) : 4}%` }}
                      transition={{ duration: 0.5, ease: 'easeOut' }}
                    />
                  </div>
                  <span
                    className={`text-[9px] font-semibold ${
                      active ? 'text-orange-700' : 'text-emerald-900/40'
                    }`}
                  >
                    {monthShort(m.month)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ── header: total + vs last month ── */}
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-emerald-700/70 font-semibold">
            {range ? 'Spend (custom range)' : 'Spend this month'}
          </div>
          <div className="text-3xl font-extrabold mt-0.5" style={{ color: ORANGE }}>
            {fmtMoney(sym, total)}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {vs_last_month_pct != null && (
            <div
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${
                vs_last_month_pct > 0
                  ? 'bg-orange-100 text-orange-700'
                  : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {vs_last_month_pct > 0 ? (
                <TrendingUp className="w-3.5 h-3.5" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5" />
              )}
              {Math.abs(vs_last_month_pct)}% vs last mo
            </div>
          )}
          <button
            onClick={() => setShowFilters(s => !s)}
            className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold transition-colors ${
              filtersActive ? 'bg-orange-100 text-orange-700' : 'bg-black/5 text-emerald-900/60'
            }`}
            title="Filters"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {filtersActive ? selectedCats.length + (range ? 1 : 0) : ''}
          </button>
        </div>
      </div>

      {/* ── cost per person per meal (headline differentiator stat) ── */}
      {cppm != null && (
        <motion.div
          className="mt-3 rounded-xl px-4 py-3 flex items-center gap-3"
          style={{ backgroundColor: GREEN }}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
        >
          <div className="rounded-full bg-white/60 p-2">
            <Utensils className="w-5 h-5" style={{ color: ORANGE }} />
          </div>
          <div className="min-w-0">
            <div className="text-2xl font-extrabold leading-none" style={{ color: '#1a3a1a' }}>
              ≈ {fmtMoney(sym, cppm)}
            </div>
            <div className="text-[11px] font-medium text-emerald-900/70 mt-0.5">
              per person per meal{' '}
              {perMeal && (
                <span className="text-emerald-900/45">
                  · {perMeal.meals_count} meals · {perMeal.people} {perMeal.people === 1 ? 'person' : 'people'}
                </span>
              )}
            </div>
          </div>
        </motion.div>
      )}

      {/* ── filter row ── */}
      {showFilters && (
        <div className="mt-3 rounded-xl bg-black/[0.03] p-3 space-y-3">
          {/* date range */}
          <div>
            <div className="text-[11px] font-bold text-emerald-900/70 mb-1.5">Custom date range</div>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={range?.from ?? ''}
                onChange={e => {
                  const from = e.target.value;
                  if (!from) return;
                  setRange(r => ({ from, to: r?.to && r.to >= from ? r.to : from }));
                }}
                className="flex-1 rounded-lg border border-emerald-900/10 bg-white px-2 py-1 text-[11px] text-emerald-900"
              />
              <span className="text-emerald-900/40 text-[11px]">→</span>
              <input
                type="date"
                value={range?.to ?? ''}
                onChange={e => {
                  const to = e.target.value;
                  if (!to) return;
                  setRange(r => ({ from: r?.from && r.from <= to ? r.from : to, to }));
                }}
                className="flex-1 rounded-lg border border-emerald-900/10 bg-white px-2 py-1 text-[11px] text-emerald-900"
              />
              {range && (
                <button
                  onClick={() => setRange(null)}
                  className="rounded-lg bg-black/5 p-1.5 text-emerald-900/50"
                  title="Clear range"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* category multi-select */}
          {catOptions.length > 0 && (
            <div>
              <div className="text-[11px] font-bold text-emerald-900/70 mb-1.5">Categories</div>
              <div className="flex flex-wrap gap-1.5">
                {catOptions.map(cat => {
                  const on = selectedCats.includes(cat);
                  return (
                    <button
                      key={cat}
                      onClick={() => toggleCat(cat)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        on ? 'text-white' : 'bg-white text-emerald-900/70 border border-emerald-900/10'
                      }`}
                      style={on ? { backgroundColor: ORANGE } : undefined}
                    >
                      {cat}
                    </button>
                  );
                })}
                {selectedCats.length > 0 && (
                  <button
                    onClick={() => setSelectedCats([])}
                    className="rounded-full px-2.5 py-1 text-[11px] font-semibold bg-black/5 text-emerald-900/50"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── budget vs actual bar with projection marker ── */}
      <div className="mt-4">
        <div className="flex items-center justify-between text-[11px] font-medium text-emerald-900/70 mb-1.5">
          <span>
            {monthly_budget != null
              ? `${budget_used_pct}% of ${fmtMoney(sym, monthly_budget)} food budget`
              : 'No budget set'}
          </span>
          {monthly_budget != null && !range && (
            <span className={projectedOver ? 'text-orange-700 font-bold' : 'text-emerald-700'}>
              ~{fmtMoney(sym, budgetProjected)} projected
            </span>
          )}
        </div>

        <div className="relative h-4 rounded-full bg-black/5 overflow-hidden">
          <motion.div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ backgroundColor: overBudget ? ORANGE : GREEN }}
            initial={{ width: 0 }}
            animate={{ width: `${actualPct}%` }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
          />
        </div>

        {/* markers row */}
        {monthly_budget != null && (
          <div className="relative h-4 mt-0.5">
            {budgetMarkerPct != null && (
              <div
                className="absolute top-0 flex flex-col items-center -translate-x-1/2"
                style={{ left: `${budgetMarkerPct}%` }}
              >
                <div className="w-px h-2 bg-emerald-700/50" />
              </div>
            )}
            {!range && (
              <motion.div
                className="absolute top-0 flex flex-col items-center -translate-x-1/2"
                style={{ left: `${projectionPct}%` }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.7 }}
              >
                <div
                  className="w-0 h-0"
                  style={{
                    borderLeft: '4px solid transparent',
                    borderRight: '4px solid transparent',
                    borderTop: `5px solid ${projectedOver ? ORANGE : '#0f766e'}`,
                  }}
                />
              </motion.div>
            )}
          </div>
        )}
      </div>

      {/* ── histogram toggle (day / category / store) ── */}
      <div className="mt-4">
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs font-bold text-emerald-900/80">
            {effMode === 'day' ? 'Daily spend' : effMode === 'category' ? 'By category' : 'By store'}
          </div>
          <div className="flex rounded-lg bg-black/5 p-0.5">
            <button
              onClick={() => setMode('day')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                effMode === 'day' ? 'bg-white text-emerald-700 shadow-sm' : 'text-emerald-900/50'
              }`}
            >
              <CalendarDays className="w-3 h-3" /> Day
            </button>
            <button
              onClick={() => setMode('category')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                effMode === 'category' ? 'bg-white text-emerald-700 shadow-sm' : 'text-emerald-900/50'
              }`}
            >
              <Tags className="w-3 h-3" /> Category
            </button>
            {hasVendors && (
              <button
                onClick={() => setMode('vendor')}
                className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                  effMode === 'vendor' ? 'bg-white text-emerald-700 shadow-sm' : 'text-emerald-900/50'
                }`}
              >
                <Store className="w-3 h-3" /> Store
              </button>
            )}
          </div>
        </div>

        {buckets.length === 0 || histMax <= 0 ? (
          <div className="text-center py-4 text-[11px] text-emerald-900/40">No spend recorded yet</div>
        ) : effMode === 'day' ? (
          <div className="flex items-end gap-[2px] h-24">
            {buckets.map(b => (
              <motion.div
                key={b.key}
                className="flex-1 rounded-t-sm"
                style={{ backgroundColor: b.amount > 0 ? heatColor(b.amount / histMax) : 'rgba(0,0,0,0.04)' }}
                initial={{ height: 0 }}
                animate={{ height: `${b.amount > 0 ? Math.max(4, (b.amount / histMax) * 100) : 1.5}%` }}
                transition={{ duration: 0.5, ease: 'easeOut' }}
                title={`${b.label}: ${fmtMoney(sym, b.amount)}`}
              />
            ))}
          </div>
        ) : effMode === 'category' ? (
          <CategoryDonut cats={data.by_category} sym={sym} />
        ) : (
          <div className="space-y-1.5">
            {buckets.map(b => (
              <div key={b.key} className="flex items-center gap-2">
                <div className="w-28 shrink-0 truncate text-[11px] text-emerald-900/80">{b.label}</div>
                <div className="flex-1 h-4 rounded-full bg-black/5 overflow-hidden">
                  <motion.div
                    className="h-full rounded-full"
                    style={{ backgroundColor: heatColor(b.amount / histMax) }}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(4, (b.amount / histMax) * 100)}%` }}
                    transition={{ duration: 0.5, ease: 'easeOut' }}
                  />
                </div>
                <div className="w-14 shrink-0 text-right text-[11px] font-semibold text-emerald-900">
                  {fmtMoney(sym, b.amount)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── top items ── */}
      {data.top_items.length > 0 && (
        <div className="mt-4">
          <div className="text-xs font-bold text-emerald-900/80 mb-2">Top items</div>
          <div className="space-y-1">
            {data.top_items.map((it, i) => (
              <div key={it.name} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-emerald-700/50 font-bold w-4">{i + 1}</span>
                  <span className="truncate text-emerald-900/90">{it.name}</span>
                </div>
                <span className="font-bold shrink-0" style={{ color: ORANGE }}>
                  {fmtMoney(sym, it.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── download statement ── */}
      <button
        onClick={downloadStatement}
        disabled={downloading || total <= 0}
        className="mt-4 w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition-colors disabled:opacity-40"
        style={{ backgroundColor: GREEN, color: '#1a3a1a' }}
      >
        <Download className="w-4 h-4" />
        {downloading ? 'Preparing…' : 'Download statement (CSV)'}
      </button>
    </div>
  );
}
