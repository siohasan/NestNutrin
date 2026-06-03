import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { TrendingUp, TrendingDown, CalendarDays, Tags } from 'lucide-react';
import { supabase } from '@/lib/supabase';

// ─── types (mirrors GET /api/spend/summary) ───────────────────────────────────

interface DayBucket {
  day: number;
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
  month: string;
  currency: string;
  total: number;
  monthly_budget: number | null;
  budget_used_pct: number;
  projected_total: number;
  days_elapsed: number;
  days_in_month: number;
  last_month_total: number;
  vs_last_month_pct: number | null;
  by_day: DayBucket[];
  by_category: CategoryBucket[];
  top_items: TopItem[];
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

async function fetchSpendSummary(month: string): Promise<SpendSummary> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token ?? '';
  const res = await fetch(`/api/spend/summary?month=${month}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<SpendSummary>;
}

type HistMode = 'day' | 'category';

const GREEN = '#D4EDBC';
const ORANGE = '#E65100';

// ─── component ────────────────────────────────────────────────────────────────

export default function SpendSummaryAnalytics({ month }: { month: string }) {
  const [mode, setMode] = useState<HistMode>('day');

  const { data, isLoading, isError } = useQuery({
    queryKey: ['spend-summary', month],
    queryFn: () => fetchSpendSummary(month),
  });

  if (isLoading) {
    return <div className="h-44 rounded-2xl bg-black/5 animate-pulse" />;
  }
  if (isError || !data) {
    return null;
  }

  const sym = currencySymbol(data.currency);
  const { total, monthly_budget, projected_total, budget_used_pct, vs_last_month_pct } = data;

  const overBudget = monthly_budget != null && total > monthly_budget;
  const projectedOver = monthly_budget != null && projected_total > monthly_budget;

  // Budget bar geometry. When there is no budget we still render a single full
  // bar so the layout stays consistent; the projection marker is hidden.
  const barMax = monthly_budget != null
    ? Math.max(monthly_budget, projected_total, total, 1)
    : Math.max(projected_total, total, 1);
  const actualPct = Math.min(100, (total / barMax) * 100);
  const budgetMarkerPct = monthly_budget != null ? Math.min(100, (monthly_budget / barMax) * 100) : null;
  const projectionPct = Math.min(100, (projected_total / barMax) * 100);

  const buckets = mode === 'day'
    ? data.by_day.map(d => ({ label: String(d.day), amount: d.amount, key: `d${d.day}` }))
    : data.by_category.map(c => ({ label: `${c.emoji} ${c.category}`, amount: c.amount, key: c.category }));
  const histMax = Math.max(1, ...buckets.map(b => b.amount));

  return (
    <div
      className="rounded-2xl p-4 shadow-sm"
      style={{ backgroundColor: '#F9FFF5', fontFamily: 'Poppins, sans-serif' }}
    >
      {/* ── header: total + vs last month ── */}
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-emerald-700/70 font-semibold">
            Spend this month
          </div>
          <div className="text-3xl font-extrabold mt-0.5" style={{ color: ORANGE }}>
            {fmtMoney(sym, total)}
          </div>
        </div>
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
      </div>

      {/* ── budget vs actual bar with projection marker ── */}
      <div className="mt-4">
        <div className="flex items-center justify-between text-[11px] font-medium text-emerald-900/70 mb-1.5">
          <span>
            {monthly_budget != null
              ? `${budget_used_pct}% of ${fmtMoney(sym, monthly_budget)} budget`
              : 'No budget set'}
          </span>
          {monthly_budget != null && (
            <span className={projectedOver ? 'text-orange-700 font-bold' : 'text-emerald-700'}>
              ~{fmtMoney(sym, projected_total)} projected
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
            {/* budget marker */}
            {budgetMarkerPct != null && (
              <div
                className="absolute top-0 flex flex-col items-center -translate-x-1/2"
                style={{ left: `${budgetMarkerPct}%` }}
              >
                <div className="w-px h-2 bg-emerald-700/50" />
              </div>
            )}
            {/* projection marker */}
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
          </div>
        )}
      </div>

      {/* ── histogram toggle ── */}
      <div className="mt-4">
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs font-bold text-emerald-900/80">
            {mode === 'day' ? 'Daily spend' : 'By category'}
          </div>
          <div className="flex rounded-lg bg-black/5 p-0.5">
            <button
              onClick={() => setMode('day')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                mode === 'day' ? 'bg-white text-emerald-700 shadow-sm' : 'text-emerald-900/50'
              }`}
            >
              <CalendarDays className="w-3 h-3" /> Day
            </button>
            <button
              onClick={() => setMode('category')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                mode === 'category' ? 'bg-white text-emerald-700 shadow-sm' : 'text-emerald-900/50'
              }`}
            >
              <Tags className="w-3 h-3" /> Category
            </button>
          </div>
        </div>

        {buckets.length === 0 || histMax <= 0 ? (
          <div className="text-center py-4 text-[11px] text-emerald-900/40">No spend recorded yet</div>
        ) : mode === 'day' ? (
          // dense day histogram — thin bars across the month
          <div className="flex items-end gap-[2px] h-24">
            {buckets.map(b => (
              <motion.div
                key={b.key}
                className="flex-1 rounded-t-sm"
                style={{ backgroundColor: b.amount > 0 ? GREEN : 'rgba(0,0,0,0.04)' }}
                initial={{ height: 0 }}
                animate={{ height: `${b.amount > 0 ? Math.max(6, (b.amount / histMax) * 100) : 4}%` }}
                transition={{ duration: 0.5, ease: 'easeOut' }}
                title={`Day ${b.label}: ${fmtMoney(sym, b.amount)}`}
              />
            ))}
          </div>
        ) : (
          // category histogram — horizontal labelled bars
          <div className="space-y-1.5">
            {buckets.map(b => (
              <div key={b.key} className="flex items-center gap-2">
                <div className="w-28 shrink-0 truncate text-[11px] text-emerald-900/80">{b.label}</div>
                <div className="flex-1 h-4 rounded-full bg-black/5 overflow-hidden">
                  <motion.div
                    className="h-full rounded-full"
                    style={{ backgroundColor: GREEN }}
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
    </div>
  );
}
