import React, { useState, useRef, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, Upload, X, Check, Trash2, ChevronDown, ChevronUp, ArrowLeft, BarChart3, Receipt, ScanLine, AlertTriangle, PackagePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';

// ─── types ────────────────────────────────────────────────────────────────────

interface ReceiptItemData {
  id?: string;
  receipt_id?: string;
  name: string;
  quantity: number;
  unit?: string;
  unit_price?: number;
  total_price?: number;
  is_provision: boolean;
  category?: string;
}

interface KitchenSync {
  added: number;
  updated: number;
}

interface ScanResult {
  valid: boolean;
  reason?: string;
  store_name?: string;
  location?: string;
  currency?: string;
  items?: ReceiptItemData[];
}

interface ReceiptScan {
  id: string;
  store_name?: string;
  location?: string;
  currency: string;
  scanned_at: string;
  status: string;
  items?: ReceiptItemData[];
  kitchen_sync?: KitchenSync;
}

interface MonthlySummaryItem {
  name: string;
  category?: string;
  total_quantity: number;
  total_price: number;
  purchase_count: number;
}

interface MonthlySummary {
  month: string;
  total_spent: number;
  currency: string;
  provision_items: MonthlySummaryItem[];
  non_provision_items: MonthlySummaryItem[];
}

// ─── api helpers ──────────────────────────────────────────────────────────────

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
  await fetch(path, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
}

// ─── currency symbol helper ───────────────────────────────────────────────────

function currencySymbol(code: string): string {
  const map: Record<string, string> = {
    INR: '₹', USD: '$', EUR: '€', GBP: '£', JPY: '¥', AED: 'د.إ', SGD: 'S$', AUD: 'A$',
  };
  return map[code] ?? code;
}

function fmtMonth(m: string): string {
  const [y, mo] = m.split('-');
  return new Date(Number(y), Number(mo) - 1).toLocaleString('default', { month: 'long', year: 'numeric' });
}

function kitchenSyncToast(sync: KitchenSync): { title: string; description: string } {
  if (sync.added === 0 && sync.updated === 0) {
    return { title: 'Receipt saved!', description: 'No new provisions to sync to kitchen.' };
  }
  const parts: string[] = [];
  if (sync.added > 0) parts.push(`${sync.added} new item${sync.added !== 1 ? 's' : ''} added`);
  if (sync.updated > 0) parts.push(`${sync.updated} item${sync.updated !== 1 ? 's' : ''} qty updated`);
  return {
    title: `Receipt saved · Kitchen updated!`,
    description: parts.join(', ') + ' in your kitchen stock.',
  };
}

// ─── views ────────────────────────────────────────────────────────────────────

type View = 'home' | 'scan' | 'review' | 'history' | 'summary';

export default function Receipts() {
  const [view, setView] = useState<View>('home');
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [editedItems, setEditedItems] = useState<ReceiptItemData[]>([]);
  const [summaryMonth, setSummaryMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [scanning, setScanning] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: receipts, isLoading: receiptsLoading } = useQuery({
    queryKey: ['receipts'],
    queryFn: () => apiGet<ReceiptScan[]>('/api/receipts'),
  });

  const { data: summary, isLoading: summaryLoading } = useQuery({
    queryKey: ['receipts-summary', summaryMonth],
    queryFn: () => apiGet<MonthlySummary>(`/api/receipts/summary?month=${summaryMonth}`),
    enabled: view === 'summary',
  });

  const saveMutation = useMutation({
    mutationFn: (data: { store_name?: string; location?: string; currency?: string; image_data_url?: string; items: ReceiptItemData[] }) =>
      apiPost<ReceiptScan>('/api/receipts', data),
    onSuccess: (saved) => {
      void qc.invalidateQueries({ queryKey: ['receipts'] });
      void qc.invalidateQueries({ queryKey: ['receipts-summary'] });
      void qc.invalidateQueries({ queryKey: ['/api/kitchen-items'] });
      const { title, description } = kitchenSyncToast(saved.kitchen_sync ?? { added: 0, updated: 0 });
      toast({ title, description });
      setScanResult(null);
      setImageDataUrl(null);
      setEditedItems([]);
      setView('history');
    },
    onError: (e) => toast({ title: 'Save failed', description: (e as Error).message, variant: 'destructive' }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/api/receipts/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['receipts'] });
      toast({ title: 'Receipt deleted' });
    },
  });

  const processImage = useCallback(async (dataUrl: string) => {
    setImageDataUrl(dataUrl);
    setScanning(true);
    setView('scan');
    try {
      const result = await apiPost<ScanResult>('/api/receipts/scan', { image_data_url: dataUrl });
      setScanResult(result);
      if (result.valid && result.items) {
        setEditedItems(result.items.map((it, i) => ({ ...it, id: String(i) })));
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
    reader.onload = (e) => {
      if (e.target?.result) void processImage(e.target.result as string);
    };
    reader.readAsDataURL(file);
  };

  const toggleProvision = (idx: number) => {
    setEditedItems(prev => prev.map((it, i) => i === idx ? { ...it, is_provision: !it.is_provision } : it));
  };

  const removeItem = (idx: number) => {
    setEditedItems(prev => prev.filter((_, i) => i !== idx));
  };

  const handleSave = () => {
    if (!scanResult) return;
    saveMutation.mutate({
      store_name: scanResult.store_name,
      location: scanResult.location,
      currency: scanResult.currency ?? 'INR',
      image_data_url: imageDataUrl ?? undefined,
      items: editedItems,
    });
  };

  // ── home view ────────────────────────────────────────────────────────────────
  if (view === 'home') {
    const recent = (receipts ?? []).slice(0, 3);
    return (
      <div className="min-h-screen bg-[#F5F5F0] pb-24">
        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 pt-14 pb-10 px-6">
          <h1 className="text-2xl font-bold text-white">Receipt Scanner</h1>
          <p className="text-emerald-100 text-sm mt-1">Snap a receipt · items auto-added to kitchen stock</p>
        </div>

        <div className="px-6 -mt-6 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => cameraInputRef.current?.click()}
              className="bg-white rounded-2xl p-5 flex flex-col items-center gap-2 shadow-sm border border-border/40 active:scale-95 transition-transform"
            >
              <div className="w-12 h-12 rounded-xl bg-emerald-100 flex items-center justify-center">
                <Camera className="w-6 h-6 text-emerald-600" />
              </div>
              <span className="text-sm font-semibold">Take Photo</span>
              <span className="text-[10px] text-muted-foreground text-center">Use camera</span>
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="bg-white rounded-2xl p-5 flex flex-col items-center gap-2 shadow-sm border border-border/40 active:scale-95 transition-transform"
            >
              <div className="w-12 h-12 rounded-xl bg-teal-100 flex items-center justify-center">
                <Upload className="w-6 h-6 text-teal-600" />
              </div>
              <span className="text-sm font-semibold">Upload</span>
              <span className="text-[10px] text-muted-foreground text-center">From gallery</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setView('history')}
              className="bg-white rounded-2xl p-4 flex items-center gap-3 shadow-sm border border-border/40 active:scale-95 transition-transform"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-100 flex items-center justify-center shrink-0">
                <Receipt className="w-5 h-5 text-blue-600" />
              </div>
              <div className="text-left">
                <div className="text-sm font-semibold">History</div>
                <div className="text-[10px] text-muted-foreground">{receipts?.length ?? 0} receipts</div>
              </div>
            </button>
            <button
              onClick={() => setView('summary')}
              className="bg-white rounded-2xl p-4 flex items-center gap-3 shadow-sm border border-border/40 active:scale-95 transition-transform"
            >
              <div className="w-10 h-10 rounded-xl bg-orange-100 flex items-center justify-center shrink-0">
                <BarChart3 className="w-5 h-5 text-orange-600" />
              </div>
              <div className="text-left">
                <div className="text-sm font-semibold">Summary</div>
                <div className="text-[10px] text-muted-foreground">Monthly report</div>
              </div>
            </button>
          </div>

          <a
            href="/app/expenses"
            className="bg-gradient-to-r from-fuchsia-600 to-purple-700 rounded-2xl p-4 flex items-center gap-3 shadow-sm active:scale-95 transition-transform"
          >
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5 text-white" />
            </div>
            <div className="text-left flex-1">
              <div className="text-sm font-bold text-white">Household Expenses</div>
              <div className="text-[11px] text-white/80">Rent, internet, maid · scan handwritten notes</div>
            </div>
            <span className="text-white/80 text-lg">›</span>
          </a>

          {recent.length > 0 && (
            <div className="mt-4">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-sm font-bold">Recent Receipts</h2>
                <button onClick={() => setView('history')} className="text-xs text-emerald-600 font-medium">See all</button>
              </div>
              <div className="space-y-2">
                {recent.map(r => (
                  <div key={r.id} className="bg-white rounded-xl p-3 flex items-center justify-between shadow-sm border border-border/30">
                    <div>
                      <div className="text-sm font-semibold">{r.store_name ?? 'Unknown Store'}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {r.location ?? ''} · {new Date(r.scanned_at).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-bold text-emerald-600">
                        {currencySymbol(r.currency)}{(r.items ?? []).reduce((s, it) => s + (it.total_price ?? 0), 0).toFixed(0)}
                      </div>
                      <div className="text-[10px] text-muted-foreground">{r.items?.length ?? 0} items</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={e => e.target.files?.[0] && handleFile(e.target.files[0])} />
        <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => e.target.files?.[0] && handleFile(e.target.files[0])} />
      </div>
    );
  }

  // ── scanning / processing view ────────────────────────────────────────────────
  if (view === 'scan') {
    return (
      <div className="min-h-screen bg-[#F5F5F0] flex flex-col items-center justify-center px-6 pb-24">
        {imageDataUrl && (
          <img src={imageDataUrl} alt="Receipt" className="w-48 h-64 object-cover rounded-2xl shadow-lg mb-6" />
        )}
        {scanning ? (
          <div className="flex flex-col items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center animate-pulse">
              <ScanLine className="w-8 h-8 text-emerald-600" />
            </div>
            <p className="text-base font-semibold">Analysing receipt…</p>
            <p className="text-xs text-muted-foreground text-center">Gemini is validating the image and extracting all items</p>
          </div>
        ) : scanResult && !scanResult.valid ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center">
              <AlertTriangle className="w-8 h-8 text-red-500" />
            </div>
            <div>
              <p className="text-base font-bold text-red-600">Not a valid receipt</p>
              <p className="text-sm text-muted-foreground mt-1">{scanResult.reason}</p>
            </div>
            <Button onClick={() => { setScanResult(null); setView('home'); }} className="rounded-full">
              Try Again
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  // ── review view ────────────────────────────────────────────────────────────────
  if (view === 'review' && scanResult) {
    const sym = currencySymbol(scanResult.currency ?? 'INR');
    const provisions = editedItems.filter(it => it.is_provision);
    const nonProvisions = editedItems.filter(it => !it.is_provision);
    const total = editedItems.reduce((s, it) => s + (it.total_price ?? (it.unit_price ?? 0) * it.quantity), 0);

    return (
      <div className="min-h-screen bg-[#F5F5F0] pb-32">
        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 pt-14 pb-8 px-6">
          <button onClick={() => setView('home')} className="flex items-center gap-1 text-emerald-100 text-sm mb-3">
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
          <h1 className="text-xl font-bold text-white">{scanResult.store_name ?? 'Receipt'}</h1>
          {scanResult.location && <p className="text-emerald-100 text-xs mt-0.5">{scanResult.location}</p>}
          <div className="mt-3 flex gap-3 text-white">
            <div>
              <div className="text-2xl font-extrabold">{sym}{total.toFixed(2)}</div>
              <div className="text-[10px] opacity-70">Total</div>
            </div>
            <div className="ml-4">
              <div className="text-2xl font-extrabold">{editedItems.length}</div>
              <div className="text-[10px] opacity-70">Items</div>
            </div>
          </div>
          {provisions.length > 0 && (
            <div className="mt-3 flex items-center gap-1.5 bg-white/20 rounded-xl px-3 py-1.5 w-fit">
              <PackagePlus className="w-3.5 h-3.5 text-white" />
              <span className="text-[11px] text-white font-medium">
                {provisions.length} provision{provisions.length !== 1 ? 's' : ''} will be added to kitchen on save
              </span>
            </div>
          )}
        </div>

        <div className="px-4 pt-4 space-y-4">
          {provisions.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <Badge className="bg-emerald-100 text-emerald-800 text-[10px] border-0">🛒 Provisions ({provisions.length})</Badge>
              </div>
              <div className="space-y-1.5">
                {editedItems.map((item, idx) => item.is_provision && (
                  <ItemRow key={idx} item={item} sym={sym} onToggle={() => toggleProvision(idx)} onRemove={() => removeItem(idx)} />
                ))}
              </div>
            </div>
          )}
          {nonProvisions.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <Badge className="bg-slate-100 text-slate-700 text-[10px] border-0">📦 Non-provisions ({nonProvisions.length})</Badge>
              </div>
              <div className="space-y-1.5">
                {editedItems.map((item, idx) => !item.is_provision && (
                  <ItemRow key={idx} item={item} sym={sym} onToggle={() => toggleProvision(idx)} onRemove={() => removeItem(idx)} />
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="fixed bottom-20 left-0 right-0 px-4 py-3 bg-white border-t border-border shadow-lg flex gap-3">
          <Button variant="outline" className="flex-1 rounded-full" onClick={() => setView('home')}>
            Discard
          </Button>
          <Button
            className="flex-2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold px-8"
            onClick={handleSave}
            disabled={saveMutation.isPending || editedItems.length === 0}
          >
            <Check className="w-4 h-4 mr-1" />
            {saveMutation.isPending ? 'Saving…' : `Save & Add to Kitchen`}
          </Button>
        </div>
      </div>
    );
  }

  // ── history view ───────────────────────────────────────────────────────────────
  if (view === 'history') {
    return (
      <div className="min-h-screen bg-[#F5F5F0] pb-24">
        <div className="bg-gradient-to-br from-blue-600 to-indigo-700 pt-14 pb-8 px-6">
          <button onClick={() => setView('home')} className="flex items-center gap-1 text-blue-100 text-sm mb-3">
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
          <h1 className="text-xl font-bold text-white">Receipt History</h1>
          <p className="text-blue-100 text-xs mt-1">{receipts?.length ?? 0} receipts stored</p>
        </div>
        <div className="px-4 pt-4 space-y-3">
          {receiptsLoading ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)
          ) : (receipts ?? []).length === 0 ? (
            <div className="text-center py-16 text-muted-foreground text-sm">No receipts yet. Scan one to get started!</div>
          ) : (
            (receipts ?? []).map(r => (
              <ReceiptCard
                key={r.id}
                receipt={r}
                onDelete={() => deleteMutation.mutate(r.id)}
                onKitchenSync={() => qc.invalidateQueries({ queryKey: ['/api/kitchen-items'] })}
              />
            ))
          )}
        </div>
      </div>
    );
  }

  // ── summary view ───────────────────────────────────────────────────────────────
  if (view === 'summary') {
    const sym = summary ? currencySymbol(summary.currency) : '₹';
    return (
      <div className="min-h-screen bg-[#F5F5F0] pb-24">
        <div className="bg-gradient-to-br from-orange-500 to-amber-600 pt-14 pb-8 px-6">
          <button onClick={() => setView('home')} className="flex items-center gap-1 text-orange-100 text-sm mb-3">
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
          <h1 className="text-xl font-bold text-white">Monthly Summary</h1>
          <div className="mt-3">
            <input
              type="month"
              value={summaryMonth}
              onChange={e => setSummaryMonth(e.target.value)}
              className="bg-white/20 text-white rounded-lg px-3 py-1.5 text-sm border-0 outline-none"
            />
          </div>
        </div>

        <div className="px-4 pt-4 space-y-4">
          {summaryLoading ? (
            <Skeleton className="h-40 rounded-2xl" />
          ) : summary ? (
            <>
              <Card className="border-0 shadow-sm">
                <CardContent className="p-4 text-center">
                  <div className="text-xs text-muted-foreground mb-1">{fmtMonth(summary.month)} — Total Spent</div>
                  <div className="text-4xl font-extrabold text-orange-600">{sym}{summary.total_spent.toFixed(2)}</div>
                </CardContent>
              </Card>

              {summary.provision_items.length > 0 && (
                <div>
                  <h3 className="text-sm font-bold text-emerald-700 mb-2 flex items-center gap-1.5">
                    🛒 Provisions <span className="font-normal text-muted-foreground">({summary.provision_items.length} types)</span>
                  </h3>
                  <Card className="border-0 shadow-sm">
                    <CardContent className="p-0 divide-y divide-border/50">
                      {summary.provision_items.map((it, i) => (
                        <div key={i} className="flex items-center justify-between px-4 py-2.5">
                          <div>
                            <div className="text-sm font-medium">{it.name}</div>
                            <div className="text-[10px] text-muted-foreground">
                              {it.category} · ×{it.total_quantity} · {it.purchase_count} purchase{it.purchase_count !== 1 ? 's' : ''}
                            </div>
                          </div>
                          <div className="text-sm font-bold text-emerald-700">{sym}{it.total_price.toFixed(2)}</div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </div>
              )}

              {summary.non_provision_items.length > 0 && (
                <div>
                  <h3 className="text-sm font-bold text-slate-600 mb-2 flex items-center gap-1.5">
                    📦 Other Items <span className="font-normal text-muted-foreground">({summary.non_provision_items.length} types)</span>
                  </h3>
                  <Card className="border-0 shadow-sm">
                    <CardContent className="p-0 divide-y divide-border/50">
                      {summary.non_provision_items.map((it, i) => (
                        <div key={i} className="flex items-center justify-between px-4 py-2.5">
                          <div>
                            <div className="text-sm font-medium">{it.name}</div>
                            <div className="text-[10px] text-muted-foreground">{it.category} · ×{it.total_quantity}</div>
                          </div>
                          <div className="text-sm font-bold text-slate-600">{sym}{it.total_price.toFixed(2)}</div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </div>
              )}

              {summary.provision_items.length === 0 && summary.non_provision_items.length === 0 && (
                <div className="text-center py-10 text-muted-foreground text-sm">No receipts for {fmtMonth(summary.month)}</div>
              )}
            </>
          ) : null}
        </div>
      </div>
    );
  }

  return null;
}

// ─── sub-components ───────────────────────────────────────────────────────────

function ItemRow({ item, sym, onToggle, onRemove }: {
  item: ReceiptItemData; sym: string;
  onToggle: () => void; onRemove: () => void;
}) {
  const price = item.total_price ?? (item.unit_price ?? 0) * item.quantity;
  return (
    <div className="bg-white rounded-xl px-3 py-2.5 flex items-center gap-2 shadow-sm border border-border/30">
      <button
        onClick={onToggle}
        title={item.is_provision ? 'Mark as non-provision' : 'Mark as provision'}
        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs transition-colors ${
          item.is_provision ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
        }`}
      >
        {item.is_provision ? '🛒' : '📦'}
      </button>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate">{item.name}</div>
        <div className="text-[10px] text-muted-foreground">
          {item.quantity}{item.unit ? ` ${item.unit}` : ''}{item.category ? ` · ${item.category}` : ''}
        </div>
      </div>
      <div className="text-sm font-bold text-right shrink-0">
        {price > 0 ? `${sym}${price.toFixed(2)}` : '—'}
      </div>
      <button onClick={onRemove} className="ml-1 text-muted-foreground hover:text-red-500 transition-colors">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

function ReceiptCard({ receipt, onDelete, onKitchenSync }: {
  receipt: ReceiptScan;
  onDelete: () => void;
  onKitchenSync: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { toast } = useToast();
  const sym = currencySymbol(receipt.currency);
  const total = (receipt.items ?? []).reduce((s, it) => s + (it.total_price ?? 0), 0);
  const provCount = (receipt.items ?? []).filter(it => it.is_provision).length;

  const syncMutation = useMutation({
    mutationFn: () => apiPost<{ added: number; updated: number; message: string }>(`/api/receipts/${receipt.id}/sync-kitchen`, {}),
    onSuccess: (result) => {
      onKitchenSync();
      const parts: string[] = [];
      if (result.added > 0) parts.push(`${result.added} new item${result.added !== 1 ? 's' : ''} added`);
      if (result.updated > 0) parts.push(`${result.updated} updated`);
      toast({
        title: parts.length > 0 ? 'Kitchen updated!' : 'Already synced',
        description: parts.length > 0 ? parts.join(', ') + ' in your kitchen stock.' : 'All provision items are already in your kitchen.',
      });
    },
    onError: (e) => toast({ title: 'Sync failed', description: (e as Error).message, variant: 'destructive' }),
  });

  return (
    <Card className="border-0 shadow-sm overflow-hidden">
      <CardContent className="p-0">
        <button
          onClick={() => setExpanded(e => !e)}
          className="w-full flex items-center px-4 py-3 gap-3 text-left"
        >
          <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center shrink-0">
            <Receipt className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold truncate">{receipt.store_name ?? 'Unknown Store'}</div>
            <div className="text-[10px] text-muted-foreground">
              {receipt.location ?? ''}{receipt.location ? ' · ' : ''}{new Date(receipt.scanned_at).toLocaleDateString()}
              {provCount > 0 ? ` · ${provCount} provisions` : ''}
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-sm font-bold text-emerald-700">{sym}{total.toFixed(0)}</div>
            <div className="text-[10px] text-muted-foreground">{receipt.items?.length ?? 0} items</div>
          </div>
          {expanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
        </button>

        {expanded && (
          <div className="border-t border-border/40 px-4 py-3 space-y-1.5">
            {(receipt.items ?? []).map((it, i) => (
              <div key={i} className="flex items-center justify-between text-xs py-1">
                <div className="flex items-center gap-1.5">
                  <span>{it.is_provision ? '🛒' : '📦'}</span>
                  <span className="font-medium">{it.name}</span>
                  {it.unit && <span className="text-muted-foreground">({it.quantity}{it.unit})</span>}
                </div>
                <span className="font-semibold">{it.total_price ? `${sym}${it.total_price.toFixed(2)}` : '—'}</span>
              </div>
            ))}

            <div className="pt-2 flex items-center gap-3">
              {provCount > 0 && (
                <button
                  onClick={() => syncMutation.mutate()}
                  disabled={syncMutation.isPending}
                  className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 hover:text-emerald-700 disabled:opacity-50"
                >
                  <PackagePlus className="w-3.5 h-3.5" />
                  {syncMutation.isPending ? 'Adding…' : 'Add to Kitchen'}
                </button>
              )}
              <button
                onClick={onDelete}
                className="flex items-center gap-1 text-[10px] text-red-500 hover:text-red-700 font-medium ml-auto"
              >
                <Trash2 className="w-3 h-3" /> Delete
              </button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
