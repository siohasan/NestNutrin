// Qatar grocery providers — parallel to UAE / India / Sri Lanka /
// Pakistan / China / KSA modules. Each region keeps its own list,
// defaults, storage key, and URL spec so they can evolve
// independently.

import { useCallback, useEffect, useState } from 'react';

export type QatarProvider =
  | 'talabatqa'
  | 'snoonu'
  | 'rafeeq'
  | 'baladi'
  | 'carrefourqa'
  | 'luluqa'
  | 'deliverooqa'
  | 'baqaala'
  | 'fingertips'
  | 'sparqa';

export interface QatarProviderMeta {
  id: QatarProvider;
  label: string;
  chipClass: string;
  buttonClass: string;
}

export const QATAR_PROVIDERS: ReadonlyArray<QatarProviderMeta> = [
  {
    id: 'talabatqa',
    label: 'Talabat',
    chipClass: 'bg-orange-500 hover:bg-orange-600 text-white',
    buttonClass:
      'border-orange-300 bg-orange-50 text-orange-700 data-[selected=true]:bg-orange-500 data-[selected=true]:text-white data-[selected=true]:border-orange-500',
  },
  {
    id: 'snoonu',
    label: 'Snoonu',
    chipClass: 'bg-fuchsia-600 hover:bg-fuchsia-700 text-white',
    buttonClass:
      'border-fuchsia-300 bg-fuchsia-50 text-fuchsia-700 data-[selected=true]:bg-fuchsia-600 data-[selected=true]:text-white data-[selected=true]:border-fuchsia-600',
  },
  {
    id: 'rafeeq',
    label: 'Rafeeq',
    chipClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    buttonClass:
      'border-emerald-300 bg-emerald-50 text-emerald-700 data-[selected=true]:bg-emerald-600 data-[selected=true]:text-white data-[selected=true]:border-emerald-600',
  },
  {
    id: 'baladi',
    label: 'Baladi Express',
    chipClass: 'bg-amber-600 hover:bg-amber-700 text-white',
    buttonClass:
      'border-amber-300 bg-amber-50 text-amber-700 data-[selected=true]:bg-amber-600 data-[selected=true]:text-white data-[selected=true]:border-amber-600',
  },
  {
    id: 'carrefourqa',
    label: 'Carrefour',
    chipClass: 'bg-blue-700 hover:bg-blue-800 text-white',
    buttonClass:
      'border-blue-300 bg-blue-50 text-blue-700 data-[selected=true]:bg-blue-700 data-[selected=true]:text-white data-[selected=true]:border-blue-700',
  },
  {
    id: 'luluqa',
    label: 'LuLu Hypermarket',
    chipClass: 'bg-red-600 hover:bg-red-700 text-white',
    buttonClass:
      'border-red-300 bg-red-50 text-red-700 data-[selected=true]:bg-red-600 data-[selected=true]:text-white data-[selected=true]:border-red-600',
  },
  {
    id: 'deliverooqa',
    label: 'Deliveroo',
    chipClass: 'bg-teal-500 hover:bg-teal-600 text-white',
    buttonClass:
      'border-teal-300 bg-teal-50 text-teal-700 data-[selected=true]:bg-teal-500 data-[selected=true]:text-white data-[selected=true]:border-teal-500',
  },
  {
    id: 'baqaala',
    label: 'Baqaala',
    chipClass: 'bg-yellow-500 hover:bg-yellow-600 text-yellow-950',
    buttonClass:
      'border-yellow-300 bg-yellow-50 text-yellow-800 data-[selected=true]:bg-yellow-500 data-[selected=true]:text-yellow-950 data-[selected=true]:border-yellow-500',
  },
  {
    id: 'fingertips',
    label: 'Fingertips',
    chipClass: 'bg-violet-600 hover:bg-violet-700 text-white',
    buttonClass:
      'border-violet-300 bg-violet-50 text-violet-700 data-[selected=true]:bg-violet-600 data-[selected=true]:text-white data-[selected=true]:border-violet-600',
  },
  {
    id: 'sparqa',
    label: 'Spar',
    chipClass: 'bg-green-700 hover:bg-green-800 text-white',
    buttonClass:
      'border-green-300 bg-green-50 text-green-700 data-[selected=true]:bg-green-700 data-[selected=true]:text-white data-[selected=true]:border-green-700',
  },
];

const PROVIDER_META: Record<QatarProvider, QatarProviderMeta> = QATAR_PROVIDERS.reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<QatarProvider, QatarProviderMeta>,
);

export function getQatarProviderMeta(id: QatarProvider): QatarProviderMeta {
  return PROVIDER_META[id];
}

// Deep-link URLs per the customer spec. 6 providers expose public
// https search pages; Snoonu, Rafeeq, Baqaala, and Fingertips only
// publish custom URI schemes — these hand off to the installed native
// app on mobile via the OS URL resolver and silently no-op on desktop.
export function buildQatarProviderUrl(provider: QatarProvider, itemName: string): string {
  const q = encodeURIComponent(itemName.trim());
  switch (provider) {
    case 'talabatqa':
      return `https://www.talabat.com/qatar/grocery/search?q=${q}`;
    case 'snoonu':
      return `snoonu://search?q=${q}`;
    case 'rafeeq':
      return `rafeeq://search?q=${q}`;
    case 'baladi':
      return `https://www.baladiexpress.com/search?q=${q}`;
    case 'carrefourqa':
      return `https://www.carrefourqatar.com/mafqat/en/c/search?q=${q}`;
    case 'luluqa':
      return `https://www.luluhypermarket.com/en-qa/search/?text=${q}`;
    case 'deliverooqa':
      return `https://deliveroo.com.qa/search?q=${q}`;
    case 'baqaala':
      return `baqaala://search?q=${q}`;
    case 'fingertips':
      return `fingertips://search?q=${q}`;
    case 'sparqa':
      return `https://sparqatar.shop/search?q=${q}`;
  }
}

export function isAppOnlyQatarProvider(provider: QatarProvider): boolean {
  return (
    provider === 'snoonu' ||
    provider === 'rafeeq' ||
    provider === 'baqaala' ||
    provider === 'fingertips'
  );
}

// ─── Preferred-providers storage ─────────────────────────────────────────

const STORAGE_KEY = 'nestnutrin.preferredQatarProviders';
const DEFAULT_PICKS: ReadonlyArray<QatarProvider> = ['talabatqa', 'carrefourqa'];
const CHANGE_EVENT = 'nestnutrin:preferred-qatar-providers-changed';

function isProvider(x: unknown): x is QatarProvider {
  return (
    x === 'talabatqa' ||
    x === 'snoonu' ||
    x === 'rafeeq' ||
    x === 'baladi' ||
    x === 'carrefourqa' ||
    x === 'luluqa' ||
    x === 'deliverooqa' ||
    x === 'baqaala' ||
    x === 'fingertips' ||
    x === 'sparqa'
  );
}

function readStored(): QatarProvider[] {
  if (typeof window === 'undefined') return [...DEFAULT_PICKS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_PICKS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PICKS];
    const ids = parsed.filter(isProvider);
    const seen = new Set<QatarProvider>();
    const out: QatarProvider[] = [];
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

export function usePreferredQatarProviders(): {
  picks: QatarProvider[];
  toggle: (id: QatarProvider) => void;
  setPicks: (next: QatarProvider[]) => void;
} {
  const [picks, setPicksState] = useState<QatarProvider[]>(() => readStored());

  useEffect(() => {
    const sync = () => setPicksState(readStored());
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const persist = useCallback((next: QatarProvider[]) => {
    const trimmed = next.slice(0, 2);
    setPicksState(trimmed);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      /* private-mode Safari */
    }
  }, []);

  const toggle = useCallback((id: QatarProvider) => {
    setPicksState((prev) => {
      let next: QatarProvider[];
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
