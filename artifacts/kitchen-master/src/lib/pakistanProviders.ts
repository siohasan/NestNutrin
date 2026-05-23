// Pakistan grocery providers — parallel to lib/uaeProviders.ts,
// lib/indiaProviders.ts, and lib/lankaProviders.ts. Each region keeps
// its own list, defaults, storage key, and URL spec so they can evolve
// independently.

import { useCallback, useEffect, useState } from 'react';

export type PakistanProvider =
  | 'pandamart'
  | 'kravemart'
  | 'grocerapp'
  | 'darazpk'
  | 'carrefourpk'
  | 'metro'
  | 'naheed'
  | 'alfatah'
  | 'bazaar'
  | 'imtiaz';

export interface PakistanProviderMeta {
  id: PakistanProvider;
  label: string;
  chipClass: string;
  buttonClass: string;
}

export const PAKISTAN_PROVIDERS: ReadonlyArray<PakistanProviderMeta> = [
  {
    id: 'pandamart',
    label: 'Pandamart',
    chipClass: 'bg-pink-500 hover:bg-pink-600 text-white',
    buttonClass:
      'border-pink-300 bg-pink-50 text-pink-700 data-[selected=true]:bg-pink-500 data-[selected=true]:text-white data-[selected=true]:border-pink-500',
  },
  {
    id: 'kravemart',
    label: 'Krave Mart',
    chipClass: 'bg-rose-600 hover:bg-rose-700 text-white',
    buttonClass:
      'border-rose-300 bg-rose-50 text-rose-700 data-[selected=true]:bg-rose-600 data-[selected=true]:text-white data-[selected=true]:border-rose-600',
  },
  {
    id: 'grocerapp',
    label: 'GrocerApp',
    chipClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    buttonClass:
      'border-emerald-300 bg-emerald-50 text-emerald-700 data-[selected=true]:bg-emerald-600 data-[selected=true]:text-white data-[selected=true]:border-emerald-600',
  },
  {
    id: 'darazpk',
    label: 'Daraz Pakistan',
    chipClass: 'bg-orange-500 hover:bg-orange-600 text-white',
    buttonClass:
      'border-orange-300 bg-orange-50 text-orange-700 data-[selected=true]:bg-orange-500 data-[selected=true]:text-white data-[selected=true]:border-orange-500',
  },
  {
    id: 'carrefourpk',
    label: 'Carrefour Pakistan',
    chipClass: 'bg-blue-600 hover:bg-blue-700 text-white',
    buttonClass:
      'border-blue-300 bg-blue-50 text-blue-700 data-[selected=true]:bg-blue-600 data-[selected=true]:text-white data-[selected=true]:border-blue-600',
  },
  {
    id: 'metro',
    label: 'Metro Online',
    chipClass: 'bg-yellow-500 hover:bg-yellow-600 text-yellow-950',
    buttonClass:
      'border-yellow-300 bg-yellow-50 text-yellow-800 data-[selected=true]:bg-yellow-500 data-[selected=true]:text-yellow-950 data-[selected=true]:border-yellow-500',
  },
  {
    id: 'naheed',
    label: 'Naheed',
    chipClass: 'bg-green-700 hover:bg-green-800 text-white',
    buttonClass:
      'border-green-300 bg-green-50 text-green-700 data-[selected=true]:bg-green-700 data-[selected=true]:text-white data-[selected=true]:border-green-700',
  },
  {
    id: 'alfatah',
    label: 'Al-Fatah',
    chipClass: 'bg-red-600 hover:bg-red-700 text-white',
    buttonClass:
      'border-red-300 bg-red-50 text-red-700 data-[selected=true]:bg-red-600 data-[selected=true]:text-white data-[selected=true]:border-red-600',
  },
  {
    id: 'bazaar',
    label: 'Bazaar',
    chipClass: 'bg-violet-600 hover:bg-violet-700 text-white',
    buttonClass:
      'border-violet-300 bg-violet-50 text-violet-700 data-[selected=true]:bg-violet-600 data-[selected=true]:text-white data-[selected=true]:border-violet-600',
  },
  {
    id: 'imtiaz',
    label: 'Imtiaz',
    chipClass: 'bg-sky-600 hover:bg-sky-700 text-white',
    buttonClass:
      'border-sky-300 bg-sky-50 text-sky-700 data-[selected=true]:bg-sky-600 data-[selected=true]:text-white data-[selected=true]:border-sky-600',
  },
];

const PROVIDER_META: Record<PakistanProvider, PakistanProviderMeta> =
  PAKISTAN_PROVIDERS.reduce(
    (acc, p) => {
      acc[p.id] = p;
      return acc;
    },
    {} as Record<PakistanProvider, PakistanProviderMeta>,
  );

export function getPakistanProviderMeta(id: PakistanProvider): PakistanProviderMeta {
  return PROVIDER_META[id];
}

// Deep-link URLs per the customer spec. The encoded ingredient name is
// URL-safe so spaces and special characters in names like "Crème fraîche"
// or "All-purpose Flour" survive the round trip. Android App Links /
// iOS Universal Links hand off to the native app when installed.
export function buildPakistanProviderUrl(
  provider: PakistanProvider,
  itemName: string,
): string {
  const q = encodeURIComponent(itemName.trim());
  switch (provider) {
    case 'pandamart':
      return `https://www.foodpanda.pk/search?q=${q}`;
    case 'kravemart':
      return `https://kravemart.com.pk/search?q=${q}`;
    case 'grocerapp':
      return `https://grocerapp.pk/search?q=${q}`;
    case 'darazpk':
      return `https://www.daraz.pk/catalog/?q=${q}`;
    case 'carrefourpk':
      return `https://www.carrefour.pk/mafpak/en/c/search?q=${q}`;
    case 'metro':
      return `https://www.metro-online.pk/search?q=${q}`;
    case 'naheed':
      return `https://www.naheed.pk/catalogsearch/result/?q=${q}`;
    case 'alfatah':
      return `https://www.alfatah.pk/search?q=${q}`;
    case 'bazaar':
      return `https://www.bazaarapp.com/search?q=${q}`;
    case 'imtiaz':
      return `https://www.imtiaz.com.pk/search?q=${q}`;
  }
}

// ─── Preferred-providers storage ─────────────────────────────────────────

const STORAGE_KEY = 'nestnutrin.preferredPakistanProviders';
const DEFAULT_PICKS: ReadonlyArray<PakistanProvider> = ['pandamart', 'darazpk'];
const CHANGE_EVENT = 'nestnutrin:preferred-pakistan-providers-changed';

function isProvider(x: unknown): x is PakistanProvider {
  return (
    x === 'pandamart' ||
    x === 'kravemart' ||
    x === 'grocerapp' ||
    x === 'darazpk' ||
    x === 'carrefourpk' ||
    x === 'metro' ||
    x === 'naheed' ||
    x === 'alfatah' ||
    x === 'bazaar' ||
    x === 'imtiaz'
  );
}

function readStored(): PakistanProvider[] {
  if (typeof window === 'undefined') return [...DEFAULT_PICKS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_PICKS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PICKS];
    const ids = parsed.filter(isProvider);
    const seen = new Set<PakistanProvider>();
    const out: PakistanProvider[] = [];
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

export function usePreferredPakistanProviders(): {
  picks: PakistanProvider[];
  toggle: (id: PakistanProvider) => void;
  setPicks: (next: PakistanProvider[]) => void;
} {
  const [picks, setPicksState] = useState<PakistanProvider[]>(() => readStored());

  useEffect(() => {
    const sync = () => setPicksState(readStored());
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const persist = useCallback((next: PakistanProvider[]) => {
    const trimmed = next.slice(0, 2);
    setPicksState(trimmed);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      /* private-mode Safari — in-memory state still updates */
    }
  }, []);

  const toggle = useCallback((id: PakistanProvider) => {
    setPicksState((prev) => {
      let next: PakistanProvider[];
      if (prev.includes(id)) {
        // Exactly-two rule: never let the user drop to 1 pick.
        if (prev.length <= 2) return prev;
        next = prev.filter((p) => p !== id);
      } else if (prev.length >= 2) {
        next = [prev[1], id]; // swap-out oldest pick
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
