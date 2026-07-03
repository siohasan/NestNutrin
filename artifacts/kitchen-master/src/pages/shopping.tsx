import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import {
  ChevronLeft,
  ShoppingBag,
  ExternalLink,
  Sparkles,
  Receipt as ReceiptIcon,
  RefreshCw,
  Plus,
  Minus,
  Check,
  Pencil,
  Trash2,
  ChevronDown,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { supabase } from '@/lib/supabase';
import { useGetProfile, useGetProvisionLists, useUpdateProvisionList, type ProvisionList, type ProvisionListItem } from '@workspace/api-client-react';
import { useToast } from '@/hooks/use-toast';
import { availableStores, profileCountry } from '@/lib/region';
import { usePreferredProviders, getProviderMeta, buildProviderUrl, type UAEProvider } from '@/lib/uaeProviders';
import ShoppingAssistant, { type ShoppingAssistantItem } from '@/components/ShoppingAssistant';
import PreferredProviderChips from '@/components/PreferredProviderChips';
import PreferredIndiaProviderChips from '@/components/PreferredIndiaProviderChips';
import PreferredLankaProviderChips from '@/components/PreferredLankaProviderChips';
import PreferredPakistanProviderChips from '@/components/PreferredPakistanProviderChips';
import PreferredChinaProviderChips from '@/components/PreferredChinaProviderChips';
import PreferredKsaProviderChips from '@/components/PreferredKsaProviderChips';
import PreferredQatarProviderChips from '@/components/PreferredQatarProviderChips';
import PreferredOmanProviderChips from '@/components/PreferredOmanProviderChips';
import PreferredUsaProviderChips from '@/components/PreferredUsaProviderChips';
import PreferredCanadaProviderChips from '@/components/PreferredCanadaProviderChips';

// Common grocery names offered as autocomplete in the manual list builder so
// new users (no receipt signal yet) can quickly type-ahead a cart.
const MANUAL_GROCERY_SUGGESTIONS = [
  'Rice', 'Wheat Flour', 'Toor Dal', 'Moong Dal', 'Chana Dal', 'Sugar', 'Salt',
  'Cooking Oil', 'Ghee', 'Milk', 'Curd', 'Paneer', 'Eggs', 'Bread', 'Butter',
  'Onion', 'Potato', 'Tomato', 'Garlic', 'Ginger', 'Green Chilli', 'Coriander',
  'Spinach', 'Carrot', 'Capsicum', 'Cauliflower', 'Apple', 'Banana', 'Lemon',
  'Tea', 'Coffee', 'Biscuits', 'Chicken', 'Fish', 'Mutton', 'Tomato Ketchup',
  'Turmeric Powder', 'Red Chilli Powder', 'Cumin', 'Mustard Seeds', 'Honey',
];

// India: instamart, blinkit. UAE: noon. Pack pricing is India-only (INR) so
// PackOffer.store is narrower than the partner Store type.
export type Store = 'instamart' | 'blinkit' | 'noon' | 'instashop';
type PackStore = 'instamart' | 'blinkit';

interface PackOffer {
  store: PackStore;
  pack_qty: number;
  pack_unit: string;
  packs_needed: number;
  unit_price: number;
  line_total: number;
}

interface Suggestion {
  name: string;
  category: string | null;
  unit: string;
  monthly_qty: number;
  on_hand_qty: number;
  suggested_qty: number;
  purchase_count: number;
  pack_offers: PackOffer[];
  instamart_url: string;
  blinkit_url: string;
  noon_url: string;
}

// Fixed display order for the category headers, mirroring the backend's
// product categories. Anything unrecognised is bucketed under "Other" and
// shown last.
const CATEGORY_ORDER = [
  'Protein',
  'Vegetables',
  'Fruits',
  'Dairy',
  'Staples',
  'Cooking Ingredients',
  'Ready-to-Eat / Snacks',
  'Beverages',
  'Cleaning & Household',
  'Personal Care',
];

function groupByCategory(items: Suggestion[]): { category: string; items: Suggestion[] }[] {
  const map = new Map<string, Suggestion[]>();
  for (const s of items) {
    const c = s.category?.trim() || 'Other';
    const bucket = map.get(c);
    if (bucket) bucket.push(s);
    else map.set(c, [s]);
  }
  const ordered: { category: string; items: Suggestion[] }[] = [];
  for (const c of CATEGORY_ORDER) {
    const bucket = map.get(c);
    if (bucket) {
      ordered.push({ category: c, items: bucket });
      map.delete(c);
    }
  }
  // Any leftover categories alphabetically, with "Other" pinned last.
  const rest = [...map.keys()].sort((a, b) =>
    a === 'Other' ? 1 : b === 'Other' ? -1 : a.localeCompare(b),
  );
  for (const c of rest) ordered.push({ category: c, items: map.get(c)! });
  return ordered;
}

// "Already stocked" can run to 70+ items. Showing every line at once buries the
// signal, so we collapse each category to a single tappable header (name + count)
// that expands to reveal its items on demand. Default collapsed.
function CollapsibleCategory({
  category,
  count,
  children,
}: {
  category: string;
  count: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-3xl border border-border/40 bg-card/90 shadow-[0_8px_24px_rgba(0,0,0,0.06)] overflow-hidden">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-muted/40 transition-colors"
        aria-expanded={open}
      >
        <span className="text-[13px] font-semibold text-foreground">
          {category}
          <span className="ml-1.5 text-muted-foreground font-normal">· {count}</span>
        </span>
        <ChevronDown
          size={16}
          className={`text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && <div className="px-2 pb-2 pt-0.5 space-y-2 border-t border-border">{children}</div>}
    </div>
  );
}

interface SuggestionsResponse {
  receipt_count: number;
  window_days: number;
  suggestions: Suggestion[];
}

async function authedFetch(path: string, init?: RequestInit) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? '';
  return fetch(path, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
}

// Fire-and-forget: records the click in the background. Caller MUST navigate
// immediately using the URL it already has — this never blocks the redirect.
export function trackShoppingClick(
  store: Store | string,
  itemName: string,
  source: 'shopping' | 'grocery_list' | 'bulk_basket',
): void {
  void authedFetch('/api/shopping/clicks', {
    method: 'POST',
    body: JSON.stringify({ store, item_name: itemName, source }),
  }).catch(() => {
    /* ignore — tracking failure must never break the redirect */
  });
}

export function buildPartnerUrl(store: Store, itemName: string): string {
  const q = encodeURIComponent(itemName.trim());
  const utm = 'utm_source=nestnutrin&utm_medium=app&utm_campaign=smart_shopping';
  if (store === 'instamart') return `https://www.swiggy.com/instamart/search?custom_back=true&query=${q}&${utm}`;
  // Noon Minutes — Noon's 15-minute grocery delivery vertical lives on its
  // own subdomain (minutes.noon.com), separate from the general Noon
  // marketplace. Linking here keeps the user inside the quick-commerce flow.
  // Trailing slash before the query is required — `/search?q=` 308-redirects
  // to `/search/?q=`, which sandboxed iframes / in-app webviews won't follow.
  if (store === 'noon') return `https://minutes.noon.com/uae-en/search/?q=${q}&${utm}`;
  // InstaShop — UAE grocery delivery aggregator (Delivery Hero). Their web
  // search URL takes a `query` param; we link there so the user can hand off
  // to either the website or the InstaShop app via deep-linking.
  if (store === 'instashop') return `https://www.instashop.com/en-ae/search?q=${q}&${utm}`;
  return `https://blinkit.com/s/?q=${q}&${utm}`;
}

export const STORE_LABEL: Record<Store, string> = {
  instamart: 'Instamart',
  blinkit: 'Blinkit',
  noon: 'Noon Minutes',
  instashop: 'InstaShop',
};

const fmtUnit = (qty: number, unit: string) => `${qty} ${unit}`;

function PackChip({
  store,
  itemName,
  source,
  partnerUrl,
  offer,
}: {
  store: PackStore;
  itemName: string;
  source: 'shopping';
  partnerUrl: string;
  offer: PackOffer;
}) {
  const label = STORE_LABEL[store];
  const cls =
    store === 'instamart'
      ? 'bg-orange-500 hover:bg-orange-600 text-white'
      : 'bg-yellow-400 hover:bg-yellow-500 text-yellow-900';
  return (
    <a
      href={partnerUrl}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackShoppingClick(store, itemName, source)}
      onAuxClick={() => trackShoppingClick(store, itemName, source)}
      className={`flex items-center justify-between gap-2 rounded-full pl-2.5 pr-2 py-1 text-[10px] font-bold transition-colors ${cls}`}
      title={`Buy on ${label}`}
    >
      <span className="flex items-center gap-1">
        {label}
        <ExternalLink size={9} />
      </span>
      <span className="text-[10px] font-semibold opacity-95">
        {offer.packs_needed > 0 && (
          <>
            {offer.packs_needed}×{fmtUnit(offer.pack_qty, offer.pack_unit)} ·{' '}
          </>
        )}
        ₹{offer.line_total > 0 ? offer.line_total : offer.unit_price}
      </span>
    </a>
  );
}

export default function Shopping() {
  const [data, setData] = useState<SuggestionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Record<string, boolean>>({});

  // Backend aggregates suggestions by `name|unit`, so identical names with
  // different units (e.g. "Milk" in `l` vs `ml`) are separate rows. Use the
  // same composite key client-side for selection state and React keys to
  // avoid checkbox/total collisions.
  const rowId = (s: Pick<Suggestion, 'name' | 'unit'>): string =>
    `${s.name}|${s.unit}`;

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authedFetch('/api/shopping/suggestions');
      if (!res.ok) {
        setError('Could not load suggestions');
        return;
      }
      const json = (await res.json()) as SuggestionsResponse;
      setData(json);
      // Default-on for every restock-needed item.
      const next: Record<string, boolean> = {};
      for (const s of json.suggestions) {
        if (s.suggested_qty > 0) next[rowId(s)] = true;
      }
      setSelected(next);
    } catch {
      setError('Network error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const restock = data?.suggestions.filter(s => s.suggested_qty > 0) ?? [];
  const stocked = data?.suggestions.filter(s => s.suggested_qty === 0) ?? [];

  const totals = useMemo(() => {
    let im = 0;
    let bl = 0;
    let count = 0;
    for (const s of restock) {
      if (!selected[rowId(s)]) continue;
      count += 1;
      for (const o of s.pack_offers) {
        if (o.store === 'instamart') im += o.line_total;
        if (o.store === 'blinkit') bl += o.line_total;
      }
    }
    return { im, bl, count };
  }, [restock, selected]);

  const cheaper: Store | null =
    totals.count === 0 ? null : totals.im === totals.bl ? null : totals.im < totals.bl ? 'instamart' : 'blinkit';
  const savings = totals.count === 0 ? 0 : Math.abs(totals.im - totals.bl);

  // Region-aware partner visibility — driven by the country saved on the
  // user's profile. India → Instamart + Blinkit, UAE → Noon, anywhere else
  // → all partners (so the user is never stuck without a checkout option).
  const { data: profile } = useGetProfile();

  // Add-to-cart wiring: append a Smart Shopping suggestion to the user's
  // current grocery list (My Cart). Resolves "current list" the same way
  // planner.tsx does — most recent week if none matches today.
  const { data: provisionLists, refetch: refetchProvision } = useGetProvisionLists();
  const updateProvisionList = useUpdateProvisionList();
  const { toast } = useToast();
  // Honour the exact list handed off from the planner (?list=<id>) so the cart
  // shown here matches what the user saw; fall back to the most recent list
  // when Smart Shopping is opened directly from the nav.
  const listIdFromUrl = new URLSearchParams(window.location.search).get('list');
  const currentList =
    (listIdFromUrl ? provisionLists?.find(l => l.id === listIdFromUrl) : undefined) ??
    provisionLists?.[0];
  // My Cart items (the planner's to-buy provision list) flow into the Smart
  // Shopping basket so the "Buy all" buttons here can check them out too.
  const cartItems = useMemo(
    () => (currentList?.items ?? []).filter(i => i.qty_to_buy > 0 && !i.purchased),
    [currentList],
  );
  // Basket size = unique items across My Cart + the selected restock picks.
  const basketCount = (() => {
    const seen = new Set<string>();
    for (const i of cartItems) seen.add(i.name.toLowerCase().trim());
    for (const s of restock) if (selected[rowId(s)]) seen.add(s.name.toLowerCase().trim());
    return seen.size;
  })();
  const [addedToCart, setAddedToCart] = useState<Record<string, boolean>>({});

  // When no provision list exists we create one on the fly. These refs make
  // that idempotent: createLockRef serializes the single create call so rapid
  // taps can't spawn duplicate lists, and newListRef caches the created list
  // (id + items) so subsequent adds merge into it before the query refetches.
  const createLockRef = useRef<Promise<void> | null>(null);
  const newListRef = useRef<{ id: string; items: ProvisionListItem[] } | null>(null);

  const mergeItem = (existing: ProvisionListItem[], newItem: ProvisionListItem): ProvisionListItem[] => {
    const lcName = newItem.name.toLowerCase().trim();
    const hit = existing.find(i => i.name.toLowerCase().trim() === lcName);
    return hit
      ? existing.map(i =>
          i === hit
            ? { ...i, qty_to_buy: i.qty_to_buy + newItem.qty_to_buy, purchased: false }
            : i,
        )
      : [...existing, newItem];
  };

  // Add a single item to the user's cart. When no provision list exists yet
  // (brand-new users with no generated weekly plan), create one on the fly via
  // the manual-create endpoint; otherwise merge into the current list.
  const pushItemToCart = async (newItem: ProvisionListItem): Promise<void> => {
    // Existing real list → merge + persist as usual.
    if (currentList?.id) {
      const next = mergeItem(currentList.items ?? [], newItem);
      await updateProvisionList.mutateAsync({ id: currentList.id, data: { items: next } });
      await refetchProvision();
      return;
    }

    // No list yet — ensure exactly one manual list is created (serialized).
    if (!newListRef.current && !createLockRef.current) {
      createLockRef.current = (async () => {
        const res = await authedFetch('/api/provision-lists', {
          method: 'POST',
          body: JSON.stringify({
            manual: true,
            week_start: new Date().toISOString().split('T')[0],
            items: [],
          }),
        });
        if (!res.ok) throw new Error('Could not create cart');
        const created = (await res.json()) as ProvisionList;
        newListRef.current = { id: created.id, items: created.items ?? [] };
      })();
    }
    if (createLockRef.current) {
      try {
        await createLockRef.current;
      } finally {
        createLockRef.current = null;
      }
    }

    const ref = newListRef.current;
    if (!ref) throw new Error('Could not create cart');
    ref.items = mergeItem(ref.items, newItem);
    await updateProvisionList.mutateAsync({ id: ref.id, data: { items: ref.items } });
    await refetchProvision();
  };

  const addSuggestionToCart = async (s: Suggestion) => {
    try {
      await pushItemToCart({
        name: s.name,
        category: s.category ?? 'Other',
        qty_needed: s.suggested_qty + s.on_hand_qty,
        qty_have: s.on_hand_qty,
        qty_to_buy: s.suggested_qty,
        unit: s.unit,
        purchased: false,
      });
      setAddedToCart(prev => ({ ...prev, [s.name]: true }));
      toast({ title: `Added ${s.name} to cart` });
    } catch {
      toast({ title: 'Failed to add', variant: 'destructive' });
    }
  };

  // ── Manual list builder (shown to new users with < 2 receipts) ──────────
  const [manualName, setManualName] = useState('');
  const [manualQty, setManualQty] = useState('1');
  const [manualUnit, setManualUnit] = useState('pcs');
  const [manualAdding, setManualAdding] = useState(false);
  const submitManualItem = async () => {
    const name = manualName.trim();
    const qty = parseFloat(manualQty);
    if (!name || !(qty > 0)) {
      toast({ title: 'Enter an item name and quantity', variant: 'destructive' });
      return;
    }
    setManualAdding(true);
    try {
      await pushItemToCart({
        name,
        category: 'Other',
        qty_needed: qty,
        qty_have: 0,
        qty_to_buy: qty,
        unit: manualUnit,
        purchased: false,
      });
      toast({ title: `Added ${name} to cart` });
      setManualName('');
      setManualQty('1');
    } catch {
      toast({ title: 'Failed to add', variant: 'destructive' });
    } finally {
      setManualAdding(false);
    }
  };

  // Called when the user finishes the Shopping Assistant and confirms the
  // opened items were bought: mark them purchased in the cart only. Kitchen
  // stock is topped up exclusively by scanning the receipt, so this flow must
  // not add to the kitchen (otherwise items get counted twice).
  const handleShoppingComplete = async (bought: ShoppingAssistantItem[]) => {
    if (bought.length === 0) return;
    const boughtNames = new Set(bought.map(b => b.name.toLowerCase().trim()));
    try {
      // Mark matching cart items as purchased. The scanned receipt — not this
      // "Buy all" flow — is the single source of truth for kitchen stock, so we
      // intentionally do NOT top up the kitchen here. Doing both would double-
      // count every item once the receipt is scanned. Affiliate clicks are
      // already recorded as each item is opened (onItemOpened / chip handlers).
      if (currentList?.id) {
        const items = (currentList.items ?? []).map(i =>
          boughtNames.has(i.name.toLowerCase().trim()) ? { ...i, purchased: true } : i,
        );
        await updateProvisionList.mutateAsync({ id: currentList.id, data: { items } });
        void refetchProvision();
      }
      toast({
        title: 'Marked as purchased',
        description: `Scan your receipt to add ${bought.length === 1 ? 'it' : 'them'} to your kitchen.`,
      });
    } catch {
      toast({ title: 'Could not finish shopping update', variant: 'destructive' });
    }
  };
  // Manually clear bought items from the cart. Purchases happen through online
  // grocery apps OR an offline store, so the user needs a way to remove items
  // that doesn't depend on a receipt scan or the "Buy all" walkthrough. This
  // only flips `purchased` (which drops the item from cartItems) — it does NOT
  // top up the kitchen, keeping the receipt scan the single source of truth for
  // stock (otherwise a later receipt scan would double-count the item).
  const [clearingCart, setClearingCart] = useState(false);
  const markCartItemsPurchased = async (names: string[]): Promise<void> => {
    if (!currentList?.id || names.length === 0) return;
    const targets = new Set(names.map(n => n.toLowerCase().trim()));
    const items = (currentList.items ?? []).map(i =>
      targets.has(i.name.toLowerCase().trim()) ? { ...i, purchased: true } : i,
    );
    await updateProvisionList.mutateAsync({ id: currentList.id, data: { items } });
    await refetchProvision();
  };
  const markItemPurchased = async (name: string) => {
    try {
      await markCartItemsPurchased([name]);
      toast({ title: `Removed ${name} from cart` });
    } catch {
      toast({ title: 'Could not update cart', variant: 'destructive' });
    }
  };
  const clearCart = async () => {
    if (cartItems.length === 0) return;
    setClearingCart(true);
    try {
      await markCartItemsPurchased(cartItems.map(i => i.name));
      toast({
        title: 'Cart cleared',
        description: 'Scan your receipt to add the items to your kitchen.',
      });
    } catch {
      toast({ title: 'Could not clear cart', variant: 'destructive' });
    } finally {
      setClearingCart(false);
    }
  };

  // Inline quantity editor for cart rows — tap the number to type an exact
  // value (commit on blur / Enter), or use the −/+ steppers to add or remove a
  // unit. Writes qty_to_buy straight to the provision list; dropping to 0 (or
  // below) removes the item from the cart by marking it purchased.
  const [editingCartQty, setEditingCartQty] = useState<{ name: string; value: string } | null>(null);
  const setCartItemQty = async (name: string, qty: number) => {
    if (!currentList?.id) return;
    const target = name.toLowerCase().trim();
    const next = Math.round(Math.max(0, qty) * 100) / 100;
    const items = (currentList.items ?? []).map(i =>
      i.name.toLowerCase().trim() === target
        ? { ...i, qty_to_buy: next, purchased: next <= 0 ? true : i.purchased }
        : i,
    );
    try {
      await updateProvisionList.mutateAsync({ id: currentList.id, data: { items } });
      await refetchProvision();
    } catch {
      toast({ title: 'Could not update quantity', variant: 'destructive' });
    }
  };

  // Share the current cart as a plain-text checklist on WhatsApp. Mirrors the
  // weekly grocery share in the planner but scoped to just the cart items the
  // user sees here, so the message matches the screen.
  const shareCartOnWhatsApp = () => {
    if (cartItems.length === 0) return;
    const lines: string[] = ['🛒 *NestNutrin — My Cart*', ''];
    for (const i of cartItems) lines.push(`• ${i.name} — ${i.qty_to_buy} ${i.unit}`);
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank');
  };

  // Explicit delete — removes the item from the cart entirely (filters it out
  // of the provision list). Distinct from "Bought", which marks it purchased
  // (and so leaves it in the underlying weekly list for next time).
  const removeCartItem = async (name: string) => {
    if (!currentList?.id) return;
    const target = name.toLowerCase().trim();
    const items = (currentList.items ?? []).filter(
      i => i.name.toLowerCase().trim() !== target,
    );
    try {
      await updateProvisionList.mutateAsync({ id: currentList.id, data: { items } });
      await refetchProvision();
      toast({ title: `Deleted ${name} from cart` });
    } catch {
      toast({ title: 'Could not delete item', variant: 'destructive' });
    }
  };

  const visibleStores = availableStores(profileCountry(profile));
  const showInstamart = visibleStores.includes('instamart');
  const showBlinkit = visibleStores.includes('blinkit');
  const showNoon = visibleStores.includes('noon');
  const showInstashop = visibleStores.includes('instashop');
  const visibleCount = visibleStores.length;
  // UAE users get the new preferred-providers chips (2 buttons per item)
  // instead of the legacy noon/instashop chips.
  const country = profileCountry(profile);
  const isUAE = country === 'United Arab Emirates' || country === 'UAE';
  const isIndia = country === 'India';
  const isLanka = country === 'Sri Lanka';
  const isPakistan = country === 'Pakistan';
  const isChina = country === 'China';
  const isKsa = country === 'Saudi Arabia' || country === 'KSA';
  const isQatar = country === 'Qatar';
  const isOman = country === 'Oman';
  const isUsa =
    country === 'United States' ||
    country === 'United States of America' ||
    country === 'USA' ||
    country === 'US';
  const isCanada = country === 'Canada';
  const gridColsClass = visibleCount === 1 ? 'grid-cols-1' : visibleCount === 2 ? 'grid-cols-2' : 'grid-cols-3';
  // UAE users buy-all through their two self-chosen providers (Talabat,
  // Noon, …) rather than the legacy hardcoded Noon/InstaShop pair.
  const { picks: uaePicks } = usePreferredProviders();
  const uaeGridColsClass = uaePicks.length <= 1 ? 'grid-cols-1' : 'grid-cols-2';

  // In-app Shopping Assistant — replaces the old popup queue. Tapping
  // "Buy all" opens a fullscreen split-screen view with the basket on top
  // and an iframe attempt + "Open in store" fallback on the bottom, so
  // the user stays inside NestNutrin while walking through their list.
  const [assistant, setAssistant] = useState<{
    store: Store;
    // The id recorded in affiliate_clicks. Defaults to `store`, but the UAE
    // preferred-provider flow overrides it with the real provider (talabat,
    // carrefour, …) so each partner's clicks are attributed to itself.
    trackStore?: string;
    items: ShoppingAssistantItem[];
    storeLabel?: string;
    accentClass?: string;
    buildUrl?: (itemName: string) => string;
  } | null>(null);

  // Merge My Cart items with the selected restock picks, de-duping by name so
  // the same product isn't queued twice in the Shopping Assistant.
  const mergeAssistantItems = (
    ...lists: ShoppingAssistantItem[][]
  ): ShoppingAssistantItem[] => {
    const seen = new Set<string>();
    const out: ShoppingAssistantItem[] = [];
    for (const list of lists) {
      for (const it of list) {
        const k = it.name.toLowerCase().trim();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(it);
      }
    }
    return out;
  };
  const cartAssistantItems = (): ShoppingAssistantItem[] =>
    cartItems.map(i => ({ name: i.name, detail: `${i.qty_to_buy} ${i.unit}` }));

  const startBuyAll = (store: Store) => {
    const restockPart: ShoppingAssistantItem[] = restock
      .filter(s => selected[rowId(s)])
      .map(s => {
        const offer = s.pack_offers.find(o => o.store === store)
          ?? s.pack_offers.find(o => o.store === 'instamart')
          ?? s.pack_offers[0];
        const detail = offer
          ? `${offer.packs_needed} × ${offer.pack_qty}${offer.pack_unit}${
              store !== 'noon' ? ` · ₹${offer.line_total}` : ''
            }`
          : `${s.suggested_qty} ${s.unit}`;
        return { name: s.name, detail };
      });
    const items = mergeAssistantItems(cartAssistantItems(), restockPart);
    if (items.length === 0) return;
    setAssistant({ store, items });
  };

  // Buy-all for a self-chosen UAE provider: deep-links into that exact
  // provider (Talabat, Noon, Carrefour, …) instead of the legacy default.
  const startBuyAllProvider = (provider: UAEProvider) => {
    const meta = getProviderMeta(provider);
    const restockPart: ShoppingAssistantItem[] = restock
      .filter(s => selected[rowId(s)])
      .map(s => ({ name: s.name, detail: `${s.suggested_qty} ${s.unit}` }));
    const items = mergeAssistantItems(cartAssistantItems(), restockPart);
    if (items.length === 0) return;
    setAssistant({
      store: 'noon',
      trackStore: provider,
      items,
      storeLabel: meta.label,
      accentClass: meta.chipClass,
      buildUrl: (name) => buildProviderUrl(provider, name),
    });
  };

  return (
    <div className="flex flex-col min-h-full pb-40 bg-background">
      {/* Header */}
      <div className="relative overflow-hidden px-6 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-4 bg-gradient-to-br from-secondary to-accent text-white">
        <div className="pointer-events-none absolute -top-12 -right-12 w-44 h-44 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute top-16 -left-10 w-32 h-32 rounded-full bg-white/10 blur-xl" />
        <div className="flex items-center justify-between mb-3">
          <Link href="/app/home" className="inline-flex items-center gap-1 text-white/90 text-sm">
            <ChevronLeft size={16} /> Home
          </Link>
          <button
            onClick={() => { void load(); }}
            disabled={loading}
            className="flex items-center gap-1 bg-white/15 backdrop-blur-md border border-white/20 hover:bg-white/25 rounded-full px-3 py-1 text-xs font-semibold disabled:opacity-50"
            title="Refresh suggestions"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
        <div className="flex items-center gap-2 mb-1">
          <ShoppingBag size={20} />
          <h1 className="text-xl font-bold">Smart Shopping</h1>
        </div>
        <p className="text-xs text-white/80">
          Restock suggestions from your receipts — whole packs, real prices.
        </p>
      </div>

      <div className="px-6 pt-4 space-y-4 lg:grid lg:grid-cols-2 lg:gap-6 lg:space-y-0 lg:items-start">
        {cartItems.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs font-bold text-secondary uppercase tracking-wider">
                From My Cart ({cartItems.length})
              </h2>
              <div className="flex items-center gap-3">
                <button
                  onClick={shareCartOnWhatsApp}
                  className="flex items-center justify-center w-8 h-8 rounded-full text-[#25D366] hover:bg-[#25D366]/10 transition-colors"
                  title="Share my cart on WhatsApp"
                  aria-label="Share my cart on WhatsApp"
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
                    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.71.306 1.263.489 1.694.625.712.227 1.36.195 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
                  </svg>
                </button>
                <button
                  onClick={() => void clearCart()}
                  disabled={clearingCart || updateProvisionList.isPending}
                  className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider hover:text-secondary disabled:opacity-50"
                  title="Mark everything as bought and empty the cart"
                >
                  {clearingCart ? 'Clearing…' : 'Clear all'}
                </button>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground mb-2">
              Bought it — online or in store? Tap to remove it from your cart.
            </p>
            <div className="space-y-2">
              {cartItems.map((i, idx) => {
                const isEditing = editingCartQty?.name === i.name;
                const busy = clearingCart || updateProvisionList.isPending;
                const commitQty = () => {
                  if (!isEditing) return;
                  const raw = Number(editingCartQty?.value);
                  setEditingCartQty(null);
                  if (Number.isFinite(raw) && raw !== i.qty_to_buy) {
                    void setCartItemQty(i.name, raw);
                  }
                };
                return (
                  <div
                    key={`${i.name}-${idx}`}
                    className="rounded-3xl bg-card/90 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] px-3 py-3"
                  >
                    {/* Name on its own full-width line so it never truncates */}
                    <div className="flex items-start justify-between gap-2 mb-2.5">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-foreground leading-snug break-words">
                          {i.name}
                        </p>
                        {i.source === 'pulse' && (
                          <span className="inline-flex items-center gap-1 mt-1 text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-[#2f5d20]/10 text-[#2f5d20]">
                            <Sparkles size={9} /> Suggested by NestNutrin Pulse
                          </span>
                        )}
                      </div>
                      {/* Delete — removes the item from the cart entirely */}
                      <button
                        onClick={() => void removeCartItem(i.name)}
                        disabled={busy}
                        className="flex-shrink-0 -mt-0.5 -mr-1 p-1.5 rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-600 transition disabled:opacity-50"
                        title="Delete from cart"
                        aria-label={`Delete ${i.name} from cart`}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    {/* Controls row: −  qty  +  …  Bought */}
                    <div className="flex items-center gap-2">
                      {/* Remove a unit (drops the item from the cart at 0) */}
                      <button
                        onClick={() => void setCartItemQty(i.name, i.qty_to_buy - 1)}
                        disabled={busy}
                        className="flex-shrink-0 w-7 h-7 flex items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-muted active:scale-95 transition disabled:opacity-50"
                        title="Remove one"
                      >
                        <Minus size={14} />
                      </button>
                      {/* Editable quantity — tap to type an exact value */}
                      {isEditing ? (
                        <input
                          autoFocus
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          value={editingCartQty?.value ?? ''}
                          onChange={(e) => setEditingCartQty({ name: i.name, value: e.target.value })}
                          onBlur={commitQty}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                            if (e.key === 'Escape') setEditingCartQty(null);
                          }}
                          className="w-16 text-center text-sm font-bold text-secondary bg-secondary/10 border border-secondary/30 rounded px-1 py-1 outline-none focus:border-secondary"
                        />
                      ) : (
                        <button
                          onClick={() => setEditingCartQty({ name: i.name, value: String(i.qty_to_buy) })}
                          className="flex items-center gap-1 px-2 py-1 rounded hover:bg-muted active:scale-95 transition"
                          title="Tap to edit quantity"
                        >
                          <span className="text-sm font-bold text-secondary tabular-nums">{i.qty_to_buy}</span>
                          <span className="text-[10px] text-muted-foreground">{i.unit}</span>
                          <Pencil size={10} className="text-muted-foreground/60" />
                        </button>
                      )}
                      {/* Add a unit */}
                      <button
                        onClick={() => void setCartItemQty(i.name, i.qty_to_buy + 1)}
                        disabled={busy}
                        className="flex-shrink-0 w-7 h-7 flex items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-muted active:scale-95 transition disabled:opacity-50"
                        title="Add one"
                      >
                        <Plus size={14} />
                      </button>
                      <div className="flex-1" />
                      <button
                        onClick={() => void markItemPurchased(i.name)}
                        disabled={busy}
                        className="flex items-center gap-1 flex-shrink-0 rounded-full border border-secondary/40 px-3 py-1.5 text-[10px] font-bold text-secondary uppercase tracking-wider hover:bg-secondary hover:text-white transition-colors disabled:opacity-50"
                        title="Mark as bought and remove from cart"
                      >
                        <Check size={12} />
                        Bought
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        {loading && (
          <>
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </>
        )}

        {!loading && error && (
          <div className="text-sm text-destructive text-center py-8">{error}</div>
        )}

        {!loading && !error && data && data.receipt_count < 2 && (
          <Card className="bg-card/90 rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)]">
            <CardContent className="p-6 text-center space-y-3">
              <div className="mx-auto w-14 h-14 rounded-full bg-muted/40 flex items-center justify-center">
                <ReceiptIcon size={24} className="text-muted-foreground" />
              </div>
              <h3 className="font-bold">
                {data.receipt_count === 0 ? 'No receipts yet' : 'Not enough signal yet'}
              </h3>
              <p className="text-xs text-muted-foreground">
                {data.receipt_count === 0
                  ? 'Scan your grocery receipts to get personalized restock suggestions.'
                  : `You have ${data.receipt_count} receipt in the last ${data.window_days} days. Scan at least 2 to start seeing restock suggestions.`}
              </p>
              <Link
                href="/app/receipts"
                className="inline-flex items-center justify-center h-10 px-4 bg-secondary text-white font-semibold rounded-full text-sm active:scale-[0.97] transition-transform"
              >
                Scan a receipt
              </Link>
            </CardContent>
          </Card>
        )}

        {/* Manual list builder — lets new users (no receipt signal yet) build a
            cart by hand so they aren't blocked from shopping. */}
        {!loading && !error && data && data.receipt_count < 2 && (
          <Card className="bg-card/90 rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)]">
            <CardContent className="p-4 space-y-3">
              <div>
                <h3 className="font-bold text-sm">Build your list manually</h3>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Add items by hand to start a cart now.
                </p>
              </div>
              <input
                list="manual-grocery-suggestions"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void submitManualItem(); }}
                placeholder="Search or type an item (e.g. Toor Dal)"
                className="w-full h-10 rounded-[12px] border border-border bg-background px-3 text-sm outline-none focus:border-secondary"
              />
              <datalist id="manual-grocery-suggestions">
                {MANUAL_GROCERY_SUGGESTIONS.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={manualQty}
                  onChange={(e) => setManualQty(e.target.value)}
                  className="w-20 h-10 rounded-[12px] border border-border bg-background px-3 text-sm outline-none focus:border-secondary"
                  aria-label="Quantity"
                />
                <select
                  value={manualUnit}
                  onChange={(e) => setManualUnit(e.target.value)}
                  className="flex-1 h-10 rounded-[12px] border border-border bg-background px-3 text-sm outline-none focus:border-secondary"
                  aria-label="Unit"
                >
                  {['pcs', 'kg', 'g', 'L', 'ml', 'dozen', 'pack', 'bunch'].map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
                <Button
                  onClick={() => void submitManualItem()}
                  disabled={manualAdding}
                  className="h-10 rounded-[12px] px-4 font-semibold gap-1 active:scale-[0.97] transition-transform"
                >
                  <Plus size={15} /> Add
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {!loading && !error && data && data.receipt_count >= 2 && (
          <>
            <Card className="rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] bg-gradient-to-br from-orange-50 to-yellow-50">
              <CardContent className="p-4 flex items-center gap-3">
                <Sparkles size={20} className="text-orange-500 flex-shrink-0" />
                <div className="text-xs">
                  <p className="font-semibold text-foreground">
                    {restock.length} item{restock.length === 1 ? '' : 's'} need restocking
                  </p>
                  <p className="text-muted-foreground">
                    Based on the last {data.window_days} days · {data.receipt_count} receipt
                    {data.receipt_count === 1 ? '' : 's'} · prices are typical street prices
                  </p>
                </div>
              </CardContent>
            </Card>

            {restock.length > 0 && (
              <section>
                <h2 className="text-xs font-bold text-secondary uppercase tracking-wider mb-2">
                  Restock now
                </h2>
                <div className="space-y-4">
                  {groupByCategory(restock).map(group => (
                    <div key={group.category}>
                      <h3 className="text-[11px] font-semibold text-secondary/80 px-1 mb-1.5">
                        {group.category} ({group.items.length})
                      </h3>
                      <div className="space-y-2">
                        {group.items.map(s => {
                          const id = rowId(s);
                          return (
                            <SuggestionRow
                              key={id}
                              s={s}
                              checked={!!selected[id]}
                              onToggle={v => setSelected(prev => ({ ...prev, [id]: v }))}
                              hideCategory
                            />
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {stocked.length > 0 && (
              <section>
                <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2 mt-4">
                  Already stocked ({stocked.length})
                </h2>
                <p className="text-[11px] text-muted-foreground mb-2 px-1">
                  Tap a category to see what you already have.
                </p>
                <div className="space-y-2">
                  {groupByCategory(stocked).map(group => (
                    <CollapsibleCategory
                      key={group.category}
                      category={group.category}
                      count={group.items.length}
                    >
                      {group.items.map(s => (
                        <SuggestionRow
                          key={rowId(s)}
                          s={s}
                          checked={false}
                          onToggle={null}
                          hideCategory
                        />
                      ))}
                    </CollapsibleCategory>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        <p className="text-[10px] text-muted-foreground text-center pt-4 px-4">
          Quantities are rounded up to whole packs. Prices are typical street prices and the
          partner site shows the final amount. NestNutrin may earn a small commission on
          purchases through these links.
        </p>
      </div>

      {/* Sticky basket footer (only when at least one item is selected and
          the buy-all queue is not active). */}
      {!assistant && basketCount > 0 && (
        <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-full max-w-[390px] px-4 z-50 lg:bottom-6 lg:left-auto lg:right-6 lg:translate-x-0 lg:px-0">
          <div className="rounded-3xl bg-card/90 shadow-2xl border border-border/40 overflow-hidden">
            <div className="px-4 py-2 bg-gradient-to-r from-secondary to-accent text-white text-[11px] font-semibold flex items-center justify-between">
              <span>{basketCount} item{basketCount === 1 ? '' : 's'} in basket</span>
              {!isUAE && cheaper && savings > 0 && (
                <span className="bg-white/15 backdrop-blur-md border border-white/20 rounded-full px-2 py-0.5 text-[10px]">
                  Save ₹{savings} at {STORE_LABEL[cheaper]}
                </span>
              )}
            </div>
            <div className="px-4 py-1.5 bg-amber-50 text-amber-800 text-[10px] text-center border-b border-amber-200">
              Tap Buy all to get your checklist — open each item, tick it off, then mark bought.
            </div>
            <div className={`grid ${isUAE ? uaeGridColsClass : gridColsClass} divide-x divide-border`}>
              {isUAE && uaePicks.map((p) => {
                const meta = getProviderMeta(p);
                return (
                  <button
                    key={p}
                    onClick={() => startBuyAllProvider(p)}
                    className="flex flex-col items-start gap-1 p-3 text-left transition-colors"
                  >
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                      {meta.label}
                    </span>
                    <span className="text-[11px] font-bold text-foreground/70">Live AED prices</span>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.chipClass}`}>
                      Buy all <ExternalLink size={10} />
                    </span>
                  </button>
                );
              })}
              {!isUAE && showInstamart && (
                <button
                  onClick={() => startBuyAll('instamart')}
                  className={`flex flex-col items-start gap-0.5 p-3 text-left transition-colors ${
                    cheaper === 'instamart' ? 'bg-orange-50' : ''
                  }`}
                >
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                    Instamart
                  </span>
                  <span className="text-base font-bold text-orange-600">₹{totals.im}</span>
                  <span className="text-[10px] text-orange-600 font-semibold flex items-center gap-1">
                    Buy all <ExternalLink size={10} />
                  </span>
                </button>
              )}
              {!isUAE && showBlinkit && (
                <button
                  onClick={() => startBuyAll('blinkit')}
                  className={`flex flex-col items-start gap-0.5 p-3 text-left transition-colors ${
                    cheaper === 'blinkit' ? 'bg-yellow-50' : ''
                  }`}
                >
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                    Blinkit
                  </span>
                  <span className="text-base font-bold text-yellow-700">₹{totals.bl}</span>
                  <span className="text-[10px] text-yellow-700 font-semibold flex items-center gap-1">
                    Buy all <ExternalLink size={10} />
                  </span>
                </button>
              )}
              {!isUAE && showNoon && (
                <button
                  onClick={() => startBuyAll('noon')}
                  className="flex flex-col items-start gap-0.5 p-3 text-left transition-colors"
                >
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                    Noon Minutes
                  </span>
                  {/* No INR catalogue for noon — show a search-pricing hint
                      instead of a fake total so we never mislead UAE users. */}
                  <span className="text-[11px] font-bold text-fuchsia-600">Live AED prices</span>
                  <span className="text-[10px] text-fuchsia-600 font-semibold flex items-center gap-1">
                    Buy all <ExternalLink size={10} />
                  </span>
                </button>
              )}
              {!isUAE && showInstashop && (
                <button
                  onClick={() => startBuyAll('instashop')}
                  className="flex flex-col items-start gap-0.5 p-3 text-left transition-colors"
                >
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                    InstaShop
                  </span>
                  <span className="text-[11px] font-bold text-emerald-600">Live AED prices</span>
                  <span className="text-[10px] text-emerald-600 font-semibold flex items-center gap-1">
                    Buy all <ExternalLink size={10} />
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* In-app Shopping Assistant — fullscreen modal that walks through
          the basket item-by-item without leaving NestNutrin. */}
      {assistant && (
        <ShoppingAssistant
          open
          store={assistant.store}
          items={assistant.items}
          storeLabel={assistant.storeLabel}
          accentClass={assistant.accentClass}
          buildUrl={assistant.buildUrl}
          onClose={() => setAssistant(null)}
          onItemOpened={(item) => trackShoppingClick(assistant.trackStore ?? assistant.store, item.name, 'bulk_basket')}
          onShoppingComplete={handleShoppingComplete}
        />
      )}

    </div>
  );

  function SuggestionRow({
    s,
    checked,
    onToggle,
    hideCategory = false,
  }: {
    s: Suggestion;
    checked: boolean;
    onToggle: ((v: boolean) => void) | null;
    hideCategory?: boolean;
  }) {
    const im = s.pack_offers.find(o => o.store === 'instamart');
    const bl = s.pack_offers.find(o => o.store === 'blinkit');
    const restocking = s.suggested_qty > 0;
    // Pick the pack-size hint from a store the user can actually see, so
    // UAE users don't get an Instamart pack size when Instamart is hidden.
    const hintOffer = (showInstamart && im) || (showBlinkit && bl) || null;
    return (
      <Card className="bg-card/90 rounded-3xl border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)]">
        <CardContent className="p-3">
          <div className="flex items-start gap-3">
            {onToggle && (
              <Checkbox
                checked={checked}
                onCheckedChange={v => onToggle(v === true)}
                className="mt-1 flex-shrink-0"
                aria-label={`Include ${s.name} in basket`}
              />
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-sm break-words">{s.name}</span>
                {s.category && !hideCategory && (
                  <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-border text-muted-foreground flex-shrink-0">
                    {s.category}
                  </Badge>
                )}
              </div>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                {restocking ? (
                  <>
                    Buy{' '}
                    <span className="font-bold text-secondary">
                      {hintOffer
                        ? `${hintOffer.packs_needed} × ${fmtUnit(hintOffer.pack_qty, hintOffer.pack_unit)}`
                        : `${s.suggested_qty} ${s.unit}`}
                    </span>
                    {s.on_hand_qty > 0 && <> · have {s.on_hand_qty} {s.unit}</>}
                  </>
                ) : (
                  <>Stocked: have {s.on_hand_qty} {s.unit}</>
                )}
                <> · bought {s.purchase_count}× this month</>
              </p>
            </div>
          </div>
          {/* Per-row buy buttons were removed by user request: the page
              used to render 2–4 store chips on every card which made the
              list noisy and the floating basket bar at the bottom covered
              the last items. Buy-all is now exclusively the top buy bar.
              We do keep a single "Add to cart" action so restock items
              can flow into the user's main grocery cart. */}
          {restocking && (
            <div className="mt-2 flex justify-end">
              <button
                onClick={() => addSuggestionToCart(s)}
                disabled={updateProvisionList.isPending || addedToCart[s.name]}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold transition active:scale-95 disabled:opacity-60 ${
                  addedToCart[s.name]
                    ? 'bg-green-100 text-green-700'
                    : 'bg-secondary/10 text-secondary hover:bg-secondary/20'
                }`}
                title="Add this item to My Cart"
              >
                {addedToCart[s.name] ? (
                  <>
                    <Check size={12} />
                    Added to cart
                  </>
                ) : (
                  <>
                    <Plus size={12} />
                    Add to cart
                  </>
                )}
              </button>
            </div>
          )}
        </CardContent>
      </Card>
    );
  }
}
