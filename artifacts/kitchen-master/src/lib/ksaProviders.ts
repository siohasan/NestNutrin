// KSA (Saudi Arabia) grocery providers — parallel to the UAE / India /
// Sri Lanka / Pakistan / China modules. Each region keeps its own
// list, defaults, storage key, and URL spec so they can evolve
// independently.

import { useCallback, useEffect, useState } from 'react';

export type KsaProvider =
  | 'hungerstation'
  | 'nana'
  | 'talabatksa'
  | 'noonksa'
  | 'carrefourksa'
  | 'panda'
  | 'toyou'
  | 'doos'
  | 'amazonksa'
  | 'luluksa';

export interface KsaProviderMeta {
  id: KsaProvider;
  label: string;
  chipClass: string;
  buttonClass: string;
}

export const KSA_PROVIDERS: ReadonlyArray<KsaProviderMeta> = [
  {
    id: 'hungerstation',
    label: 'HungerStation',
    chipClass: 'bg-yellow-400 hover:bg-yellow-500 text-yellow-950',
    buttonClass:
      'border-yellow-300 bg-yellow-50 text-yellow-800 data-[selected=true]:bg-yellow-400 data-[selected=true]:text-yellow-950 data-[selected=true]:border-yellow-400',
  },
  {
    id: 'nana',
    label: 'Nana',
    chipClass: 'bg-pink-500 hover:bg-pink-600 text-white',
    buttonClass:
      'border-pink-300 bg-pink-50 text-pink-700 data-[selected=true]:bg-pink-500 data-[selected=true]:text-white data-[selected=true]:border-pink-500',
  },
  {
    id: 'talabatksa',
    label: 'Talabat',
    chipClass: 'bg-orange-500 hover:bg-orange-600 text-white',
    buttonClass:
      'border-orange-300 bg-orange-50 text-orange-700 data-[selected=true]:bg-orange-500 data-[selected=true]:text-white data-[selected=true]:border-orange-500',
  },
  {
    id: 'noonksa',
    label: 'Noon',
    chipClass: 'bg-yellow-300 hover:bg-yellow-400 text-yellow-950',
    buttonClass:
      'border-yellow-200 bg-yellow-50 text-yellow-900 data-[selected=true]:bg-yellow-300 data-[selected=true]:text-yellow-950 data-[selected=true]:border-yellow-300',
  },
  {
    id: 'carrefourksa',
    label: 'Carrefour',
    chipClass: 'bg-blue-700 hover:bg-blue-800 text-white',
    buttonClass:
      'border-blue-300 bg-blue-50 text-blue-700 data-[selected=true]:bg-blue-700 data-[selected=true]:text-white data-[selected=true]:border-blue-700',
  },
  {
    id: 'panda',
    label: 'Panda',
    chipClass: 'bg-green-600 hover:bg-green-700 text-white',
    buttonClass:
      'border-green-300 bg-green-50 text-green-700 data-[selected=true]:bg-green-600 data-[selected=true]:text-white data-[selected=true]:border-green-600',
  },
  {
    id: 'toyou',
    label: 'ToYou',
    chipClass: 'bg-rose-500 hover:bg-rose-600 text-white',
    buttonClass:
      'border-rose-300 bg-rose-50 text-rose-700 data-[selected=true]:bg-rose-500 data-[selected=true]:text-white data-[selected=true]:border-rose-500',
  },
  {
    id: 'doos',
    label: 'Doos',
    chipClass: 'bg-teal-600 hover:bg-teal-700 text-white',
    buttonClass:
      'border-teal-300 bg-teal-50 text-teal-700 data-[selected=true]:bg-teal-600 data-[selected=true]:text-white data-[selected=true]:border-teal-600',
  },
  {
    id: 'amazonksa',
    label: 'Amazon',
    chipClass: 'bg-slate-800 hover:bg-slate-900 text-white',
    buttonClass:
      'border-slate-300 bg-slate-50 text-slate-700 data-[selected=true]:bg-slate-800 data-[selected=true]:text-white data-[selected=true]:border-slate-800',
  },
  {
    id: 'luluksa',
    label: 'LuLu Hypermarket',
    chipClass: 'bg-red-600 hover:bg-red-700 text-white',
    buttonClass:
      'border-red-300 bg-red-50 text-red-700 data-[selected=true]:bg-red-600 data-[selected=true]:text-white data-[selected=true]:border-red-600',
  },
];

const PROVIDER_META: Record<KsaProvider, KsaProviderMeta> = KSA_PROVIDERS.reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<KsaProvider, KsaProviderMeta>,
);

export function getKsaProviderMeta(id: KsaProvider): KsaProviderMeta {
  return PROVIDER_META[id];
}

// Deep-link URLs per the customer spec. Most KSA providers expose
// public https search pages; ToYou and Doos only publish custom URI
// schemes (`toyou://`, `doos://`) — these hand off to the installed
// native app on mobile via the OS URL resolver, and silently no-op on
// desktop. The UI flags those two with a phone icon + tooltip so the
// user knows what to expect.
export function buildKsaProviderUrl(provider: KsaProvider, itemName: string): string {
  const q = encodeURIComponent(itemName.trim());
  switch (provider) {
    case 'hungerstation':
      return `https://hungerstation.com/sa-en/search?q=${q}`;
    case 'nana':
      return `https://nana.sa/search?q=${q}`;
    case 'talabatksa':
      return `https://www.talabat.com/ksa/grocery/search?q=${q}`;
    case 'noonksa':
      return `https://www.noon.com/saudi-en/search/?q=${q}`;
    case 'carrefourksa':
      return `https://www.carrefourksa.com/mafksa/en/c/search?q=${q}`;
    case 'panda':
      return `https://panda.com.sa/search?q=${q}`;
    case 'toyou':
      return `toyou://search?q=${q}`;
    case 'doos':
      return `doos://search?q=${q}`;
    case 'amazonksa':
      return `https://www.amazon.sa/s?k=${q}`;
    case 'luluksa':
      return `https://www.luluhypermarket.com/en-sa/search/?text=${q}`;
  }
}

export function isAppOnlyKsaProvider(provider: KsaProvider): boolean {
  return provider === 'toyou' || provider === 'doos';
}

// ─── Preferred-providers storage ─────────────────────────────────────────

const STORAGE_KEY = 'nestnutrin.preferredKsaProviders';
const DEFAULT_PICKS: ReadonlyArray<KsaProvider> = ['hungerstation', 'nana'];
const CHANGE_EVENT = 'nestnutrin:preferred-ksa-providers-changed';

function isProvider(x: unknown): x is KsaProvider {
  return (
    x === 'hungerstation' ||
    x === 'nana' ||
    x === 'talabatksa' ||
    x === 'noonksa' ||
    x === 'carrefourksa' ||
    x === 'panda' ||
    x === 'toyou' ||
    x === 'doos' ||
    x === 'amazonksa' ||
    x === 'luluksa'
  );
}

function readStored(): KsaProvider[] {
  if (typeof window === 'undefined') return [...DEFAULT_PICKS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_PICKS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PICKS];
    const ids = parsed.filter(isProvider);
    const seen = new Set<KsaProvider>();
    const out: KsaProvider[] = [];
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

export function usePreferredKsaProviders(): {
  picks: KsaProvider[];
  toggle: (id: KsaProvider) => void;
  setPicks: (next: KsaProvider[]) => void;
} {
  const [picks, setPicksState] = useState<KsaProvider[]>(() => readStored());

  useEffect(() => {
    const sync = () => setPicksState(readStored());
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const persist = useCallback((next: KsaProvider[]) => {
    const trimmed = next.slice(0, 2);
    setPicksState(trimmed);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      /* private-mode Safari — in-memory state still updates */
    }
  }, []);

  const toggle = useCallback((id: KsaProvider) => {
    setPicksState((prev) => {
      let next: KsaProvider[];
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
