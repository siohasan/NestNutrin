// USA grocery providers — parallel to UAE / India / Sri Lanka /
// Pakistan / China / KSA / Qatar / Oman modules. Each region keeps
// its own list, defaults, storage key, and URL spec so they can
// evolve independently.

import { useCallback, useEffect, useState } from 'react';

export type UsaProvider =
  | 'instacart'
  | 'walmart'
  | 'amazonus'
  | 'target'
  | 'kroger'
  | 'ubereats'
  | 'doordash'
  | 'gopuff'
  | 'albertsons'
  | 'safeway';

export interface UsaProviderMeta {
  id: UsaProvider;
  label: string;
  chipClass: string;
  buttonClass: string;
}

export const USA_PROVIDERS: ReadonlyArray<UsaProviderMeta> = [
  {
    id: 'instacart',
    label: 'Instacart',
    chipClass: 'bg-green-600 hover:bg-green-700 text-white',
    buttonClass:
      'border-green-300 bg-green-50 text-green-700 data-[selected=true]:bg-green-600 data-[selected=true]:text-white data-[selected=true]:border-green-600',
  },
  {
    id: 'walmart',
    label: 'Walmart',
    chipClass: 'bg-blue-600 hover:bg-blue-700 text-white',
    buttonClass:
      'border-blue-300 bg-blue-50 text-blue-700 data-[selected=true]:bg-blue-600 data-[selected=true]:text-white data-[selected=true]:border-blue-600',
  },
  {
    id: 'amazonus',
    label: 'Amazon',
    chipClass: 'bg-slate-800 hover:bg-slate-900 text-white',
    buttonClass:
      'border-slate-300 bg-slate-50 text-slate-700 data-[selected=true]:bg-slate-800 data-[selected=true]:text-white data-[selected=true]:border-slate-800',
  },
  {
    id: 'target',
    label: 'Target',
    chipClass: 'bg-red-600 hover:bg-red-700 text-white',
    buttonClass:
      'border-red-300 bg-red-50 text-red-700 data-[selected=true]:bg-red-600 data-[selected=true]:text-white data-[selected=true]:border-red-600',
  },
  {
    id: 'kroger',
    label: 'Kroger',
    chipClass: 'bg-sky-700 hover:bg-sky-800 text-white',
    buttonClass:
      'border-sky-300 bg-sky-50 text-sky-700 data-[selected=true]:bg-sky-700 data-[selected=true]:text-white data-[selected=true]:border-sky-700',
  },
  {
    id: 'ubereats',
    label: 'Uber Eats',
    chipClass: 'bg-emerald-700 hover:bg-emerald-800 text-white',
    buttonClass:
      'border-emerald-300 bg-emerald-50 text-emerald-700 data-[selected=true]:bg-emerald-700 data-[selected=true]:text-white data-[selected=true]:border-emerald-700',
  },
  {
    id: 'doordash',
    label: 'DoorDash',
    chipClass: 'bg-rose-600 hover:bg-rose-700 text-white',
    buttonClass:
      'border-rose-300 bg-rose-50 text-rose-700 data-[selected=true]:bg-rose-600 data-[selected=true]:text-white data-[selected=true]:border-rose-600',
  },
  {
    id: 'gopuff',
    label: 'Gopuff',
    chipClass: 'bg-violet-600 hover:bg-violet-700 text-white',
    buttonClass:
      'border-violet-300 bg-violet-50 text-violet-700 data-[selected=true]:bg-violet-600 data-[selected=true]:text-white data-[selected=true]:border-violet-600',
  },
  {
    id: 'albertsons',
    label: 'Albertsons',
    chipClass: 'bg-indigo-600 hover:bg-indigo-700 text-white',
    buttonClass:
      'border-indigo-300 bg-indigo-50 text-indigo-700 data-[selected=true]:bg-indigo-600 data-[selected=true]:text-white data-[selected=true]:border-indigo-600',
  },
  {
    id: 'safeway',
    label: 'Safeway',
    chipClass: 'bg-red-700 hover:bg-red-800 text-white',
    buttonClass:
      'border-red-300 bg-red-50 text-red-800 data-[selected=true]:bg-red-700 data-[selected=true]:text-white data-[selected=true]:border-red-700',
  },
];

const PROVIDER_META: Record<UsaProvider, UsaProviderMeta> = USA_PROVIDERS.reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<UsaProvider, UsaProviderMeta>,
);

export function getUsaProviderMeta(id: UsaProvider): UsaProviderMeta {
  return PROVIDER_META[id];
}

// Deep-link URLs per the customer spec. All 10 USA providers expose
// public https search pages, so every link works in any browser and
// the OS hands off to the native app via Universal Links / App Links
// where the partner has registered them. DoorDash uses a path-segment
// query so we URL-encode the item name into the path.
export function buildUsaProviderUrl(provider: UsaProvider, itemName: string): string {
  const q = encodeURIComponent(itemName.trim());
  switch (provider) {
    case 'instacart':
      return `https://www.instacart.com/store/s?k=${q}`;
    case 'walmart':
      return `https://www.walmart.com/search?q=${q}`;
    case 'amazonus':
      return `https://www.amazon.com/s?k=${q}`;
    case 'target':
      return `https://www.target.com/s?searchTerm=${q}`;
    case 'kroger':
      return `https://www.kroger.com/search?query=${q}`;
    case 'ubereats':
      return `https://www.ubereats.com/search?q=${q}`;
    case 'doordash':
      return `https://www.doordash.com/search/store/${q}`;
    case 'gopuff':
      return `https://www.gopuff.com/search?q=${q}`;
    case 'albertsons':
      return `https://www.albertsons.com/shop/search-results.html?q=${q}`;
    case 'safeway':
      return `https://www.safeway.com/shop/search-results.html?q=${q}`;
  }
}

// All USA providers are reachable via https — none are app-only.
export function isAppOnlyUsaProvider(_provider: UsaProvider): boolean {
  return false;
}

// ─── Preferred-providers storage ─────────────────────────────────────────

const STORAGE_KEY = 'nestnutrin.preferredUsaProviders';
const DEFAULT_PICKS: ReadonlyArray<UsaProvider> = ['instacart', 'walmart'];
const CHANGE_EVENT = 'nestnutrin:preferred-usa-providers-changed';

function isProvider(x: unknown): x is UsaProvider {
  return (
    x === 'instacart' ||
    x === 'walmart' ||
    x === 'amazonus' ||
    x === 'target' ||
    x === 'kroger' ||
    x === 'ubereats' ||
    x === 'doordash' ||
    x === 'gopuff' ||
    x === 'albertsons' ||
    x === 'safeway'
  );
}

function readStored(): UsaProvider[] {
  if (typeof window === 'undefined') return [...DEFAULT_PICKS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_PICKS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PICKS];
    const ids = parsed.filter(isProvider);
    const seen = new Set<UsaProvider>();
    const out: UsaProvider[] = [];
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

export function usePreferredUsaProviders(): {
  picks: UsaProvider[];
  toggle: (id: UsaProvider) => void;
  setPicks: (next: UsaProvider[]) => void;
} {
  const [picks, setPicksState] = useState<UsaProvider[]>(() => readStored());

  useEffect(() => {
    const sync = () => setPicksState(readStored());
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const persist = useCallback((next: UsaProvider[]) => {
    const trimmed = next.slice(0, 2);
    setPicksState(trimmed);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      /* private-mode Safari */
    }
  }, []);

  const toggle = useCallback((id: UsaProvider) => {
    setPicksState((prev) => {
      let next: UsaProvider[];
      if (prev.includes(id)) {
        if (prev.length <= 2) return prev;
        next = prev.filter((p) => p !== id);
      } else if (prev.length >= 2) {
        next = [prev[1], id];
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
