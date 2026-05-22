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
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';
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
}

const DEFAULT_FORM: ItemFormState = {
  name: '',
  category: 'Fresh Vegetables',
  brand: '',
  qty: '1',
  qty_unit: 'kg',
  cat_emoji: '🥦',
};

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
  const [priceLedger, setPriceLedger] = useState<PriceEntry[]>([]);
  const [priceCurrency, setPriceCurrency] = useState<string>('INR');
  useEffect(() => {
    setPriceCurrency(currencyForCountry(profileCountry(profile)).code);
  }, [profile]);
  useEffect(() => {
    async function load() {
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
        if (data.prices?.[0]?.currency) setPriceCurrency(data.prices[0].currency);
      } catch { /* non-fatal — fall back to seed prices */ }
    }
    void load();
  }, []);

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

  function openEdit(item: KitchenItem) {
    setEditItem(item);
    setForm({
      name: item.name,
      category: item.category ?? 'Fresh Vegetables',
      brand: item.brand ?? '',
      qty: String(item.qty ?? 1),
      qty_unit: item.qty_unit ?? item.unit ?? 'kg',
      cat_emoji: item.cat_emoji ?? CAT_EMOJIS[item.category ?? ''] ?? '📦',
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
          onSuccess: () => {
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
          onSuccess: () => {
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
      {},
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
      <div className="bg-white px-6 pt-12 pb-4 shadow-sm sticky top-0 z-20">
        <div className="flex justify-between items-center mb-1">
          <h1 className="text-2xl font-bold">My Kitchen</h1>
          <div className="flex items-center gap-2">
            <Link href="/app/receipts">
              <Button variant="outline" size="sm" className="h-8 rounded-full text-xs gap-1.5 border-secondary/40 text-secondary hover:bg-secondary/10">
                <ScanLine size={13} />
                SpendLens
              </Button>
            </Link>
            <Link href="/app/pricebook">
              <Button variant="outline" size="sm" className="h-8 rounded-full text-xs gap-1.5 border-amber-400 text-amber-700 hover:bg-amber-50">
                <Tag size={13} />
                Prices
              </Button>
            </Link>
            <Badge variant="secondary" className="bg-primary/20 text-secondary border-none">
              {items?.length ?? 0} Items
            </Badge>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground mb-3 leading-snug">
          <span className="font-semibold text-secondary">Snap. Predict.</span> Your perfect household provision intelligence.
        </p>

        <div className="relative mb-3 flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground h-5 w-5" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search kitchen..."
              className="w-full pl-12 h-12 rounded-full border-border bg-muted/50 focus-visible:ring-secondary"
            />
          </div>
          <Button
            onClick={openAdd}
            className="h-12 w-12 rounded-full bg-secondary hover:bg-accent text-white p-0 flex-shrink-0 shadow-md"
          >
            <Plus size={24} />
          </Button>
        </div>

        <Button
          variant="outline"
          size="sm"
          className="w-full h-9 rounded-full text-xs gap-1.5 border-secondary/30 text-secondary hover:bg-secondary/10"
          onClick={handleSeedProvisions}
          disabled={seedProvisions.isPending}
        >
          <Sparkles size={13} />
          {seedProvisions.isPending ? 'Adding...' : 'Add Standard Indian Provisions'}
        </Button>
      </div>

      {/* ── Category accordion ── */}
      <div className="px-5 mt-4 space-y-2">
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
              <div key={cat} className="rounded-2xl overflow-hidden border border-border bg-white shadow-sm">
                {/* Category header row */}
                <button
                  onClick={() => toggleCat(cat)}
                  className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-muted/30 transition-colors"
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
                        <div key={item.id} className="flex items-center gap-3 px-4 py-3 bg-white">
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

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" className="rounded-t-[24px] max-h-[90vh] overflow-y-auto">
          <SheetHeader className="mb-6">
            <SheetTitle className="text-xl font-bold">
              {editItem ? 'Edit Item' : 'Add to Kitchen'}
            </SheetTitle>
          </SheetHeader>

          <div className="space-y-4">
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

            <div className="flex gap-3 pt-2">
              <Button
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => setSheetOpen(false)}
              >
                Cancel
              </Button>
              <Button
                className="flex-1 h-12 rounded-xl bg-secondary hover:bg-accent text-white font-semibold"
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
