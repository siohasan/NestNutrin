import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import {
  ChevronLeft,
  ShoppingBag,
  ExternalLink,
  Sparkles,
  Receipt as ReceiptIcon,
  RefreshCw,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { supabase } from '@/lib/supabase';
import { useGetProfile } from '@workspace/api-client-react';
import { availableStores } from '@/lib/region';

// India: instamart, blinkit. UAE: noon. Pack pricing is India-only (INR) so
// PackOffer.store is narrower than the partner Store type.
export type Store = 'instamart' | 'blinkit' | 'noon';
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
  store: Store,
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
  if (store === 'noon') return `https://www.noon.com/uae-en/search/?q=${q}&${utm}`;
  return `https://blinkit.com/s/?q=${q}&${utm}`;
}

export const STORE_LABEL: Record<Store, string> = {
  instamart: 'Instamart',
  blinkit: 'Blinkit',
  noon: 'Noon (UAE)',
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
  const label = store === 'instamart' ? 'Instamart' : 'Blinkit';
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
  const visibleStores = availableStores(profile?.country);
  const showInstamart = visibleStores.includes('instamart');
  const showBlinkit = visibleStores.includes('blinkit');
  const showNoon = visibleStores.includes('noon');
  const visibleCount = visibleStores.length;
  const gridColsClass = visibleCount === 1 ? 'grid-cols-1' : visibleCount === 2 ? 'grid-cols-2' : 'grid-cols-3';

  // Mobile Safari (and most browsers) block rapid `window.open` calls after
  // the first as popups, so a for-loop only opens 1 of N tabs. Instead we
  // queue the remaining items and open them one-at-a-time, each inside a
  // fresh user gesture (button tap) — never blocked.
  const [queue, setQueue] = useState<{
    store: Store;
    items: Suggestion[];   // remaining items to open
    total: number;          // original size of the run
    opened: number;         // how many tabs opened so far
  } | null>(null);

  const urlFor = (s: Suggestion, store: Store): string =>
    store === 'instamart' ? s.instamart_url
    : store === 'blinkit' ? s.blinkit_url
    : s.noon_url;

  const startBuyAll = (store: Store) => {
    const items = restock.filter(s => selected[rowId(s)]);
    if (items.length === 0) return;
    const [first, ...rest] = items;
    window.open(urlFor(first, store), '_blank', 'noopener,noreferrer');
    trackShoppingClick(store, first.name, 'bulk_basket');
    if (rest.length === 0) return;
    setQueue({ store, items: rest, total: items.length, opened: 1 });
  };

  const openNextInQueue = () => {
    if (!queue || queue.items.length === 0) return;
    const [next, ...rest] = queue.items;
    window.open(urlFor(next, queue.store), '_blank', 'noopener,noreferrer');
    trackShoppingClick(queue.store, next.name, 'bulk_basket');
    setQueue({ ...queue, items: rest, opened: queue.opened + 1 });
  };

  return (
    <div className="flex flex-col min-h-full pb-40 bg-background">
      {/* Header */}
      <div className="px-6 pt-12 pb-4 bg-gradient-to-br from-secondary to-accent text-white">
        <div className="flex items-center justify-between mb-3">
          <Link href="/app/home" className="inline-flex items-center gap-1 text-white/90 text-sm">
            <ChevronLeft size={16} /> Home
          </Link>
          <button
            onClick={() => { void load(); }}
            disabled={loading}
            className="flex items-center gap-1 bg-white/15 hover:bg-white/25 rounded-full px-3 py-1 text-xs font-semibold disabled:opacity-50"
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

      <div className="px-6 pt-4 space-y-4">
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
          <Card className="border-none shadow-sm">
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
                className="inline-flex items-center justify-center h-10 px-4 bg-secondary text-white font-semibold rounded-full text-sm"
              >
                Scan a receipt
              </Link>
            </CardContent>
          </Card>
        )}

        {!loading && !error && data && data.receipt_count >= 2 && (
          <>
            <Card className="border-none shadow-sm bg-gradient-to-br from-orange-50 to-yellow-50">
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
                <div className="space-y-2">
                  {restock.map(s => {
                    const id = rowId(s);
                    return (
                      <SuggestionRow
                        key={id}
                        s={s}
                        checked={!!selected[id]}
                        onToggle={v => setSelected(prev => ({ ...prev, [id]: v }))}
                      />
                    );
                  })}
                </div>
              </section>
            )}

            {stocked.length > 0 && (
              <section>
                <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2 mt-4">
                  Already stocked ({stocked.length})
                </h2>
                <div className="space-y-2">
                  {stocked.map(s => (
                    <SuggestionRow
                      key={rowId(s)}
                      s={s}
                      checked={false}
                      onToggle={null}
                    />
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
      {!loading && !error && data && totals.count > 0 && !queue && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 w-full max-w-[390px] px-4 z-40">
          <div className="rounded-2xl bg-white shadow-2xl border border-border overflow-hidden">
            <div className="px-4 py-2 bg-gradient-to-r from-secondary to-accent text-white text-[11px] font-semibold flex items-center justify-between">
              <span>{totals.count} item{totals.count === 1 ? '' : 's'} in basket</span>
              {cheaper && savings > 0 && (
                <span className="bg-white/20 rounded-full px-2 py-0.5 text-[10px]">
                  Save ₹{savings} at {STORE_LABEL[cheaper]}
                </span>
              )}
            </div>
            <div className="px-4 py-1.5 bg-amber-50 text-amber-800 text-[10px] text-center border-b border-amber-200">
              Tap Buy all to open the first item; you'll get an "Open next" button for each remaining item.
            </div>
            <div className={`grid ${gridColsClass} divide-x divide-border`}>
              {showInstamart && (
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
              {showBlinkit && (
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
              {showNoon && (
                <button
                  onClick={() => startBuyAll('noon')}
                  className="flex flex-col items-start gap-0.5 p-3 text-left transition-colors"
                >
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                    Noon (UAE)
                  </span>
                  {/* No INR catalogue for noon — show a search-pricing hint
                      instead of a fake total so we never mislead UAE users. */}
                  <span className="text-[11px] font-bold text-fuchsia-600">Live AED prices</span>
                  <span className="text-[10px] text-fuchsia-600 font-semibold flex items-center gap-1">
                    Buy all <ExternalLink size={10} />
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Buy-all queue overlay — replaces the basket footer while a run is
          in progress. Each tap on "Open next" opens one tab inside a fresh
          user gesture so the browser never blocks the popup. */}
      {queue && (() => {
        const banner =
          queue.store === 'instamart' ? 'bg-orange-500 text-white'
          : queue.store === 'blinkit' ? 'bg-yellow-500 text-yellow-900'
          : 'bg-fuchsia-600 text-white';
        const hover =
          queue.store === 'instamart' ? 'hover:bg-orange-50'
          : queue.store === 'blinkit' ? 'hover:bg-yellow-50'
          : 'hover:bg-fuchsia-50';
        const pill =
          queue.store === 'instamart' ? 'bg-orange-500 text-white'
          : queue.store === 'blinkit' ? 'bg-yellow-400 text-yellow-900'
          : 'bg-fuchsia-600 text-white';
        return (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 w-full max-w-[390px] px-4 z-40">
          <div className="rounded-2xl bg-white shadow-2xl border border-border overflow-hidden">
            <div className={`px-4 py-2 text-[11px] font-semibold flex items-center justify-between ${banner}`}>
              <span>
                Buying on {STORE_LABEL[queue.store]} · {queue.opened} of {queue.total} opened
              </span>
              <button
                onClick={() => setQueue(null)}
                className="bg-white/20 rounded-full px-2 py-0.5 text-[10px]"
              >
                Done
              </button>
            </div>
            {queue.items.length > 0 ? (
              <button
                onClick={openNextInQueue}
                className={`w-full flex items-center justify-between gap-2 px-4 py-3 text-left ${hover}`}
              >
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">Next item</p>
                  <p className="text-sm font-bold truncate">{queue.items[0]!.name}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {queue.items.length} more item{queue.items.length === 1 ? '' : 's'} to open
                  </p>
                </div>
                <span className={`flex-shrink-0 inline-flex items-center gap-1 rounded-full px-3 py-2 text-xs font-bold ${pill}`}>
                  Open next <ExternalLink size={11} />
                </span>
              </button>
            ) : (
              <div className="px-4 py-3 text-center">
                <p className="text-sm font-bold text-foreground">
                  All {queue.total} items opened ✓
                </p>
                <p className="text-[10px] text-muted-foreground mt-0.5">
                  Add each one to your {STORE_LABEL[queue.store]} cart, then check out once.
                </p>
              </div>
            )}
          </div>
        </div>
        );
      })()}
    </div>
  );

  function SuggestionRow({
    s,
    checked,
    onToggle,
  }: {
    s: Suggestion;
    checked: boolean;
    onToggle: ((v: boolean) => void) | null;
  }) {
    const im = s.pack_offers.find(o => o.store === 'instamart');
    const bl = s.pack_offers.find(o => o.store === 'blinkit');
    const restocking = s.suggested_qty > 0;
    return (
      <Card className="border-none shadow-sm">
        <CardContent className="p-3 flex items-start gap-3">
          {onToggle && (
            <Checkbox
              checked={checked}
              onCheckedChange={v => onToggle(v === true)}
              className="mt-1 flex-shrink-0"
              aria-label={`Include ${s.name} in basket`}
            />
          )}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm truncate">{s.name}</span>
              {s.category && (
                <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-border text-muted-foreground">
                  {s.category}
                </Badge>
              )}
            </div>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              {restocking && im ? (
                <>
                  Buy{' '}
                  <span className="font-bold text-secondary">
                    {im.packs_needed} × {fmtUnit(im.pack_qty, im.pack_unit)}
                  </span>
                  {s.on_hand_qty > 0 && <> · have {s.on_hand_qty} {s.unit}</>}
                </>
              ) : (
                <>Stocked: have {s.on_hand_qty} {s.unit}</>
              )}
              <> · bought {s.purchase_count}× this month</>
            </p>
          </div>
          <div className="flex flex-col gap-1.5 flex-shrink-0 min-w-[120px]">
            {im && (
              <PackChip store="instamart" itemName={s.name} source="shopping" partnerUrl={s.instamart_url} offer={im} />
            )}
            {bl && (
              <PackChip store="blinkit" itemName={s.name} source="shopping" partnerUrl={s.blinkit_url} offer={bl} />
            )}
          </div>
        </CardContent>
      </Card>
    );
  }
}
