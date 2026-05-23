// China grocery providers — parallel to the UAE / India / Sri Lanka /
// Pakistan modules. Each region keeps its own list, defaults, storage
// key, and URL spec so they can evolve independently.

import { useCallback, useEffect, useState } from 'react';

export type ChinaProvider =
  | 'meituan'
  | 'eleme'
  | 'jd'
  | 'taobao'
  | 'freshippo'
  | 'pinduoduo'
  | 'dingdong'
  | 'yonghui'
  | 'samsclubcn'
  | 'rtmart';

export interface ChinaProviderMeta {
  id: ChinaProvider;
  label: string;
  chipClass: string;
  buttonClass: string;
}

export const CHINA_PROVIDERS: ReadonlyArray<ChinaProviderMeta> = [
  {
    id: 'meituan',
    label: 'Meituan',
    chipClass: 'bg-yellow-400 hover:bg-yellow-500 text-yellow-950',
    buttonClass:
      'border-yellow-300 bg-yellow-50 text-yellow-800 data-[selected=true]:bg-yellow-400 data-[selected=true]:text-yellow-950 data-[selected=true]:border-yellow-400',
  },
  {
    id: 'eleme',
    label: 'Ele.me',
    chipClass: 'bg-sky-500 hover:bg-sky-600 text-white',
    buttonClass:
      'border-sky-300 bg-sky-50 text-sky-700 data-[selected=true]:bg-sky-500 data-[selected=true]:text-white data-[selected=true]:border-sky-500',
  },
  {
    id: 'jd',
    label: 'JD.com',
    chipClass: 'bg-red-600 hover:bg-red-700 text-white',
    buttonClass:
      'border-red-300 bg-red-50 text-red-700 data-[selected=true]:bg-red-600 data-[selected=true]:text-white data-[selected=true]:border-red-600',
  },
  {
    id: 'taobao',
    label: 'Taobao / Tmall',
    chipClass: 'bg-orange-500 hover:bg-orange-600 text-white',
    buttonClass:
      'border-orange-300 bg-orange-50 text-orange-700 data-[selected=true]:bg-orange-500 data-[selected=true]:text-white data-[selected=true]:border-orange-500',
  },
  {
    id: 'freshippo',
    label: 'Freshippo (Hema)',
    chipClass: 'bg-blue-600 hover:bg-blue-700 text-white',
    buttonClass:
      'border-blue-300 bg-blue-50 text-blue-700 data-[selected=true]:bg-blue-600 data-[selected=true]:text-white data-[selected=true]:border-blue-600',
  },
  {
    id: 'pinduoduo',
    label: 'Pinduoduo',
    chipClass: 'bg-rose-600 hover:bg-rose-700 text-white',
    buttonClass:
      'border-rose-300 bg-rose-50 text-rose-700 data-[selected=true]:bg-rose-600 data-[selected=true]:text-white data-[selected=true]:border-rose-600',
  },
  {
    id: 'dingdong',
    label: 'Dingdong Maicai',
    chipClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    buttonClass:
      'border-emerald-300 bg-emerald-50 text-emerald-700 data-[selected=true]:bg-emerald-600 data-[selected=true]:text-white data-[selected=true]:border-emerald-600',
  },
  {
    id: 'yonghui',
    label: 'Yonghui Life',
    chipClass: 'bg-green-700 hover:bg-green-800 text-white',
    buttonClass:
      'border-green-300 bg-green-50 text-green-700 data-[selected=true]:bg-green-700 data-[selected=true]:text-white data-[selected=true]:border-green-700',
  },
  {
    id: 'samsclubcn',
    label: "Sam's Club",
    chipClass: 'bg-indigo-600 hover:bg-indigo-700 text-white',
    buttonClass:
      'border-indigo-300 bg-indigo-50 text-indigo-700 data-[selected=true]:bg-indigo-600 data-[selected=true]:text-white data-[selected=true]:border-indigo-600',
  },
  {
    id: 'rtmart',
    label: 'RT-Mart',
    chipClass: 'bg-violet-600 hover:bg-violet-700 text-white',
    buttonClass:
      'border-violet-300 bg-violet-50 text-violet-700 data-[selected=true]:bg-violet-600 data-[selected=true]:text-white data-[selected=true]:border-violet-600',
  },
];

const PROVIDER_META: Record<ChinaProvider, ChinaProviderMeta> = CHINA_PROVIDERS.reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<ChinaProvider, ChinaProviderMeta>,
);

export function getChinaProviderMeta(id: ChinaProvider): ChinaProviderMeta {
  return PROVIDER_META[id];
}

// Deep-link URLs per the customer spec. Most Chinese super-apps expose
// only a custom URI scheme (e.g. `hema://`, `pinduoduo://`) — these are
// returned as-is and will hand off to the installed native app on
// mobile via the OS URL resolver. On desktop browsers (or mobile
// browsers without the app installed) the custom-scheme links silently
// no-op; that's the documented behaviour the customer asked for, and
// we surface it in the UI with a visible "Opens in app" hint.
//
// Where the spec provides an https fallback (Taobao) we prefer that so
// the link is always functional. Meituan, Ele.me, and JD all expose
// public mobile-web search pages, which is what the spec lists.
export function buildChinaProviderUrl(provider: ChinaProvider, itemName: string): string {
  const q = encodeURIComponent(itemName.trim());
  switch (provider) {
    case 'meituan':
      return `https://h5.waimai.meituan.com/waimai/mindex/search?kw=${q}`;
    case 'eleme':
      return `https://h5.ele.me/search/?kw=${q}`;
    case 'jd':
      return `https://so.m.jd.com/ware/search.action?keyword=${q}`;
    case 'taobao':
      // Spec lists `taobao://` first with an https fallback. Browsers
      // can't reliably probe whether the native app is installed, so
      // we use the always-working https URL — the OS still hands off
      // to the Taobao app via Universal Links when present.
      return `https://s.m.taobao.com/h5?q=${q}`;
    case 'freshippo':
      return `hema://search?keyword=${q}`;
    case 'pinduoduo':
      return `pinduoduo://com.xunmeng.pinduoduo/search.html?q=${q}`;
    case 'dingdong':
      return `dingdong://search?keyword=${q}`;
    case 'yonghui':
      return `yhlife://search?q=${q}`;
    case 'samsclubcn':
      return `samsclub://search?q=${q}`;
    case 'rtmart':
      return `rtmart://search?q=${q}`;
  }
}

// Providers that are reachable only through a custom URI scheme — we
// flag these so the chip UI can render a tiny "opens in app" hint and
// the parent page can choose to warn when no app is installed.
export function isAppOnlyChinaProvider(provider: ChinaProvider): boolean {
  switch (provider) {
    case 'meituan':
    case 'eleme':
    case 'jd':
    case 'taobao':
      return false;
    case 'freshippo':
    case 'pinduoduo':
    case 'dingdong':
    case 'yonghui':
    case 'samsclubcn':
    case 'rtmart':
      return true;
  }
}

// ─── Preferred-providers storage ─────────────────────────────────────────

const STORAGE_KEY = 'nestnutrin.preferredChinaProviders';
const DEFAULT_PICKS: ReadonlyArray<ChinaProvider> = ['meituan', 'jd'];
const CHANGE_EVENT = 'nestnutrin:preferred-china-providers-changed';

function isProvider(x: unknown): x is ChinaProvider {
  return (
    x === 'meituan' ||
    x === 'eleme' ||
    x === 'jd' ||
    x === 'taobao' ||
    x === 'freshippo' ||
    x === 'pinduoduo' ||
    x === 'dingdong' ||
    x === 'yonghui' ||
    x === 'samsclubcn' ||
    x === 'rtmart'
  );
}

function readStored(): ChinaProvider[] {
  if (typeof window === 'undefined') return [...DEFAULT_PICKS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_PICKS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PICKS];
    const ids = parsed.filter(isProvider);
    const seen = new Set<ChinaProvider>();
    const out: ChinaProvider[] = [];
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

export function usePreferredChinaProviders(): {
  picks: ChinaProvider[];
  toggle: (id: ChinaProvider) => void;
  setPicks: (next: ChinaProvider[]) => void;
} {
  const [picks, setPicksState] = useState<ChinaProvider[]>(() => readStored());

  useEffect(() => {
    const sync = () => setPicksState(readStored());
    window.addEventListener('storage', sync);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const persist = useCallback((next: ChinaProvider[]) => {
    const trimmed = next.slice(0, 2);
    setPicksState(trimmed);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      /* private-mode Safari — in-memory state still updates */
    }
  }, []);

  const toggle = useCallback((id: ChinaProvider) => {
    setPicksState((prev) => {
      let next: ChinaProvider[];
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
