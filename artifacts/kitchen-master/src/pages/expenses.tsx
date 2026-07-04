// Household Expenses page — non-grocery outgoings (rent, utilities, maid,
// transport, school fees, etc.). Companion to the Receipts page: receipts
// feed the kitchen inventory, expenses feed the monthly money tracker.

import { useState, useRef, useCallback, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, Camera, Upload, Plus, Trash2, AlertTriangle, ScanLine,
  ChevronLeft, ChevronRight, Wallet, Receipt, Pencil,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';
import { splitDataUrl } from '@/lib/image-upload';

const CATEGORIES = [
  'Rent', 'Utilities', 'Internet', 'Mobile', 'Maid', 'Cook', 'Driver',
  'Transport', 'Fuel', 'School Fees', 'Tuition', 'Healthcare', 'Insurance',
  'Subscriptions', 'Entertainment', 'Dining Out', 'Travel', 'Shopping',
  'Gifts', 'Loan / EMI', 'Other',
] as const;

type Category = (typeof CATEGORIES)[number];

interface ExpenseLine {
  category: Category | string;
  description?: string | null;
  amount: number;
  currency?: string | null;
  expense_date?: string | null;
}

interface ExpenseRow {
  id: string;
  expense_date: string;
  category: string;
  description?: string | null;
  amount: number;
  currency: string;
  source: 'manual' | 'scan';
  notes?: string | null;
  created_at: string;
}

interface ScanResult {
  valid: boolean;
  reason?: string;
  currency?: string;
  expense_date?: string;
  lines?: ExpenseLine[];
}

interface SummaryCategory { category: string; total: number; count: number }
interface CurrencyBucket {
  currency: string;
  total: number;
  count: number;
  categories: SummaryCategory[];
}
interface MonthlySummary {
  month: string;
  currency: string;       // primary (largest) bucket — back-compat
  total: number;          // primary bucket total
  count: number;          // total entry count across all currencies
  categories: SummaryCategory[]; // primary bucket categories
  currencies: CurrencyBucket[];  // per-currency breakdown
}

// ─── api helpers (same pattern as receipts.tsx) ──────────────────────────────
async function getAuthToken(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? '';
}
async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const token = await getAuthToken();
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  return res.json() as Promise<T>;
}
async function apiGet<T>(path: string): Promise<T> {
  const token = await getAuthToken();
  const res = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}
async function apiDelete(path: string): Promise<void> {
  const token = await getAuthToken();
  const res = await fetch(path, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({} as { error?: string }));
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
}

function currencySymbol(code: string): string {
  const map: Record<string, string> = {
    INR: '₹', USD: '$', EUR: '€', GBP: '£', JPY: '¥', AED: 'AED ', SGD: 'S$', AUD: 'A$',
  };
  return map[code] ?? `${code} `;
}
function fmtMonth(m: string): string {
  const [y, mo] = m.split('-');
  return new Date(Number(y), Number(mo) - 1).toLocaleString('default', { month: 'long', year: 'numeric' });
}
function shiftMonth(m: string, delta: number): string {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function thisMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const CATEGORY_COLORS: Record<string, string> = {
  Rent: 'bg-fuchsia-500', Utilities: 'bg-amber-500', Internet: 'bg-sky-500',
  Mobile: 'bg-cyan-500', Maid: 'bg-rose-500', Cook: 'bg-orange-500',
  Driver: 'bg-indigo-500', Transport: 'bg-blue-500', Fuel: 'bg-red-500',
  'School Fees': 'bg-violet-500', Tuition: 'bg-purple-500',
  Healthcare: 'bg-emerald-500', Insurance: 'bg-teal-500',
  Subscriptions: 'bg-pink-500', Entertainment: 'bg-yellow-500',
  'Dining Out': 'bg-lime-500', Travel: 'bg-green-500', Shopping: 'bg-stone-500',
  Gifts: 'bg-fuchsia-400', 'Loan / EMI': 'bg-slate-600', Other: 'bg-muted-foreground',
};
const colorFor = (c: string) => CATEGORY_COLORS[c] ?? 'bg-muted-foreground';

type View = 'home' | 'scan' | 'review' | 'manual';

export default function ExpensesPage() {
  const [view, setView] = useState<View>('home');
  const [month, setMonth] = useState<string>(thisMonth());
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [editedLines, setEditedLines] = useState<ExpenseLine[]>([]);
  const [scanCurrency, setScanCurrency] = useState<string>('INR');
  const [scanDate, setScanDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [scanning, setScanning] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: rows, isLoading: rowsLoading, isError: rowsError, refetch: refetchRows } = useQuery({
    queryKey: ['expenses', month],
    queryFn: () => apiGet<ExpenseRow[]>(`/api/expenses?month=${month}`),
  });
  const { data: summary } = useQuery({
    queryKey: ['expenses-summary', month],
    queryFn: () => apiGet<MonthlySummary>(`/api/expenses/summary?month=${month}`),
  });

  const saveMutation = useMutation({
    mutationFn: (payload: { lines: ExpenseLine[]; source: 'manual' | 'scan' }) =>
      apiPost<{ inserted: number }>('/api/expenses', payload),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['expenses'] });
      void qc.invalidateQueries({ queryKey: ['expenses-summary'] });
      toast({ title: 'Saved', description: `${r.inserted} expense${r.inserted === 1 ? '' : 's'} added.` });
      setView('home');
      setScanResult(null);
      setImageDataUrl(null);
      setEditedLines([]);
    },
    onError: (e) => toast({ title: 'Save failed', description: (e as Error).message, variant: 'destructive' }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/api/expenses/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['expenses'] });
      void qc.invalidateQueries({ queryKey: ['expenses-summary'] });
      toast({ title: 'Deleted' });
    },
    onError: (e) => toast({ title: 'Delete failed', description: (e as Error).message, variant: 'destructive' }),
  });

  const processImage = useCallback(async (dataUrl: string) => {
    setImageDataUrl(dataUrl);
    setScanning(true);
    setView('scan');
    try {
      const result = await apiPost<ScanResult>('/api/expenses/scan', splitDataUrl(dataUrl));
      setScanResult(result);
      if (result.valid && result.lines && result.lines.length > 0) {
        setEditedLines(result.lines);
        setScanCurrency(result.currency || 'INR');
        setScanDate(result.expense_date || new Date().toISOString().slice(0, 10));
        setView('review');
      } else {
        setView('scan');
      }
    } catch (e) {
      toast({ title: 'Scan failed', description: (e as Error).message, variant: 'destructive' });
      setView('home');
    } finally {
      setScanning(false);
    }
  }, [toast]);

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => { void processImage(reader.result as string); };
    reader.readAsDataURL(file);
  };

  const sym = useMemo(() => currencySymbol(summary?.currency ?? 'INR'), [summary?.currency]);
  const multiCurrency = (summary?.currencies?.length ?? 0) > 1;
  const goBackToApp = () => { window.location.href = '/app/home'; };

  // ── HOME VIEW ────────────────────────────────────────────────────────────
  if (view === 'home') {
    return (
      <div className="min-h-screen bg-[#F5F5F0] pb-28">
        <div className="relative overflow-hidden bg-gradient-to-br from-fuchsia-600 to-purple-700 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-6 px-6">
          <div className="pointer-events-none absolute -top-12 -right-12 w-44 h-44 rounded-full bg-white/10 blur-2xl" />
          <div className="pointer-events-none absolute top-16 -left-10 w-32 h-32 rounded-full bg-white/10 blur-xl" />
          <button onClick={goBackToApp} className="flex items-center gap-1 text-white/80 text-sm mb-2">
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
          <h1 className="text-2xl font-extrabold text-white flex items-center gap-2">
            <Wallet className="w-6 h-6" /> Household Expenses
          </h1>
          <p className="text-white/80 text-xs mt-1">Track rent, bills, helpers and other monthly outgoings</p>
        </div>

        <div className="px-4 -mt-3">
          {/* Month selector + total */}
          <Card className="rounded-3xl bg-card/90 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)]">
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-3">
                <button
                  onClick={() => setMonth(m => shiftMonth(m, -1))}
                  className="w-8 h-8 rounded-full bg-muted flex items-center justify-center"
                  aria-label="Previous month"
                ><ChevronLeft className="w-4 h-4" /></button>
                <div className="text-center">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">{fmtMonth(month)}</p>
                  {multiCurrency ? (
                    <div className="flex flex-col gap-0.5">
                      {summary!.currencies.map(c => (
                        <p key={c.currency} className="text-xl font-extrabold text-foreground leading-tight">
                          {currencySymbol(c.currency)}{c.total.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p className="text-2xl font-extrabold text-foreground">
                      {sym}{(summary?.total ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                    </p>
                  )}
                  <p className="text-[10px] text-muted-foreground">{summary?.count ?? 0} entries</p>
                </div>
                <button
                  onClick={() => setMonth(m => shiftMonth(m, 1))}
                  disabled={month >= thisMonth()}
                  className="w-8 h-8 rounded-full bg-muted flex items-center justify-center disabled:opacity-30"
                  aria-label="Next month"
                ><ChevronRight className="w-4 h-4" /></button>
              </div>
              {summary && summary.currencies.length > 0 && (
                <div className="space-y-3">
                  {summary.currencies.map(bucket => (
                    <div key={bucket.currency}>
                      {multiCurrency && (
                        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                          {bucket.currency} · {currencySymbol(bucket.currency)}{bucket.total.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                        </p>
                      )}
                      <div className="space-y-1.5">
                        {bucket.categories.slice(0, 6).map(c => {
                          const pct = bucket.total > 0 ? (c.total / bucket.total) * 100 : 0;
                          return (
                            <div key={c.category}>
                              <div className="flex justify-between text-xs mb-0.5">
                                <span className="font-semibold text-foreground">{c.category}</span>
                                <span className="text-muted-foreground">
                                  {currencySymbol(bucket.currency)}{c.total.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                                  <span className="ml-1 text-[10px]">({Math.round(pct)}%)</span>
                                </span>
                              </div>
                              <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                                <div className={`h-full ${colorFor(c.category)}`} style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Add buttons */}
          <div className="grid grid-cols-2 gap-2 mt-3">
            <Button onClick={() => cameraRef.current?.click()} className="rounded-2xl h-14 bg-fuchsia-600 hover:bg-fuchsia-700 text-white font-semibold gap-1.5 active:scale-[0.97] transition-transform">
              <Camera className="w-4 h-4" /> Scan note
            </Button>
            <Button onClick={() => fileRef.current?.click()} variant="outline" className="rounded-2xl h-14 font-semibold gap-1.5">
              <Upload className="w-4 h-4" /> Upload
            </Button>
          </div>
          <Button onClick={() => { setEditedLines([{ category: 'Rent', amount: 0, description: '' }]); setScanCurrency('INR'); setScanDate(new Date().toISOString().slice(0, 10)); setView('manual'); }}
            variant="outline" className="w-full rounded-2xl h-12 mt-2 font-semibold gap-1.5 border-dashed">
            <Plus className="w-4 h-4" /> Add manually
          </Button>

          {/* Entries list */}
          <h2 className="font-bold text-foreground mt-5 mb-2 text-sm flex items-center gap-1.5">
            <Receipt className="w-4 h-4" /> Entries this month
          </h2>
          {rowsLoading ? (
            <div className="space-y-2">
              {[0, 1, 2].map(i => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}
            </div>
          ) : rowsError ? (
            <Card className="rounded-2xl border-dashed border-2 border-border bg-transparent shadow-none">
              <CardContent className="p-6 text-center">
                <Wallet className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm font-semibold text-foreground">Couldn’t load your expenses</p>
                <p className="text-xs text-muted-foreground mt-1 mb-3">Check your connection and try again — your data is safe.</p>
                <button onClick={() => refetchRows()} className="px-4 py-2 rounded-full bg-[#E65100] text-white text-xs font-semibold active:scale-95">Try again</button>
              </CardContent>
            </Card>
          ) : !rows || rows.length === 0 ? (
            <Card className="rounded-2xl border-dashed border-2 border-border bg-transparent shadow-none">
              <CardContent className="p-6 text-center">
                <Wallet className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm font-semibold text-foreground">No expenses for {fmtMonth(month)}</p>
                <p className="text-xs text-muted-foreground mt-1">Scan a note or add an entry manually to get started.</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {rows.map(r => (
                <Card key={r.id} className="rounded-3xl bg-card/90 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)]">
                  <CardContent className="p-3 flex items-center gap-3">
                    <span className={`w-2 h-12 rounded-full ${colorFor(r.category)} flex-shrink-0`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="font-semibold text-sm truncate">{r.category}</p>
                        {r.source === 'scan' && (
                          <span className="text-[9px] bg-fuchsia-100 text-fuchsia-700 px-1.5 py-0.5 rounded-full font-bold uppercase tracking-wider">scan</span>
                        )}
                      </div>
                      {r.description && <p className="text-[11px] text-muted-foreground truncate">{r.description}</p>}
                      <p className="text-[10px] text-muted-foreground">{new Date(r.expense_date).toLocaleDateString()}</p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="font-bold text-sm text-foreground">
                        {currencySymbol(r.currency)}{Number(r.amount).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                      </p>
                      <button
                        onClick={() => deleteMutation.mutate(r.id)}
                        className="text-[11px] text-muted-foreground hover:text-red-600 mt-0.5 inline-flex items-center gap-0.5"
                        aria-label="Delete"
                      ><Trash2 className="w-3 h-3" /></button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>

        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => e.target.files?.[0] && handleFile(e.target.files[0])} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => e.target.files?.[0] && handleFile(e.target.files[0])} />
      </div>
    );
  }

  // ── SCAN VIEW (loading or error) ─────────────────────────────────────────
  if (view === 'scan') {
    return (
      <div className="min-h-screen bg-[#F5F5F0] flex flex-col items-center justify-center px-6 pb-24">
        {imageDataUrl && (
          <img src={imageDataUrl} alt="Note" className="w-48 h-64 object-cover rounded-2xl shadow-lg mb-6" />
        )}
        {scanning ? (
          <div className="flex flex-col items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-fuchsia-100 flex items-center justify-center animate-pulse">
              <ScanLine className="w-8 h-8 text-fuchsia-600" />
            </div>
            <p className="text-base font-semibold">Reading your note…</p>
            <p className="text-xs text-muted-foreground text-center">Extracting categories and amounts</p>
          </div>
        ) : scanResult && !scanResult.valid ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center">
              <AlertTriangle className="w-8 h-8 text-red-500" />
            </div>
            <div>
              <p className="text-base font-bold text-red-600">No expenses found</p>
              <p className="text-sm text-muted-foreground mt-1">{scanResult.reason ?? 'Try a clearer photo.'}</p>
            </div>
            <Button onClick={() => { setScanResult(null); setView('home'); }} className="rounded-full">Try Again</Button>
          </div>
        ) : null}
      </div>
    );
  }

  // ── REVIEW / MANUAL VIEW (shared editor) ─────────────────────────────────
  if (view === 'review' || view === 'manual') {
    const isManual = view === 'manual';
    const total = editedLines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
    const updateLine = (idx: number, patch: Partial<ExpenseLine>) => {
      setEditedLines(prev => prev.map((l, i) => i === idx ? { ...l, ...patch } : l));
    };
    const removeLine = (idx: number) => setEditedLines(prev => prev.filter((_, i) => i !== idx));
    const addBlankLine = () =>
      setEditedLines(prev => [...prev, { category: 'Other', amount: 0, description: '' }]);
    const save = () => {
      const valid = editedLines
        .filter(l => Number(l.amount) > 0)
        .map(l => ({
          ...l,
          amount: Number(l.amount),
          currency: scanCurrency,
          expense_date: scanDate,
        }));
      if (valid.length === 0) {
        toast({ title: 'Nothing to save', description: 'Add at least one entry with an amount.', variant: 'destructive' });
        return;
      }
      saveMutation.mutate({ lines: valid, source: isManual ? 'manual' : 'scan' });
    };

    return (
      <div className="min-h-screen bg-[#F5F5F0] pb-28">
        <div className="relative overflow-hidden bg-gradient-to-br from-fuchsia-600 to-purple-700 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-6 px-6">
          <div className="pointer-events-none absolute -top-12 -right-12 w-44 h-44 rounded-full bg-white/10 blur-2xl" />
          <div className="pointer-events-none absolute top-16 -left-10 w-32 h-32 rounded-full bg-white/10 blur-xl" />
          <button onClick={() => setView('home')} className="flex items-center gap-1 text-white/80 text-sm mb-2">
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
          <h1 className="text-xl font-extrabold text-white">{isManual ? 'Add expenses' : 'Review extracted'}</h1>
          <div className="flex items-baseline gap-3 mt-2 text-white">
            <div>
              <p className="text-2xl font-extrabold">{currencySymbol(scanCurrency)}{total.toFixed(0)}</p>
              <p className="text-[10px] opacity-70">Total</p>
            </div>
            <div>
              <p className="text-2xl font-extrabold">{editedLines.length}</p>
              <p className="text-[10px] opacity-70">Lines</p>
            </div>
          </div>
        </div>

        {!isManual && imageDataUrl && (
          <div className="px-4 mt-3">
            <img src={imageDataUrl} alt="Note" className="max-h-32 rounded-xl shadow-sm mx-auto" />
          </div>
        )}

        <div className="px-4 mt-3 grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Date</label>
            <Input type="date" value={scanDate} onChange={e => setScanDate(e.target.value)} className="h-10 mt-1" />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Currency</label>
            <select value={scanCurrency} onChange={e => setScanCurrency(e.target.value)}
              className="w-full h-10 mt-1 px-3 rounded-md border border-input bg-background text-sm">
              {['INR', 'AED', 'USD', 'EUR', 'GBP', 'SGD', 'AUD', 'JPY'].map(c => <option key={c}>{c}</option>)}
            </select>
          </div>
        </div>

        <div className="px-4 mt-4 space-y-2">
          {editedLines.map((l, i) => (
            <Card key={i} className="rounded-3xl bg-card/90 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)]">
              <CardContent className="p-3 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Category</label>
                    <select value={l.category} onChange={e => updateLine(i, { category: e.target.value })}
                      className="w-full h-9 mt-0.5 px-2 rounded-md border border-input bg-background text-sm">
                      {CATEGORIES.map(c => <option key={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Amount</label>
                    <Input type="number" inputMode="decimal" min={0} step="0.01" value={l.amount}
                      onChange={e => updateLine(i, { amount: Number(e.target.value) })}
                      className="h-9 mt-0.5" />
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Note (optional)</label>
                  <Input value={l.description ?? ''} onChange={e => updateLine(i, { description: e.target.value })}
                    placeholder="e.g. West Village apt"
                    className="h-9 mt-0.5" />
                </div>
                {editedLines.length > 1 && (
                  <button onClick={() => removeLine(i)} className="text-[11px] text-red-600 inline-flex items-center gap-1">
                    <Trash2 className="w-3 h-3" /> Remove
                  </button>
                )}
              </CardContent>
            </Card>
          ))}
          <Button onClick={addBlankLine} variant="outline" className="w-full rounded-xl h-10 border-dashed gap-1.5">
            <Plus className="w-3.5 h-3.5" /> Add another line
          </Button>

          <Button onClick={save} disabled={saveMutation.isPending}
            className="w-full h-12 mt-2 rounded-2xl bg-fuchsia-600 hover:bg-fuchsia-700 text-white font-bold active:scale-[0.97] transition-transform">
            {saveMutation.isPending ? 'Saving…' : `Save ${editedLines.filter(l => Number(l.amount) > 0).length} expense${editedLines.filter(l => Number(l.amount) > 0).length === 1 ? '' : 's'}`}
          </Button>
        </div>
      </div>
    );
  }

  return null;
}

// Suppress unused import warning until the icon is used in a future iteration.
void Pencil;
