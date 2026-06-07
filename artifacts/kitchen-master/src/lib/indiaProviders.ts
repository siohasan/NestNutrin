// India grocery providers — the 10 partners the user can pick from on
// their profile to choose their TWO preferred quick-shopping destinations
// when their country is India. Mirrors lib/uaeProviders.ts; kept parallel
// (rather than abstracted) because the two regions have different lists,
// defaults, and storage keys and may evolve independently.

import { useCallback, useEffect, useState } from 'react';

export type IndiaProvider =
  | 'blinkit'
  | 'zepto'
  | 'instamart'
  | 'bigbasket'
  | 'jiomart'
  | 'amazon'
  | 'flipkart'
  | 'dmart'
  | 'dunzo'
  | 'tataneu';

export interface IndiaProviderMeta {
  id: IndiaProvider;
  label: string;
  chipClass: string;
  buttonClass: string;
}

export const INDIA_PROVIDERS: ReadonlyArray<IndiaProviderMeta> = [
  {
    id: 'blinkit',
    label: 'Blinkit',
    chipClass: 'bg-yellow-400 hover:bg-yellow-500 text-yellow-900',
    buttonClass:
      'border-yellow-300 bg-yellow-50 text-yellow-800 data-[selected=true]:bg-yellow-400 data-[selected=true]:text-yellow-900 data-[selected=true]:border-yellow-400',
  },
  {
    id: 'zepto',
    label: 'Zepto',
    chipClass: 'bg-violet-600 hover:bg-violet-700 text-white',
    buttonClass:
      'border-violet-300 bg-violet-50 text-violet-700 data-[selected=true]:bg-violet-600 data-[selected=true]:text-white data-[selected=true]:border-violet-600',
  },
  {
    id: 'instamart',
    label: 'Swiggy Instamart',
    chipClass: 'bg-orange-500 hover:bg-orange-600 text-white',
    buttonClass:
      'border-orange-300 bg-orange-50 text-orange-700 data-[selected=true]:bg-orange-500 data-[selected=true]:text-white data-[selected=true]:border-orange-500',
  },
  {
    id: 'bigbasket',
    label: 'BigBasket',
    chipClass: 'bg-lime-600 hover:bg-lime-700 text-white',
    buttonClass:
      'border-lime-300 bg-lime-50 text-lime-700 data-[selected=true]:bg-lime-600 data-[selected=true]:text-white data-[selected=true]:border-lime-600',
  },
  {
    id: 'jiomart',
    label: 'JioMart',
    chipClass: 'bg-blue-600 hover:bg-blue-700 text-white',
    buttonClass:
      'border-blue-300 bg-blue-50 text-blue-700 data-[selected=true]:bg-blue-600 data-[selected=true]:text-white data-[selected=true]:border-blue-600',
  },
  {
    id: 'amazon',
    label: 'Amazon Fresh',
    chipClass: 'bg-amber-600 hover:bg-amber-700 text-white',
    buttonClass:
      'border-amber-300 bg-amber-50 text-amber-800 data-[selected=true]:bg-amber-600 data-[selected=true]:text-white data-[selected=true]:border-amber-600',
  },
  {
    id: 'flipkart',
    label: 'Flipkart Minutes',
    chipClass: 'bg-sky-600 hover:bg-sky-700 text-white',
    buttonClass:
      'border-sky-300 bg-sky-50 text-sky-700 data-[selected=true]:bg-sky-600 data-[selected=true]:text-white data-[selected=true]:border-sky-600',
  },
  {
    id: 'dmart',
    label: 'DMart Ready',
    chipClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    buttonClass:
      'border-emerald-300 bg-emerald-50 text-emerald-700 data-[selected=true]:bg-emerald-600 data-[selected=true]:text-white data-[selected=true]:border-emerald-600',
  },
  {
    id: 'dunzo',
    label: 'Dunzo',
    chipClass: 'bg-fuchsia-600 hover:bg-fuchsia-700 text-white',
    buttonClass:
      'border-fuchsia-300 bg-fuchsia-50 text-fuchsia-700 data-[selected=true]:bg-fuchsia-600 data-[selected=true]:text-white data-[selected=true]:border-fuchsia-600',
  },
  {
    id: 'tataneu',
    label: 'Tata Neu',
    chipClass: 'bg-rose-600 hover:bg-rose-700 text-white',
    buttonClass:
      'border-rose-300 bg-rose-50 text-rose-700 data-[selected=true]:bg-rose-600 data-[selected=true]:text-white data-[selected=true]:border-rose-600',
  },
];

const PROVIDER_META: Record<IndiaProvider, IndiaProviderMeta> = INDIA_PROVIDERS.reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<IndiaProvider, IndiaProviderMeta>,
);

export function getIndiaProviderMeta(id: IndiaProvider): IndiaProviderMeta {
  return PROVIDER_META[id];
}

// Deep-link URLs per the customer spec. Encoded ingredient name only —
// these are public search URLs that the OS will hand off to the installed
// native app (Blinkit, Zepto, etc.) via Android App Links / Universal
// Links when present, and otherwise open in the browser.
export function buildIndiaProviderUrl(provider: IndiaProvider, itemName: string): string {
  const q = encodeURIComponent(itemName.trim());
  switch (provider) {
    case 'blinkit':
      return `https://blinkit.com/s/?q=${q}`;
    case 'zepto':
      return `https://www.zeptonow.com/search?query=${q}`;
    case 'instamart':
      return `https://www.swiggy.com/instamart/search?custom_back=true&query=${q}`;
    case 'bigbasket':
      return `https://www.bigbasket.com/ps/?q=${q}`;
    case 'jiomart':
      return `https://www.jiomart.com/search?q=${q}`;
    case 'amazon':
      return `https://www.amazon.in/s?k=${q}`;
    case 'flipkart':
      return `https://www.flipkart.com/search?q=${q}`;
    case 'dmart':
      return `https://www.dmart.in/search?q=${q}`;
    case 'dunzo':
      return `https://www.dunzo.com/search?q=${q}`;
    case 'tataneu':
      return `https://www.tatadigital.com/v2/search?q=${q}`;
  }
}

// ─── Preferred-providers storage ─────────────────────────────────────────

const STORAGE_KEY = 'nestnutrin.preferredIndiaProviders';
const DEFAULT_PICKS: ReadonlyArray<IndiaProvider> = ['blinkit', 'instamart'];

function isProvider(x: unknown): x is IndiaProvider {
  return (
    x === 'blinkit' ||
    x === 'zepto' ||
    x === 'instamart' ||
    x === 'bigbasket' ||
    x === 'jiomart' ||
    x === 'amazon' ||
    x === 'flipkart' ||
    x === 'dmart' ||
    x === 'dunzo' ||
    x === 'tataneu'
  );
}

function readStored(): IndiaProvider[] {
  if (typeof window === 'undefined') return [...DEFAULT_PICKS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_PICKS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PICKS];
    const ids = parsed.filter(isProvider);
    const seen = new Set<IndiaProvider>();
    const out: IndiaProvider[] = [];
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

const CHANGE_EVENT = 'nestnutrin:preferred-india-providers-changed';

export function usePreferredIndiaProviders(): {
  picks: IndiaProvider[];
  toggle: (id: IndiaProvider) => void;
  setPicks: (next: IndiaProvider[]) => void;
} {
  const [picks, setPicksState] = useState<IndiaProvider[]>(() => readStored());

  useEffect(() => {
    const sync = () => setPicksState(readStored());
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const persist = useCallback((next: IndiaProvider[]) => {
    const trimmed = next.slice(0, 2);
    setPicksState(trimmed);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      /* private-mode Safari — in-memory state still updates */
    }
  }, []);

  const toggle = useCallback((id: IndiaProvider) => {
    setPicksState((prev) => {
      let next: IndiaProvider[];
      if (prev.includes(id)) {
        // Exactly-two rule: block deselect when already at 2 so the user
        // can never end up with 1 chip per row. To change a pick they
        // tap a different provider, which triggers the swap branch.
        if (prev.length <= 2) return prev;
        next = prev.filter((p) => p !== id);
      } else if (prev.length >= 2) {
        next = [prev[1], id]; // swap-out the older pick
      } else {
        next = [...prev, id];
      }
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        window.dispatchEvent(new Event(CHANGE_EVENT));
      } catch {
        /* see persist() */
      }
      return next;
    });
  }, []);

  return { picks, toggle, setPicks: persist };
}
