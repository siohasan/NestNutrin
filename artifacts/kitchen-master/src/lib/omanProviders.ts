// Oman grocery providers — parallel to UAE / India / Sri Lanka /
// Pakistan / China / KSA / Qatar modules. Each region keeps its own
// list, defaults, storage key, and URL spec so they can evolve
// independently.

import { useCallback, useEffect, useState } from 'react';

export type OmanProvider =
  | 'talabatom'
  | 'carrefourom'
  | 'luluom'
  | 'tmdone'
  | 'instashopom'
  | 'sparom'
  | 'sultancenter'
  | 'nestoom'
  | 'careemom'
  | 'almeeraom';

export interface OmanProviderMeta {
  id: OmanProvider;
  label: string;
  chipClass: string;
  buttonClass: string;
}

export const OMAN_PROVIDERS: ReadonlyArray<OmanProviderMeta> = [
  {
    id: 'talabatom',
    label: 'Talabat',
    chipClass: 'bg-orange-500 hover:bg-orange-600 text-white',
    buttonClass:
      'border-orange-300 bg-orange-50 text-orange-700 data-[selected=true]:bg-orange-500 data-[selected=true]:text-white data-[selected=true]:border-orange-500',
  },
  {
    id: 'carrefourom',
    label: 'Carrefour',
    chipClass: 'bg-blue-700 hover:bg-blue-800 text-white',
    buttonClass:
      'border-blue-300 bg-blue-50 text-blue-700 data-[selected=true]:bg-blue-700 data-[selected=true]:text-white data-[selected=true]:border-blue-700',
  },
  {
    id: 'luluom',
    label: 'LuLu Hypermarket',
    chipClass: 'bg-red-600 hover:bg-red-700 text-white',
    buttonClass:
      'border-red-300 bg-red-50 text-red-700 data-[selected=true]:bg-red-600 data-[selected=true]:text-white data-[selected=true]:border-red-600',
  },
  {
    id: 'tmdone',
    label: 'TM Done',
    chipClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    buttonClass:
      'border-emerald-300 bg-emerald-50 text-emerald-700 data-[selected=true]:bg-emerald-600 data-[selected=true]:text-white data-[selected=true]:border-emerald-600',
  },
  {
    id: 'instashopom',
    label: 'InstaShop',
    chipClass: 'bg-yellow-400 hover:bg-yellow-500 text-yellow-950',
    buttonClass:
      'border-yellow-300 bg-yellow-50 text-yellow-800 data-[selected=true]:bg-yellow-400 data-[selected=true]:text-yellow-950 data-[selected=true]:border-yellow-400',
  },
  {
    id: 'sparom',
    label: 'Spar',
    chipClass: 'bg-green-700 hover:bg-green-800 text-white',
    buttonClass:
      'border-green-300 bg-green-50 text-green-700 data-[selected=true]:bg-green-700 data-[selected=true]:text-white data-[selected=true]:border-green-700',
  },
  {
    id: 'sultancenter',
    label: 'Sultan Center',
    chipClass: 'bg-amber-700 hover:bg-amber-800 text-white',
    buttonClass:
      'border-amber-300 bg-amber-50 text-amber-700 data-[selected=true]:bg-amber-700 data-[selected=true]:text-white data-[selected=true]:border-amber-700',
  },
  {
    id: 'nestoom',
    label: 'Nesto Hypermarket',
    chipClass: 'bg-rose-600 hover:bg-rose-700 text-white',
    buttonClass:
      'border-rose-300 bg-rose-50 text-rose-700 data-[selected=true]:bg-rose-600 data-[selected=true]:text-white data-[selected=true]:border-rose-600',
  },
  {
    id: 'careemom',
    label: 'Careem Groceries',
    chipClass: 'bg-lime-600 hover:bg-lime-700 text-white',
    buttonClass:
      'border-lime-300 bg-lime-50 text-lime-700 data-[selected=true]:bg-lime-600 data-[selected=true]:text-white data-[selected=true]:border-lime-600',
  },
  {
    id: 'almeeraom',
    label: 'Al Meera',
    chipClass: 'bg-sky-700 hover:bg-sky-800 text-white',
    buttonClass:
      'border-sky-300 bg-sky-50 text-sky-700 data-[selected=true]:bg-sky-700 data-[selected=true]:text-white data-[selected=true]:border-sky-700',
  },
];

const PROVIDER_META: Record<OmanProvider, OmanProviderMeta> = OMAN_PROVIDERS.reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<OmanProvider, OmanProviderMeta>,
);

export function getOmanProviderMeta(id: OmanProvider): OmanProviderMeta {
  return PROVIDER_META[id];
}

// Deep-link URLs per the customer spec. 7 providers expose public
// https search pages; TM Done and Al Meera only publish custom URI
// schemes — these hand off to the installed native app on mobile via
// the OS URL resolver and silently no-op on desktop.
//
// Careem Groceries is special: the spec lists `https://www.careem.com/`
// with no search endpoint, so we link to the homepage (no item-name
// substitution). It's flagged in the UI so the user knows they'll
// need to search manually after landing.
export function buildOmanProviderUrl(provider: OmanProvider, itemName: string): string {
  const q = encodeURIComponent(itemName.trim());
  switch (provider) {
    case 'talabatom':
      return `https://www.talabat.com/oman/grocery/search?q=${q}`;
    case 'carrefourom':
      return `https://www.carrefouroman.com/mafoma/en/c/search?q=${q}`;
    case 'luluom':
      return `https://www.luluhypermarket.com/en-om/search/?text=${q}`;
    case 'tmdone':
      return `tmdone://search?q=${q}`;
    case 'instashopom':
      return `https://instashop.com/search?q=${q}`;
    case 'sparom':
      return `https://www.sparoman.com/search?q=${q}`;
    case 'sultancenter':
      return `https://www.sultan-center.com/search?q=${q}`;
    case 'nestoom':
      return `https://nesto.shop/search?q=${q}`;
    case 'careemom':
      // Spec doesn't include a search URL — open Careem's homepage.
      return `https://www.careem.com/`;
    case 'almeeraom':
      return `almeera://search?q=${q}`;
  }
}

export function isAppOnlyOmanProvider(provider: OmanProvider): boolean {
  return provider === 'tmdone' || provider === 'almeeraom';
}

// Careem has no search endpoint — flag separately so the chip UI can
// hint that the user will need to search manually after landing.
export function isHomepageOnlyOmanProvider(provider: OmanProvider): boolean {
  return provider === 'careemom';
}

// ─── Preferred-providers storage ─────────────────────────────────────────

const STORAGE_KEY = 'nestnutrin.preferredOmanProviders';
const DEFAULT_PICKS: ReadonlyArray<OmanProvider> = ['talabatom', 'carrefourom'];
const CHANGE_EVENT = 'nestnutrin:preferred-oman-providers-changed';

function isProvider(x: unknown): x is OmanProvider {
  return (
    x === 'talabatom' ||
    x === 'carrefourom' ||
    x === 'luluom' ||
    x === 'tmdone' ||
    x === 'instashopom' ||
    x === 'sparom' ||
    x === 'sultancenter' ||
    x === 'nestoom' ||
    x === 'careemom' ||
    x === 'almeeraom'
  );
}

function readStored(): OmanProvider[] {
  if (typeof window === 'undefined') return [...DEFAULT_PICKS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_PICKS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PICKS];
    const ids = parsed.filter(isProvider);
    const seen = new Set<OmanProvider>();
    const out: OmanProvider[] = [];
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

export function usePreferredOmanProviders(): {
  picks: OmanProvider[];
  toggle: (id: OmanProvider) => void;
  setPicks: (next: OmanProvider[]) => void;
} {
  const [picks, setPicksState] = useState<OmanProvider[]>(() => readStored());

  useEffect(() => {
    const sync = () => setPicksState(readStored());
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const persist = useCallback((next: OmanProvider[]) => {
    const trimmed = next.slice(0, 2);
    setPicksState(trimmed);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      /* private-mode Safari */
    }
  }, []);

  const toggle = useCallback((id: OmanProvider) => {
    setPicksState((prev) => {
      let next: OmanProvider[];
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
