// UAE grocery providers — the 5 partners the user can pick from on their
// profile to choose their TWO preferred quick-shopping destinations. Each
// item in the grocery list will show one button per preferred provider that
// deep-links into that partner's search results for the ingredient name.
//
// Storage: localStorage (browser-scoped). The user can change their two
// picks at any time and the new picks take effect immediately across the
// app — no server round-trip needed.

import { useCallback, useEffect, useState } from 'react';

export type UAEProvider =
  | 'talabat'
  | 'instashop'
  | 'noon'
  | 'carrefour'
  | 'kibsons'
  | 'amazonae'
  | 'lulu'
  | 'spinneys'
  | 'choithrams'
  | 'careem';

export interface UAEProviderMeta {
  id: UAEProvider;
  label: string;
  // Tailwind classes for the chip — kept colocated so screens stay visually
  // consistent without each page re-deriving its own palette.
  chipClass: string;
  buttonClass: string;
}

export const UAE_PROVIDERS: ReadonlyArray<UAEProviderMeta> = [
  {
    id: 'talabat',
    label: 'Talabat',
    chipClass: 'bg-orange-500 hover:bg-orange-600 text-white',
    buttonClass:
      'border-orange-300 bg-orange-50 text-orange-700 data-[selected=true]:bg-orange-500 data-[selected=true]:text-white data-[selected=true]:border-orange-500',
  },
  {
    id: 'instashop',
    label: 'InstaShop',
    chipClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    buttonClass:
      'border-emerald-300 bg-emerald-50 text-emerald-700 data-[selected=true]:bg-emerald-600 data-[selected=true]:text-white data-[selected=true]:border-emerald-600',
  },
  {
    id: 'noon',
    label: 'Noon',
    chipClass: 'bg-fuchsia-600 hover:bg-fuchsia-700 text-white',
    buttonClass:
      'border-fuchsia-300 bg-fuchsia-50 text-fuchsia-700 data-[selected=true]:bg-fuchsia-600 data-[selected=true]:text-white data-[selected=true]:border-fuchsia-600',
  },
  {
    id: 'carrefour',
    label: 'Carrefour UAE',
    chipClass: 'bg-blue-600 hover:bg-blue-700 text-white',
    buttonClass:
      'border-blue-300 bg-blue-50 text-blue-700 data-[selected=true]:bg-blue-600 data-[selected=true]:text-white data-[selected=true]:border-blue-600',
  },
  {
    id: 'kibsons',
    label: 'Kibsons',
    chipClass: 'bg-green-700 hover:bg-green-800 text-white',
    buttonClass:
      'border-green-300 bg-green-50 text-green-700 data-[selected=true]:bg-green-700 data-[selected=true]:text-white data-[selected=true]:border-green-700',
  },
  {
    id: 'amazonae',
    label: 'Amazon UAE',
    chipClass: 'bg-amber-600 hover:bg-amber-700 text-white',
    buttonClass:
      'border-amber-300 bg-amber-50 text-amber-800 data-[selected=true]:bg-amber-600 data-[selected=true]:text-white data-[selected=true]:border-amber-600',
  },
  {
    id: 'lulu',
    label: 'Lulu Hypermarket',
    chipClass: 'bg-rose-600 hover:bg-rose-700 text-white',
    buttonClass:
      'border-rose-300 bg-rose-50 text-rose-700 data-[selected=true]:bg-rose-600 data-[selected=true]:text-white data-[selected=true]:border-rose-600',
  },
  {
    id: 'spinneys',
    label: 'Spinneys',
    chipClass: 'bg-red-600 hover:bg-red-700 text-white',
    buttonClass:
      'border-red-300 bg-red-50 text-red-700 data-[selected=true]:bg-red-600 data-[selected=true]:text-white data-[selected=true]:border-red-600',
  },
  {
    id: 'choithrams',
    label: 'Choithrams',
    chipClass: 'bg-violet-600 hover:bg-violet-700 text-white',
    buttonClass:
      'border-violet-300 bg-violet-50 text-violet-700 data-[selected=true]:bg-violet-600 data-[selected=true]:text-white data-[selected=true]:border-violet-600',
  },
  {
    id: 'careem',
    label: 'Careem',
    chipClass: 'bg-lime-600 hover:bg-lime-700 text-white',
    buttonClass:
      'border-lime-300 bg-lime-50 text-lime-700 data-[selected=true]:bg-lime-600 data-[selected=true]:text-white data-[selected=true]:border-lime-600',
  },
];

const PROVIDER_META: Record<UAEProvider, UAEProviderMeta> = UAE_PROVIDERS.reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<UAEProvider, UAEProviderMeta>,
);

export function getProviderMeta(id: UAEProvider): UAEProviderMeta {
  return PROVIDER_META[id];
}

// Build the search-URL deep link for a provider. The ingredient name is
// URL-encoded so spaces and special characters in names like
// "All-purpose Flour" or "Crème fraîche" survive the round trip.
//
// Careem note: Careem restricts direct search URL schemes, so we fall back
// to their main web entry point. On native this would attempt `careem://`
// first, but inside a PWA / web view custom schemes are unreliable and
// silently fail — the https fallback always works.
export function buildProviderUrl(provider: UAEProvider, itemName: string): string {
  const q = encodeURIComponent(itemName.trim());
  switch (provider) {
    case 'talabat':
      return `https://www.talabat.com/uae/grocery/search?q=${q}`;
    case 'instashop':
      return `https://instashop.com/search?q=${q}`;
    case 'noon':
      return `https://www.noon.com/uae-en/search/?q=${q}`;
    case 'carrefour':
      return `https://www.carrefouruae.com/mafuae/en/c/search?q=${q}`;
    case 'kibsons':
      return `https://www.kibsons.com/en/products?search=${q}`;
    case 'amazonae':
      return `https://www.amazon.ae/s?k=${q}`;
    case 'lulu':
      return `https://www.luluhypermarket.com/en-ae/search/?text=${q}`;
    case 'spinneys':
      return `https://www.spinneys.com/en-ae/search/?q=${q}`;
    case 'choithrams':
      return `https://www.choithrams.com/en/search/?text=${q}`;
    case 'careem':
      // Careem has no public search URL — open their main site as the
      // documented fallback. (The prompt's `careem://` is an iOS-only
      // app-launch URI that does not work from a web context.)
      return `https://www.careem.com/`;
  }
}

// ─── Preferred-providers storage ─────────────────────────────────────────

const STORAGE_KEY = 'nestnutrin.preferredProviders';
const DEFAULT_PICKS: ReadonlyArray<UAEProvider> = ['talabat', 'noon'];

function isProvider(x: unknown): x is UAEProvider {
  return (
    x === 'talabat' ||
    x === 'instashop' ||
    x === 'noon' ||
    x === 'carrefour' ||
    x === 'kibsons' ||
    x === 'amazonae' ||
    x === 'lulu' ||
    x === 'spinneys' ||
    x === 'choithrams' ||
    x === 'careem'
  );
}

function readStored(): UAEProvider[] {
  if (typeof window === 'undefined') return [...DEFAULT_PICKS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_PICKS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PICKS];
    const ids = parsed.filter(isProvider);
    // De-dup while preserving order.
    const seen = new Set<UAEProvider>();
    const out: UAEProvider[] = [];
    for (const id of ids) {
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out.length > 0 ? out.slice(0, 2) : [...DEFAULT_PICKS];
  } catch {
    return [...DEFAULT_PICKS];
  }
}

// Cross-tab/component sync: when one component updates the preferred
// providers we want every other mounted hook to react immediately. The
// browser's `storage` event only fires across tabs, so we also dispatch a
// custom event that fires on the same tab.
const CHANGE_EVENT = 'nestnutrin:preferred-providers-changed';

export function usePreferredProviders(): {
  picks: UAEProvider[];
  toggle: (id: UAEProvider) => void;
  setPicks: (next: UAEProvider[]) => void;
} {
  const [picks, setPicksState] = useState<UAEProvider[]>(() => readStored());

  useEffect(() => {
    const sync = () => setPicksState(readStored());
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const persist = useCallback((next: UAEProvider[]) => {
    // Always clamp to at most 2 — the product rule is "exactly two".
    // If the user temporarily has 1, we still persist it so the UI is
    // honest, but the Profile UI prevents saving until two are chosen.
    const trimmed = next.slice(0, 2);
    setPicksState(trimmed);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      // localStorage can throw in private-mode Safari — fall through, the
      // in-memory state is still updated for this session.
    }
  }, []);

  const toggle = useCallback(
    (id: UAEProvider) => {
      setPicksState((prev) => {
        let next: UAEProvider[];
        if (prev.includes(id)) {
          // Product rule: the user must always have exactly two providers
          // selected. Tapping a selected chip when only one other is picked
          // would leave us at 1 — which would render a half-empty Grocery
          // List ("we show two buttons per item"). Block the deselect in
          // that case and let the user instead tap a different provider to
          // swap. Once at 2 picks, tapping a third triggers the swap branch
          // below; tapping one of the two selected is also a no-op so the
          // user picks a replacement explicitly.
          if (prev.length <= 2) return prev;
          next = prev.filter((p) => p !== id);
        } else if (prev.length >= 2) {
          // Drop the oldest pick and append the new one — matches the
          // user's mental model of "swap one of my two choices".
          next = [prev[1], id];
        } else {
          next = [...prev, id];
        }
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          window.dispatchEvent(new Event(CHANGE_EVENT));
        } catch {
          /* ignore — see persist() */
        }
        return next;
      });
    },
    [],
  );

  return { picks, toggle, setPicks: persist };
}
