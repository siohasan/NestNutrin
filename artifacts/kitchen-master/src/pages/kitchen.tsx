import React, { useState, useMemo, useEffect } from 'react';
import { useGetKitchenItems, useCreateKitchenItem, useUpdateKitchenItem, useDeleteKitchenItem, useSeedKitchenProvisions, useGetProfile } from '@workspace/api-client-react';
import type { KitchenItem } from '@workspace/api-client-react';
import { Search, Plus, Trash2, Edit2, ScanLine, Sparkles, ChevronDown, ChevronRight, Tag } from 'lucide-react';
import { Link } from 'wouter';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import BarcodeScanner from '@/components/BarcodeScanner';
import IngredientPicker from '@/components/IngredientPicker';
import { lookupBarcode } from '@/lib/ingredientApi';
import { takeKitchenPrefill } from '@/lib/ingredientPrefill';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';
import { API_PREFIX } from '@/lib/apiBase';
import { lookupIngredientPrice, toBaseUnit, type PriceEntry } from '@/lib/mealCost';
import { currencyForCountry, profileCountry } from '@/lib/region';
import aedSymbolUrl from '@assets/IMG_2379_1778592803706.jpeg';

const CATEGORIES = ['All', 'Fresh Vegetables', 'Fresh Fruits', 'Dairy & Paneer', 'Grains & Rice', 'Dals & Pulses', 'Oils & Ghee', 'Spices & Masalas', 'Eggs, Meat & Fish', 'Dry Fruits & Nuts', 'Condiments'];
const UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'dozen', 'bunch', 'pc', 'box', 'packet'];

const CAT_EMOJIS: Record<string, string> = {
  'Fresh Vegetables': '🥦',
  'Fresh Fruits': '🍎',
  'Dairy & Paneer': '🥛',
  'Grains & Rice': '🌾',
  'Dals & Pulses': '🫘',
  'Oils & Ghee': '🫙',
  'Spices & Masalas': '🌿',
  'Eggs, Meat & Fish': '🍗',
  'Dry Fruits & Nuts': '🥜',
  'Condiments': '🧂',
};

interface ItemFormState {
  name: string;
  category: string;
  brand: string;
  qty: string;
  qty_unit: string;
  cat_emoji: string;
  price: string;
  price_unit: string;
}

const DEFAULT_FORM: ItemFormState = {
  name: '',
  category: 'Fresh Vegetables',
  brand: '',
  qty: '1',
  qty_unit: 'kg',
  cat_emoji: '🥦',
  price: '',
  price_unit: 'kg',
};

const PRICEBOOK_UNITS: string[] = ['kg', 'g', 'l', 'ml', 'piece', 'bunch', 'box', 'tray', 'packet', 'dozen', 'pack'];
const PB_CUSTOM_OPT = '__custom__';

function toPricebookUnit(u: string | null | undefined): string {
  const v = (u ?? '').toLowerCase().trim();
  if (PRICEBOOK_UNITS.includes(v)) return v;
  if (v === 'l') return 'l';
  if (v === 'pcs' || v === 'pc') return 'piece';
  return 'kg';
}

interface PricebookRow {
  id: string;
  user_id: string | null;
  ingredient_name: string;
  ingredient_key: string;
  price: number;
  unit: string;
  currency: string;
}

// Parse a unit string into a base unit + factor (how many base units in 1 of the unit).
// Examples:
//   "kg"            → { baseUnit: 'g',  factor: 1000 }      → ₹X per kg → X/1000 per g
//   "25 kg"         → { baseUnit: 'g',  factor: 25000 }     → ₹X per 25-kg sack → X/25000 per g
//   "500g pack"     → { baseUnit: 'g',  factor: 500 }
//   "1L bottle"     → { baseUnit: 'ml', factor: 1000 }
//   "piece", "tray" → { baseUnit: 'pc', factor: 1 }
function parsePricebookUnit(u: string): { baseUnit: 'g' | 'ml' | 'pc'; factor: number } {
  const s = u.toLowerCase().trim();
  // Try "<n> <kg|g|l|ml>" pattern (with optional trailing label like "pack/bottle/sack")
  const m = s.match(/(\d+(?:\.\d+)?)\s*(kg|g|l|ml)\b/);
  if (m) {
    const n = parseFloat(m[1]);
    const u2 = m[2];
    if (u2 === 'kg') return { baseUnit: 'g', factor: n * 1000 };
    if (u2 === 'g')  return { baseUnit: 'g', factor: n };
    if (u2 === 'l')  return { baseUnit: 'ml', factor: n * 1000 };
    if (u2 === 'ml') return { baseUnit: 'ml', factor: n };
  }
  // Plain presets
  if (s === 'kg') return { baseUnit: 'g',  factor: 1000 };
  if (s === 'g')  return { baseUnit: 'g',  factor: 1 };
  if (s === 'l')  return { baseUnit: 'ml', factor: 1000 };
  if (s === 'ml') return { baseUnit: 'ml', factor: 1 };
  if (s === 'dozen') return { baseUnit: 'pc', factor: 12 };
  // piece, bunch, box, tray, packet, pack, unknown → 1 base pc
  return { baseUnit: 'pc', factor: 1 };
}

export default function Kitchen() {
  const [search, setSearch] = useState('');
  const [expandedCats, setExpandedCats] = useState<Set<string>>(new Set());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editItem, setEditItem] = useState<KitchenItem | null>(null);
  const [form, setForm] = useState<ItemFormState>(DEFAULT_FORM);
  const { toast } = useToast();

  const { data: items, isLoading, refetch } = useGetKitchenItems({
    search: search || undefined,
  });

  // ── Live rates: pull the user's receipt-derived ledger so each kitchen
  // row can show ₹/AED per unit + line total, using the same waterfall the
  // planner uses for meal cost. Defaults to seed prices when no receipts.
  const { data: profile } = useGetProfile();
  const [receiptLedger, setReceiptLedger] = useState<PriceEntry[]>([]);
  const [pricebook, setPricebook] = useState<PricebookRow[]>([]);
  const [priceCurrency, setPriceCurrency] = useState<string>('INR');
  useEffect(() => {
    setPriceCurrency(currencyForCountry(profileCountry(profile)).code);
  }, [profile]);

  const loadPrices = React.useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return;
      const BASE = API_PREFIX;
      const headers = { Authorization: `Bearer ${session.access_token}` };
      const [ipRes, pbRes] = await Promise.all([
        fetch(`${BASE}/api/ingredient-prices`, { headers }),
        fetch(`${BASE}/api/pricebook`, { headers }),
      ]);
      if (ipRes.ok) {
        const data = await ipRes.json() as { prices: PriceEntry[] };
        setReceiptLedger(data.prices ?? []);
        if (data.prices?.[0]?.currency) setPriceCurrency(data.prices[0].currency);
      }
      if (pbRes.ok) {
        const rows = await pbRes.json() as PricebookRow[];
        setPricebook(rows ?? []);
      }
    } catch { /* non-fatal — fall back to seed prices */ }
  }, []);

  useEffect(() => { void loadPrices(); }, [loadPrices]);

  // Merge pricebook entries (as tier-2 PriceEntry) into the receipt ledger so
  // every provision with a saved price shows ₹/unit and a line total. Receipt
  // observations always win when both exist for the same name+baseUnit.
  const priceLedger = useMemo<PriceEntry[]>(() => {
    const have = new Set(receiptLedger.map(p => `${p.name.toLowerCase()}|${p.unit}`));
    const fromBook: PriceEntry[] = [];
    for (const r of pricebook) {
      // Skip price=0 sentinel rows (seeded from provision lists without a paid price yet).
      if (!Number.isFinite(r.price) || r.price <= 0) continue;
      const { baseUnit, factor } = parsePricebookUnit(r.unit);
      const unitPrice = factor > 0 ? r.price / factor : r.price;
      const key = `${r.ingredient_name.toLowerCase()}|${baseUnit}`;
      if (have.has(key)) continue;
      fromBook.push({
        name: r.ingredient_name,
        unit: baseUnit,
        unit_price: unitPrice,
        currency: r.currency,
        source: 'receipt',
        last_seen: new Date().toISOString().slice(0, 10),
        samples: 1,
        tier: 2,
      });
    }
    return [...receiptLedger, ...fromBook];
  }, [receiptLedger, pricebook]);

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
    if (priceCurrency === 'USD') return <>$</>;
    return <>₹</>;
  }, [priceCurrency]);

  /**
   * Resolve a (name, qty, unit) row → priced display values.
   * Returns null when the unit can't be mapped (box / packet / unknown).
   */
  function priceForItem(item: KitchenItem): {
    unitPrice: number;
    lineTotal: number;
    baseUnit: 'g' | 'ml' | 'pc';
    tier: 'exact' | 'stale' | 'default';
    source: string;
  } | null {
    const qty = Number(item.qty ?? 0);
    if (qty <= 0) return null;
    const base = toBaseUnit(qty, item.qty_unit ?? item.unit);
    if (!base) return null;
    const found = lookupIngredientPrice(item.name, base.unit, priceLedger, priceCurrency);
    if (!found) return null;
    return {
      unitPrice: found.unitPrice,
      lineTotal: found.unitPrice * base.qty,
      baseUnit: base.unit,
      tier: found.tier,
      source: found.source,
    };
  }

  function unitLabel(u: 'g' | 'ml' | 'pc'): string {
    return u === 'pc' ? 'pc' : u;
  }

  // Group items by category
  const grouped = useMemo(() => {
    const map = new Map<string, KitchenItem[]>();
    (items ?? []).forEach(item => {
      const cat = item.category ?? 'Other';
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(item);
    });
    // Sort groups by the canonical CATEGORIES order
    const catOrder = CATEGORIES.filter(c => c !== 'All');
    return Array.from(map.entries()).sort(([a], [b]) => {
      const ai = catOrder.indexOf(a);
      const bi = catOrder.indexOf(b);
      if (ai === -1 && bi === -1) return a.localeCompare(b);
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });
  }, [items]);

  function toggleCat(cat: string) {
    setExpandedCats(prev => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  }

  const createItem = useCreateKitchenItem();
  const updateItem = useUpdateKitchenItem();
  const deleteItem = useDeleteKitchenItem();
  const seedProvisions = useSeedKitchenProvisions();

  function openAdd() {
    setEditItem(null);
    setForm(DEFAULT_FORM);
    setSheetOpen(true);
  }

  // Barcode scanning → prefill the add sheet from the shared ingredient library.
  const [scanOpen, setScanOpen] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);

  async function handleScanned(code: string) {
    setScanOpen(false);
    setScanBusy(true);
    try {
      const res = await lookupBarcode(code);
      const name = res.ingredient?.name ?? res.name ?? '';
      const brand = res.ingredient?.aliases?.[0] ?? '';
      setEditItem(null);
      setForm({ ...DEFAULT_FORM, name, brand });
      setSheetOpen(true);
      if (!name) {
        toast({ title: 'Product not recognised — fill the details manually' });
      }
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Lookup failed', variant: 'destructive' });
    } finally {
      setScanBusy(false);
    }
  }

  // Hand-off from the Home barcode sheet ("Add to Kitchen").
  useEffect(() => {
    const p = takeKitchenPrefill();
    if (p?.name) {
      setEditItem(null);
      setForm({ ...DEFAULT_FORM, name: p.name, brand: p.brand ?? '' });
      setSheetOpen(true);
    }
  }, []);

  async function savePriceIfSet(name: string) {
    const trimmed = name.trim();
    const priceNum = Number(form.price);
    if (!trimmed || !form.price.trim() || !Number.isFinite(priceNum) || priceNum < 0) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return;
      const BASE = API_PREFIX;
      await fetch(`${BASE}/api/pricebook`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ingredient_name: trimmed,
          price: priceNum,
          unit: form.price_unit,
          currency: priceCurrency,
        }),
      });
      await loadPrices();
    } catch { /* non-fatal */ }
  }

  function openEdit(item: KitchenItem) {
    setEditItem(item);
    const existing = pricebook.find(
      p => p.ingredient_name.toLowerCase().trim() === item.name.toLowerCase().trim(),
    );
    setForm({
      name: item.name,
      category: item.category ?? 'Fresh Vegetables',
      brand: item.brand ?? '',
      qty: String(item.qty ?? 1),
      qty_unit: item.qty_unit ?? item.unit ?? 'kg',
      cat_emoji: item.cat_emoji ?? CAT_EMOJIS[item.category ?? ''] ?? '📦',
      price: existing ? String(existing.price) : '',
      price_unit: existing ? existing.unit : toPricebookUnit(item.qty_unit ?? item.unit),
    });
    setSheetOpen(true);
  }

  function handleCategoryChange(cat: string) {
    setForm(f => ({
      ...f,
      category: cat,
      cat_emoji: CAT_EMOJIS[cat] ?? '📦',
    }));
  }

  async function handleSave() {
    if (!form.name.trim()) {
      toast({ title: 'Name is required', variant: 'destructive' });
      return;
    }
    const payload = {
      name: form.name.trim(),
      category: form.category,
      brand: form.brand.trim() || undefined,
      qty: parseFloat(form.qty) || 1,
      qty_unit: form.qty_unit,
      cat_emoji: form.cat_emoji,
    };

    if (editItem) {
      updateItem.mutate(
        { id: editItem.id, data: payload },
        {
          onSuccess: async () => {
            await savePriceIfSet(payload.name);
            toast({ title: `${form.name} updated` });
            setSheetOpen(false);
            void refetch();
          },
          onError: () => toast({ title: 'Failed to update item', variant: 'destructive' }),
        }
      );
    } else {
      createItem.mutate(
        { data: payload },
        {
          onSuccess: async () => {
            await savePriceIfSet(payload.name);
            toast({ title: `${form.name} added to kitchen` });
            setSheetOpen(false);
            void refetch();
          },
          onError: () => toast({ title: 'Failed to add item', variant: 'destructive' }),
        }
      );
    }
  }

  function handleDelete(item: KitchenItem) {
    deleteItem.mutate(
      { id: item.id },
      {
        onSuccess: () => {
          toast({ title: `${item.name} removed` });
          void refetch();
        },
        onError: () => toast({ title: 'Failed to remove item', variant: 'destructive' }),
      }
    );
  }

  function handleSeedProvisions() {
    seedProvisions.mutate(
      undefined,
      {
        onSuccess: (result) => {
          toast({
            title: result.inserted > 0 ? `${result.inserted} provisions added!` : 'Already stocked up',
            description: result.message,
          });
          void refetch();
        },
        onError: () => toast({ title: 'Failed to add provisions', variant: 'destructive' }),
      }
    );
  }

  return (
    <div className="flex flex-col min-h-full pb-24 bg-background">
      {/* ── Header ── */}
      <div className="bg-card/70 backdrop-blur-xl border-b border-border/40 px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-2 sticky top-0 z-20">
        <div className="flex items-center gap-1.5 mb-2 flex-wrap">
          <Link href="/app/receipts">
            <Button variant="outline" size="sm" className="h-7 rounded-full text-[11px] gap-1 px-2.5 border-secondary/40 text-secondary hover:bg-secondary/10 flex-shrink-0">
              <ScanLine size={12} />
              SpendLens
            </Button>
          </Link>
          <Link href="/app/pricebook">
            <Button variant="outline" size="sm" className="h-7 rounded-full text-[11px] gap-1 px-2.5 border-amber-400 text-amber-700 hover:bg-amber-50 flex-shrink-0">
              <Tag size={12} />
              Prices
            </Button>
          </Link>
          <button
            onClick={handleSeedProvisions}
            disabled={seedProvisions.isPending}
            title="Add Standard Provisions"
            className="h-7 rounded-full text-[11px] gap-1 px-2.5 border border-secondary/30 text-secondary hover:bg-secondary/10 flex items-center flex-shrink-0 disabled:opacity-50"
          >
            <Sparkles size={12} />
            {seedProvisions.isPending ? 'Adding…' : '+ Provisions'}
          </button>
          <button
            onClick={() => setScanOpen(true)}
            disabled={scanBusy}
            title="Scan a product barcode"
            className="h-7 rounded-full text-[11px] gap-1 px-2.5 border border-emerald-400 text-emerald-700 hover:bg-emerald-50 flex items-center flex-shrink-0 disabled:opacity-50"
          >
            <ScanLine size={12} />
            {scanBusy ? 'Scanning…' : 'Scan'}
          </button>
          <Badge variant="secondary" className="bg-primary/20 text-secondary border-none flex-shrink-0">
            {items?.length ?? 0} Items
          </Badge>
        </div>

        <div className="relative flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search kitchen..."
              className="w-full pl-11 h-10 rounded-full border-border bg-muted/50 focus-visible:ring-secondary text-sm"
            />
          </div>
          <Button
            onClick={openAdd}
            className="h-10 w-10 rounded-full bg-secondary hover:bg-accent text-white p-0 flex-shrink-0 shadow-md"
          >
            <Plus size={20} />
          </Button>
        </div>
      </div>

      {/* ── Category accordion ── */}
      <div className="px-5 mt-4 space-y-2 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0 lg:items-start">
        {isLoading ? (
          Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-2xl" />
          ))
        ) : !items || items.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground">
            <div className="text-4xl mb-4 opacity-50">🥬</div>
            <p className="font-medium">Your kitchen is empty.</p>
            <p className="text-sm mt-2 px-6">Tap "Add Standard Indian Provisions" to stock up, or tap + to add individually.</p>
          </div>
        ) : (
          grouped.map(([cat, catItems]) => {
            const isOpen = expandedCats.has(cat);
            const emoji = CAT_EMOJIS[cat] ?? '📦';
            return (
              <div key={cat} className="rounded-3xl overflow-hidden border border-border/40 bg-card/90 shadow-[0_8px_24px_rgba(0,0,0,0.06)]">
                {/* Category header row */}
                <button
                  onClick={() => toggleCat(cat)}
                  className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-muted/30 transition-all duration-150 active:scale-[0.98]"
                >
                  <div className="w-10 h-10 rounded-xl bg-primary/15 flex items-center justify-center text-xl flex-shrink-0">
                    {emoji}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-sm text-foreground leading-tight">{cat}</p>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="min-w-[28px] h-7 rounded-full bg-secondary/15 text-secondary text-xs font-bold flex items-center justify-center px-2">
                      {catItems.length}
                    </span>
                    {isOpen
                      ? <ChevronDown size={16} className="text-muted-foreground" />
                      : <ChevronRight size={16} className="text-muted-foreground" />
                    }
                  </div>
                </button>

                {/* Items — visible when expanded */}
                {isOpen && (
                  <div className="border-t border-border divide-y divide-border/60">
                    {catItems.map(item => {
                      const priced = priceForItem(item);
                      const tierTone = priced?.tier === 'exact'
                        ? 'text-emerald-700'
                        : priced?.tier === 'stale'
                        ? 'text-amber-700'
                        : 'text-muted-foreground';
                      const tierIcon = priced?.tier === 'exact' ? '✅' : priced?.tier === 'stale' ? '🟡' : priced?.tier === 'default' ? '🟠' : '';
                      return (
                        <div key={item.id} className="flex items-center gap-3 px-4 py-3 bg-card">
                          <div className="flex-1 min-w-0">
                            <h4 className="font-semibold text-sm text-foreground truncate">{item.name}</h4>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {item.brand && (
                                <p className="text-[11px] text-muted-foreground truncate">{item.brand}</p>
                              )}
                              {priced && (
                                <p className={`text-[11px] font-medium ${tierTone}`} title={priced.source}>
                                  {tierIcon} {renderMark()}{priced.unitPrice.toFixed(priced.baseUnit === 'pc' ? 2 : 3)}/{unitLabel(priced.baseUnit)}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-3 flex-shrink-0">
                            <div className="text-right leading-tight">
                              <div>
                                <span className="font-bold text-secondary">{item.qty}</span>
                                <span className="text-xs text-muted-foreground ml-1">{item.qty_unit ?? item.unit}</span>
                              </div>
                              {priced && (
                                <div className="text-[11px] font-semibold text-foreground tabular-nums mt-0.5">
                                  {renderMark()}{priced.lineTotal.toFixed(2)}
                                </div>
                              )}
                            </div>
                            <button
                              className="text-muted-foreground hover:text-primary transition-colors p-1"
                              onClick={() => openEdit(item)}
                              aria-label="Edit item"
                            >
                              <Edit2 size={14} />
                            </button>
                            <button
                              className="text-muted-foreground hover:text-destructive transition-colors p-1"
                              onClick={() => handleDelete(item)}
                              aria-label="Delete item"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <BarcodeScanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onScan={(code) => void handleScanned(code)}
        title="Scan to add provisions"
      />

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" className="rounded-t-[24px] max-h-[90vh] overflow-y-auto">
          <SheetHeader className="mb-6">
            <SheetTitle className="text-xl font-bold">
              {editItem ? 'Edit Item' : 'Add to Kitchen'}
            </SheetTitle>
          </SheetHeader>

          <div className="space-y-4">
            {!editItem && (
              <div>
                <Label className="text-sm font-semibold mb-2 block">Search shared library</Label>
                <IngredientPicker
                  placeholder="Search ingredients…"
                  onSelect={(ing) =>
                    setForm(f => ({ ...f, name: ing.name, brand: ing.aliases?.[0] ?? f.brand }))
                  }
                />
              </div>
            )}

            <div>
              <Label className="text-sm font-semibold mb-2 block">Item Name *</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Basmati Rice"
                className="h-12 rounded-xl"
              />
            </div>

            <div>
              <Label className="text-sm font-semibold mb-2 block">Category</Label>
              <Select value={form.category} onValueChange={handleCategoryChange}>
                <SelectTrigger className="h-12 rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.filter(c => c !== 'All').map(c => (
                    <SelectItem key={c} value={c}>
                      {CAT_EMOJIS[c]} {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-sm font-semibold mb-2 block">Brand (optional)</Label>
              <Input
                value={form.brand}
                onChange={(e) => setForm(f => ({ ...f, brand: e.target.value }))}
                placeholder="Leave blank for generic"
                className="h-12 rounded-xl"
              />
            </div>

            <div className="flex gap-3">
              <div className="flex-1">
                <Label className="text-sm font-semibold mb-2 block">Quantity in Stock</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.1"
                  value={form.qty}
                  onChange={(e) => setForm(f => ({ ...f, qty: e.target.value }))}
                  className="h-12 rounded-xl"
                />
              </div>
              <div className="flex-1">
                <Label className="text-sm font-semibold mb-2 block">Unit</Label>
                <Select value={form.qty_unit} onValueChange={(v) => setForm(f => ({ ...f, qty_unit: v }))}>
                  <SelectTrigger className="h-12 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {UNITS.map(u => (
                      <SelectItem key={u} value={u}>{u}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex gap-3">
              <div className="flex-1">
                <Label className="text-sm font-semibold mb-2 block">
                  Price <span className="text-muted-foreground font-normal">(optional)</span>
                </Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  placeholder={`per ${form.price_unit}`}
                  value={form.price}
                  onChange={(e) => setForm(f => ({ ...f, price: e.target.value }))}
                  className="h-12 rounded-xl"
                />
              </div>
              <div className="flex-1">
                <Label className="text-sm font-semibold mb-2 block">Per</Label>
                <Select
                  value={PRICEBOOK_UNITS.includes(form.price_unit) ? form.price_unit : PB_CUSTOM_OPT}
                  onValueChange={(v) => {
                    if (v === PB_CUSTOM_OPT) {
                      const custom = window.prompt(
                        'Enter custom unit (e.g. "25 kg", "500g pack", "1L bottle")',
                        form.price_unit,
                      );
                      if (custom && custom.trim()) {
                        setForm(f => ({ ...f, price_unit: custom.trim().toLowerCase() }));
                      }
                    } else {
                      setForm(f => ({ ...f, price_unit: v }));
                    }
                  }}
                >
                  <SelectTrigger className="h-12 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRICEBOOK_UNITS.map(u => (
                      <SelectItem key={u} value={u}>{u}</SelectItem>
                    ))}
                    {!PRICEBOOK_UNITS.includes(form.price_unit) && (
                      <SelectItem value={form.price_unit}>{form.price_unit}</SelectItem>
                    )}
                    <SelectItem value={PB_CUSTOM_OPT}>Custom…</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <Button
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => setSheetOpen(false)}
              >
                Cancel
              </Button>
              <Button
                className="flex-1 h-12 rounded-xl bg-secondary hover:bg-accent text-white font-semibold active:scale-[0.97] transition-transform"
                onClick={handleSave}
                disabled={createItem.isPending || updateItem.isPending}
              >
                {editItem ? 'Update' : 'Add Item'}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
