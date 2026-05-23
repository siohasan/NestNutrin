// Sri Lanka grocery providers — parallel to lib/uaeProviders.ts and
// lib/indiaProviders.ts. Kept separate so each region's list, defaults,
// storage key, and URL spec can evolve independently.

import { useCallback, useEffect, useState } from 'react';

export type LankaProvider =
  | 'keells'
  | 'cargills'
  | 'daraz'
  | 'ubereats'
  | 'pickme'
  | 'glomark'
  | 'arpico'
  | 'spar'
  | 'kapruka'
  | 'catchme';

export interface LankaProviderMeta {
  id: LankaProvider;
  label: string;
  chipClass: string;
  buttonClass: string;
}

export const LANKA_PROVIDERS: ReadonlyArray<LankaProviderMeta> = [
  {
    id: 'keells',
    label: 'Keells',
    chipClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    buttonClass:
      'border-emerald-300 bg-emerald-50 text-emerald-700 data-[selected=true]:bg-emerald-600 data-[selected=true]:text-white data-[selected=true]:border-emerald-600',
  },
  {
    id: 'cargills',
    label: 'Cargills Online',
    chipClass: 'bg-red-600 hover:bg-red-700 text-white',
    buttonClass:
      'border-red-300 bg-red-50 text-red-700 data-[selected=true]:bg-red-600 data-[selected=true]:text-white data-[selected=true]:border-red-600',
  },
  {
    id: 'daraz',
    label: 'Daraz Mart',
    chipClass: 'bg-orange-500 hover:bg-orange-600 text-white',
    buttonClass:
      'border-orange-300 bg-orange-50 text-orange-700 data-[selected=true]:bg-orange-500 data-[selected=true]:text-white data-[selected=true]:border-orange-500',
  },
  {
    id: 'ubereats',
    label: 'Uber Eats',
    chipClass: 'bg-zinc-900 hover:bg-black text-white',
    buttonClass:
      'border-zinc-300 bg-zinc-50 text-zinc-800 data-[selected=true]:bg-zinc-900 data-[selected=true]:text-white data-[selected=true]:border-zinc-900',
  },
  {
    id: 'pickme',
    label: 'PickMe Market',
    chipClass: 'bg-yellow-400 hover:bg-yellow-500 text-yellow-900',
    buttonClass:
      'border-yellow-300 bg-yellow-50 text-yellow-800 data-[selected=true]:bg-yellow-400 data-[selected=true]:text-yellow-900 data-[selected=true]:border-yellow-400',
  },
  {
    id: 'glomark',
    label: 'Glomark',
    chipClass: 'bg-lime-600 hover:bg-lime-700 text-white',
    buttonClass:
      'border-lime-300 bg-lime-50 text-lime-700 data-[selected=true]:bg-lime-600 data-[selected=true]:text-white data-[selected=true]:border-lime-600',
  },
  {
    id: 'arpico',
    label: 'Arpico',
    chipClass: 'bg-blue-600 hover:bg-blue-700 text-white',
    buttonClass:
      'border-blue-300 bg-blue-50 text-blue-700 data-[selected=true]:bg-blue-600 data-[selected=true]:text-white data-[selected=true]:border-blue-600',
  },
  {
    id: 'spar',
    label: 'Spar',
    chipClass: 'bg-green-700 hover:bg-green-800 text-white',
    buttonClass:
      'border-green-300 bg-green-50 text-green-700 data-[selected=true]:bg-green-700 data-[selected=true]:text-white data-[selected=true]:border-green-700',
  },
  {
    id: 'kapruka',
    label: 'Kapruka',
    chipClass: 'bg-rose-600 hover:bg-rose-700 text-white',
    buttonClass:
      'border-rose-300 bg-rose-50 text-rose-700 data-[selected=true]:bg-rose-600 data-[selected=true]:text-white data-[selected=true]:border-rose-600',
  },
  {
    id: 'catchme',
    label: 'CatchMe.lk',
    chipClass: 'bg-violet-600 hover:bg-violet-700 text-white',
    buttonClass:
      'border-violet-300 bg-violet-50 text-violet-700 data-[selected=true]:bg-violet-600 data-[selected=true]:text-white data-[selected=true]:border-violet-600',
  },
];

const PROVIDER_META: Record<LankaProvider, LankaProviderMeta> = LANKA_PROVIDERS.reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<LankaProvider, LankaProviderMeta>,
);

export function getLankaProviderMeta(id: LankaProvider): LankaProviderMeta {
  return PROVIDER_META[id];
}

// PickMe has no public per-item search URL today (the user's spec notes
// this) — fall back to their landing page so the user is still handed off
// to the native PickMe app via Android App Links / Universal Links.
export function buildLankaProviderUrl(provider: LankaProvider, itemName: string): string {
  const q = encodeURIComponent(itemName.trim());
  switch (provider) {
    case 'keells':
      return `https://www.keellssuper.com/productSearch?searchText=${q}`;
    case 'cargills':
      return `https://cargillsonline.com/Web/Search?search=${q}`;
    case 'daraz':
      return `https://www.daraz.lk/catalog/?q=${q}`;
    case 'ubereats':
      return `https://www.ubereats.com/lk/search?q=${q}`;
    case 'pickme':
      return `https://pickme.lk/`;
    case 'glomark':
      return `https://glomark.lk/search?q=${q}`;
    case 'arpico':
      return `https://arpicosuperstore.com/search?q=${q}`;
    case 'spar':
      return `https://www.spar.lk/search?q=${q}`;
    case 'kapruka':
      return `https://www.kapruka.com/search?q=${q}`;
    case 'catchme':
      return `https://catchme.lk/search?q=${q}`;
  }
}

// ─── Preferred-providers storage ─────────────────────────────────────────

const STORAGE_KEY = 'nestnutrin.preferredLankaProviders';
const DEFAULT_PICKS: ReadonlyArray<LankaProvider> = ['keells', 'cargills'];
const CHANGE_EVENT = 'nestnutrin:preferred-lanka-providers-changed';

function isProvider(x: unknown): x is LankaProvider {
  return (
    x === 'keells' ||
    x === 'cargills' ||
    x === 'daraz' ||
    x === 'ubereats' ||
    x === 'pickme' ||
    x === 'glomark' ||
    x === 'arpico' ||
    x === 'spar' ||
    x === 'kapruka' ||
    x === 'catchme'
  );
}

function readStored(): LankaProvider[] {
  if (typeof window === 'undefined') return [...DEFAULT_PICKS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_PICKS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PICKS];
    const ids = parsed.filter(isProvider);
    const seen = new Set<LankaProvider>();
    const out: LankaProvider[] = [];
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

export function usePreferredLankaProviders(): {
  picks: LankaProvider[];
  toggle: (id: LankaProvider) => void;
  setPicks: (next: LankaProvider[]) => void;
} {
  const [picks, setPicksState] = useState<LankaProvider[]>(() => readStored());

  useEffect(() => {
    const sync = () => setPicksState(readStored());
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const persist = useCallback((next: LankaProvider[]) => {
    const trimmed = next.slice(0, 2);
    setPicksState(trimmed);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      /* private-mode Safari — in-memory state still updates */
    }
  }, []);

  const toggle = useCallback((id: LankaProvider) => {
    setPicksState((prev) => {
      let next: LankaProvider[];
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
