import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { ChevronLeft, ShoppingBag, ExternalLink, Sparkles, Receipt as ReceiptIcon, RefreshCw } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/hooks/use-toast';

interface Suggestion {
  name: string;
  category: string | null;
  unit: string;
  monthly_qty: number;
  on_hand_qty: number;
  suggested_qty: number;
  purchase_count: number;
  instamart_url: string;
  blinkit_url: string;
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
  store: 'instamart' | 'blinkit',
  itemName: string,
  source: 'shopping' | 'grocery_list',
): void {
  void authedFetch('/api/shopping/clicks', {
    method: 'POST',
    body: JSON.stringify({ store, item_name: itemName, source }),
  }).catch(() => {
    /* ignore — tracking failure must never break the redirect */
  });
}

export function buildPartnerUrl(store: 'instamart' | 'blinkit', itemName: string): string {
  const q = encodeURIComponent(itemName.trim());
  const utm = 'utm_source=nestnutrin&utm_medium=app&utm_campaign=smart_shopping';
  return store === 'instamart'
    ? `https://www.swiggy.com/instamart/search?custom_back=true&query=${q}&${utm}`
    : `https://blinkit.com/s/?q=${q}&${utm}`;
}

function StoreButton({
  store,
  itemName,
  source,
  partnerUrl,
}: {
  store: 'instamart' | 'blinkit';
  itemName: string;
  source: 'shopping' | 'grocery_list';
  partnerUrl: string;
}) {
  const label = store === 'instamart' ? 'Instamart' : 'Blinkit';
  const cls =
    store === 'instamart'
      ? 'bg-orange-500 hover:bg-orange-600 text-white'
      : 'bg-yellow-400 hover:bg-yellow-500 text-yellow-900';

  // Use a real anchor: browser opens partnerUrl immediately on click, the
  // tracking POST is fired in the background — redirect is never blocked.
  const onClick = () => trackShoppingClick(store, itemName, source);

  return (
    <a
      href={partnerUrl}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onClick}
      onAuxClick={onClick}
      className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold transition-colors ${cls}`}
      title={`Buy on ${label}`}
    >
      {label}
      <ExternalLink size={10} />
    </a>
  );
}

export default function Shopping() {
  const { toast } = useToast();
  const [data, setData] = useState<SuggestionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authedFetch('/api/shopping/suggestions');
      if (!res.ok) {
        setError('Could not load suggestions');
        return;
      }
      setData((await res.json()) as SuggestionsResponse);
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

  return (
    <div className="flex flex-col min-h-full pb-24 bg-background">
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
          Restock suggestions from your receipts. Buy in 2 taps.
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
                    {data.receipt_count === 1 ? '' : 's'}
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
                  {restock.map(s => (
                    <SuggestionRow key={s.name} s={s} />
                  ))}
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
                    <SuggestionRow key={s.name} s={s} />
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        <p className="text-[10px] text-muted-foreground text-center pt-4 px-4">
          Prices and availability are shown on the partner site. NestNutrin may earn a small
          commission when you buy through these links.
        </p>
      </div>
    </div>
  );

  function SuggestionRow({ s }: { s: Suggestion }) {
    return (
      <Card className="border-none shadow-sm">
        <CardContent className="p-3 flex items-center gap-3">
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
              {s.suggested_qty > 0 ? (
                <>
                  Buy <span className="font-bold text-secondary">~{s.suggested_qty} {s.unit}</span>
                  {s.on_hand_qty > 0 && <> · have {s.on_hand_qty} {s.unit}</>}
                </>
              ) : (
                <>Stocked: have {s.on_hand_qty} {s.unit}</>
              )}
              <> · bought {s.purchase_count}× this month</>
            </p>
          </div>
          <div className="flex flex-col gap-1.5 flex-shrink-0">
            <StoreButton store="instamart" itemName={s.name} source="shopping" partnerUrl={s.instamart_url} />
            <StoreButton store="blinkit" itemName={s.name} source="shopping" partnerUrl={s.blinkit_url} />
          </div>
        </CardContent>
      </Card>
    );
  }
}
