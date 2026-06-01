// In-app shopping assistant — fullscreen split-screen modal that walks the
// user through their basket one item at a time without leaving NestNutrin.
//
// Layout (mobile, 390×844):
//   ┌─ header ────────────── store + Done ─┐
//   │ list of items, current highlighted    │  ~38% of remaining height
//   ├──────────────────────────────────────┤
//   │ explanatory banner                    │
//   │                                       │
//   │ <iframe>            +                 │  ~remaining height
//   │ "Open in store" CTA  ← shown shortly  │
//   │  after iframe load (sites all set     │
//   │  X-Frame-Options: DENY so the         │
//   │  iframe won't actually render)        │
//   ├──────────────────────────────────────┤
//   │  [Open]    [Next item / Finish]       │
//   └──────────────────────────────────────┘
//
// All partner URLs already include affiliate UTM params via
// buildPartnerUrl(), so the tracking ID is attached to every item the
// user opens through this flow — both the iframe attempt and the
// fallback "Open in store" tab use the same URL.

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, ExternalLink, ShoppingCart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { type Store, STORE_LABEL, buildPartnerUrl } from '@/pages/shopping';

export interface ShoppingAssistantItem {
  name: string;
  detail?: string;
}

interface Props {
  open: boolean;
  store: Store;
  items: ShoppingAssistantItem[];
  onClose: () => void;
  onItemOpened?: (item: ShoppingAssistantItem, index: number) => void;
  // Optional overrides for the multi-provider system (UAE/GCC/etc.). When a
  // caller passes these, the assistant uses the chosen provider's label,
  // accent colour and deep-link builder instead of the legacy `store` maps —
  // so a user who picked Talabat actually shops Talabat, not the default Noon.
  storeLabel?: string;
  accentClass?: string; // combined background + text, e.g. "bg-fuchsia-600 text-white"
  buildUrl?: (itemName: string) => string;
}

const STORE_BG: Record<Store, string> = {
  instamart: 'bg-orange-500',
  blinkit: 'bg-yellow-500',
  noon: 'bg-fuchsia-600',
  instashop: 'bg-emerald-600',
};

const STORE_BG_TEXT: Record<Store, string> = {
  instamart: 'text-white',
  blinkit: 'text-yellow-900',
  noon: 'text-white',
  instashop: 'text-white',
};

export default function ShoppingAssistant({
  open,
  store,
  items,
  onClose,
  onItemOpened,
  storeLabel,
  accentClass,
  buildUrl,
}: Props) {
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState<Set<number>>(new Set());
  // The fallback CTA appears after a short delay on every navigation.
  // We can't reliably detect X-Frame-Options blocking from JS (cross-origin
  // iframes silently fail), so we surface the "Open in store" affordance
  // proactively rather than make the user wait on a blank panel.
  const [showFallback, setShowFallback] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const current = items[index];
  const label = storeLabel ?? STORE_LABEL[store];
  const accent = accentClass ?? `${STORE_BG[store]} ${STORE_BG_TEXT[store]}`;
  const url = current
    ? buildUrl
      ? buildUrl(current.name)
      : buildPartnerUrl(store, current.name)
    : '';

  // Reset state whenever the assistant is opened with a new run.
  useEffect(() => {
    if (open) {
      setIndex(0);
      setDone(new Set());
    }
  }, [open]);

  // On every active-item change reset the fallback timer. (Affiliate
  // tracking is fired on the explicit "Open" tap below — not here — so
  // scrolling through the list doesn't generate phantom click events.)
  useEffect(() => {
    if (!open || !current) return;
    setShowFallback(false);
    const t = setTimeout(() => setShowFallback(true), 1800);
    return () => clearTimeout(t);
  }, [index, open, current]);

  if (!open || items.length === 0) return null;

  const advance = () => {
    setDone(prev => {
      const next = new Set(prev);
      next.add(index);
      return next;
    });
    if (index < items.length - 1) {
      setIndex(index + 1);
    } else {
      onClose();
    }
  };

  const openInStoreTab = () => {
    if (!current || !url) return;
    // Open inside the user-gesture. `window.open(_blank)` is an unreliable
    // no-op inside installed (standalone) iOS PWAs and sandboxed iframes, so
    // we open via a programmatic <a target="_blank"> click instead — that
    // reliably hands off to the browser / store app in every context.
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    onItemOpened?.(current, index);
    setDone(prev => {
      const next = new Set(prev);
      next.add(index);
      return next;
    });
  };

  const headerCls = accent;
  const pillCls = accent;

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 flex items-stretch justify-center">
      <div className="w-full max-w-[390px] h-full bg-white flex flex-col overflow-hidden">
        {/* Header ─────────────────────────────────────────────────────── */}
        <div className={`${headerCls} px-4 py-3 flex items-center justify-between flex-shrink-0`}>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wider font-bold opacity-80">Shopping at</p>
            <h2 className="text-base font-bold truncate">{label}</h2>
          </div>
          <button
            onClick={onClose}
            className="bg-black/15 hover:bg-black/25 rounded-full px-3 py-1.5 text-xs font-bold flex items-center gap-1"
            aria-label="Done shopping"
          >
            <Check size={14} /> Done
          </button>
        </div>

        {/* Item list ──────────────────────────────────────────────────── */}
        <div className="flex-shrink-0 max-h-[38vh] overflow-y-auto border-b border-border">
          <div className="px-4 py-2 text-[10px] uppercase tracking-wider text-muted-foreground font-bold flex items-center justify-between sticky top-0 bg-white z-10">
            <span>Your list</span>
            <span>{done.size}/{items.length} added</span>
          </div>
          <ul className="divide-y divide-border">
            {items.map((it, i) => {
              const isDone = done.has(i);
              const isActive = i === index;
              return (
                <li key={`${it.name}-${i}`}>
                  <button
                    onClick={() => setIndex(i)}
                    className={`w-full flex items-center gap-2 px-4 py-2.5 text-left transition-colors ${
                      isActive ? 'bg-secondary/10' : isDone ? 'opacity-60 hover:opacity-100' : 'hover:bg-muted/40'
                    }`}
                  >
                    <span
                      className={`flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
                        isActive ? pillCls : isDone ? 'bg-green-500 text-white' : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {isDone ? <Check size={12} /> : i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold truncate text-foreground">{it.name}</p>
                      {it.detail && (
                        <p className="text-[10px] text-muted-foreground truncate">{it.detail}</p>
                      )}
                    </div>
                    {isActive && <ChevronRight size={16} className="text-secondary flex-shrink-0" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Status banner ──────────────────────────────────────────────── */}
        <div className="flex-shrink-0 px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-800 leading-snug">
          {label} blocks loading inside other apps for security. Tap the button below to add this item, then come back for the next one — your cart will keep all items.
        </div>

        {/* Webview area ───────────────────────────────────────────────── */}
        <div className="flex-1 relative bg-muted/20 min-h-0">
          {current && (
            <>
              <iframe
                ref={iframeRef}
                key={url}
                src={url}
                title={`${label} search for ${current.name}`}
                className="absolute inset-0 w-full h-full border-0"
                sandbox="allow-same-origin allow-scripts allow-forms allow-popups"
                referrerPolicy="no-referrer-when-downgrade"
              />
              {showFallback && (
                <div className="absolute inset-0 bg-white/97 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center">
                  <div className={`w-14 h-14 rounded-full ${headerCls} flex items-center justify-center mb-3 shadow-sm`}>
                    <ShoppingCart size={26} />
                  </div>
                  <h3 className="font-bold text-base text-foreground">{current.name}</h3>
                  {current.detail && (
                    <p className="text-xs text-muted-foreground mt-0.5">{current.detail}</p>
                  )}
                  <p className="text-xs text-muted-foreground mt-3 max-w-[260px] leading-snug">
                    {label} doesn't allow its pages to load inside other apps. Open it, add to cart, then come back here for the next item.
                  </p>
                  <Button
                    onClick={openInStoreTab}
                    className={`mt-4 ${headerCls} hover:opacity-90 rounded-full px-6 h-11 font-semibold gap-2 shadow-md`}
                  >
                    Open in {label} <ExternalLink size={14} />
                  </Button>
                  <p className="text-[10px] text-muted-foreground mt-3 max-w-[260px]">
                    Item {index + 1} of {items.length} · affiliate link
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer controls ────────────────────────────────────────────── */}
        <div className="flex-shrink-0 px-4 py-3 border-t border-border bg-white flex items-center gap-2">
          <Button
            variant="outline"
            onClick={openInStoreTab}
            className="flex-1 h-11 rounded-[12px] gap-1.5 font-semibold"
          >
            <ExternalLink size={14} /> Open
          </Button>
          <Button
            onClick={advance}
            className={`flex-[1.4] h-11 rounded-[12px] font-semibold gap-1.5 ${headerCls} hover:opacity-90`}
          >
            {index < items.length - 1 ? (
              <>Next item <ChevronRight size={16} /></>
            ) : (
              <>Finish <Check size={16} /></>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
