// Canada grocery providers — parallel to UAE / India / Sri Lanka /
// Pakistan / China / KSA / Qatar / Oman / USA modules.

import { useCallback, useEffect, useState } from 'react';

export type CanadaProvider =
  | 'instacartca'
  | 'walmartca'
  | 'loblaws'
  | 'voila'
  | 'metroca'
  | 'amazonca'
  | 'saveonfoods'
  | 'costcoca'
  | 'ubereatsca'
  | 'doordashca';

export interface CanadaProviderMeta {
  id: CanadaProvider;
  label: string;
  chipClass: string;
  buttonClass: string;
}

export const CANADA_PROVIDERS: ReadonlyArray<CanadaProviderMeta> = [
  {
    id: 'instacartca',
    label: 'Instacart',
    chipClass: 'bg-green-600 hover:bg-green-700 text-white',
    buttonClass:
      'border-green-300 bg-green-50 text-green-700 data-[selected=true]:bg-green-600 data-[selected=true]:text-white data-[selected=true]:border-green-600',
  },
  {
    id: 'walmartca',
    label: 'Walmart',
    chipClass: 'bg-blue-600 hover:bg-blue-700 text-white',
    buttonClass:
      'border-blue-300 bg-blue-50 text-blue-700 data-[selected=true]:bg-blue-600 data-[selected=true]:text-white data-[selected=true]:border-blue-600',
  },
  {
    id: 'loblaws',
    label: 'Loblaws',
    chipClass: 'bg-amber-600 hover:bg-amber-700 text-white',
    buttonClass:
      'border-amber-300 bg-amber-50 text-amber-700 data-[selected=true]:bg-amber-600 data-[selected=true]:text-white data-[selected=true]:border-amber-600',
  },
  {
    id: 'voila',
    label: 'Voila',
    chipClass: 'bg-fuchsia-600 hover:bg-fuchsia-700 text-white',
    buttonClass:
      'border-fuchsia-300 bg-fuchsia-50 text-fuchsia-700 data-[selected=true]:bg-fuchsia-600 data-[selected=true]:text-white data-[selected=true]:border-fuchsia-600',
  },
  {
    id: 'metroca',
    label: 'Metro',
    chipClass: 'bg-emerald-700 hover:bg-emerald-800 text-white',
    buttonClass:
      'border-emerald-300 bg-emerald-50 text-emerald-700 data-[selected=true]:bg-emerald-700 data-[selected=true]:text-white data-[selected=true]:border-emerald-700',
  },
  {
    id: 'amazonca',
    label: 'Amazon',
    chipClass: 'bg-slate-800 hover:bg-slate-900 text-white',
    buttonClass:
      'border-slate-300 bg-slate-50 text-slate-700 data-[selected=true]:bg-slate-800 data-[selected=true]:text-white data-[selected=true]:border-slate-800',
  },
  {
    id: 'saveonfoods',
    label: 'Save-On-Foods',
    chipClass: 'bg-orange-600 hover:bg-orange-700 text-white',
    buttonClass:
      'border-orange-300 bg-orange-50 text-orange-700 data-[selected=true]:bg-orange-600 data-[selected=true]:text-white data-[selected=true]:border-orange-600',
  },
  {
    id: 'costcoca',
    label: 'Costco',
    chipClass: 'bg-red-700 hover:bg-red-800 text-white',
    buttonClass:
      'border-red-300 bg-red-50 text-red-800 data-[selected=true]:bg-red-700 data-[selected=true]:text-white data-[selected=true]:border-red-700',
  },
  {
    id: 'ubereatsca',
    label: 'Uber Eats',
    chipClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    buttonClass:
      'border-emerald-300 bg-emerald-50 text-emerald-700 data-[selected=true]:bg-emerald-600 data-[selected=true]:text-white data-[selected=true]:border-emerald-600',
  },
  {
    id: 'doordashca',
    label: 'DoorDash',
    chipClass: 'bg-rose-600 hover:bg-rose-700 text-white',
    buttonClass:
      'border-rose-300 bg-rose-50 text-rose-700 data-[selected=true]:bg-rose-600 data-[selected=true]:text-white data-[selected=true]:border-rose-600',
  },
];

const PROVIDER_META: Record<CanadaProvider, CanadaProviderMeta> = CANADA_PROVIDERS.reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<CanadaProvider, CanadaProviderMeta>,
);

export function getCanadaProviderMeta(id: CanadaProvider): CanadaProviderMeta {
  return PROVIDER_META[id];
}

// All 10 Canadian providers expose public https search pages. DoorDash
// uses a path-segment search so the URL-encoded item name is appended
// to the path.
export function buildCanadaProviderUrl(provider: CanadaProvider, itemName: string): string {
  const q = encodeURIComponent(itemName.trim());
  switch (provider) {
    case 'instacartca':
      return `https://www.instacart.ca/store/s?k=${q}`;
    case 'walmartca':
      return `https://www.walmart.ca/search?q=${q}`;
    case 'loblaws':
      return `https://www.loblaws.ca/search?search-bar=${q}`;
    case 'voila':
      return `https://voila.ca/products/search?q=${q}`;
    case 'metroca':
      return `https://www.metro.ca/en/online-grocery/search?filter=${q}`;
    case 'amazonca':
      return `https://www.amazon.ca/s?k=${q}`;
    case 'saveonfoods':
      return `https://www.saveonfoods.com/sm/pickup/rsid/1982/results?q=${q}`;
    case 'costcoca':
      return `https://www.sameday.costco.ca/store/costco/s?k=${q}`;
    case 'ubereatsca':
      return `https://www.ubereats.com/ca/search?q=${q}`;
    case 'doordashca':
      return `https://www.doordash.com/en-CA/search/store/${q}`;
  }
}

export function isAppOnlyCanadaProvider(_provider: CanadaProvider): boolean {
  return false;
}

// ─── Preferred-providers storage ─────────────────────────────────────────

const STORAGE_KEY = 'nestnutrin.preferredCanadaProviders';
const DEFAULT_PICKS: ReadonlyArray<CanadaProvider> = ['instacartca', 'loblaws'];
const CHANGE_EVENT = 'nestnutrin:preferred-canada-providers-changed';

function isProvider(x: unknown): x is CanadaProvider {
  return (
    x === 'instacartca' ||
    x === 'walmartca' ||
    x === 'loblaws' ||
    x === 'voila' ||
    x === 'metroca' ||
    x === 'amazonca' ||
    x === 'saveonfoods' ||
    x === 'costcoca' ||
    x === 'ubereatsca' ||
    x === 'doordashca'
  );
}

function readStored(): CanadaProvider[] {
  if (typeof window === 'undefined') return [...DEFAULT_PICKS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_PICKS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PICKS];
    const ids = parsed.filter(isProvider);
    const seen = new Set<CanadaProvider>();
    const out: CanadaProvider[] = [];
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

export function usePreferredCanadaProviders(): {
  picks: CanadaProvider[];
  toggle: (id: CanadaProvider) => void;
  setPicks: (next: CanadaProvider[]) => void;
} {
  const [picks, setPicksState] = useState<CanadaProvider[]>(() => readStored());

  useEffect(() => {
    const sync = () => setPicksState(readStored());
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const persist = useCallback((next: CanadaProvider[]) => {
    const trimmed = next.slice(0, 2);
    setPicksState(trimmed);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      /* private-mode Safari */
    }
  }, []);

  const toggle = useCallback((id: CanadaProvider) => {
    setPicksState((prev) => {
      let next: CanadaProvider[];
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
