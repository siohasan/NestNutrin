// In-app shopping assistant — a single checklist (no step-by-step wizard).
//
// Grocery partners only accept ONE search term per link, so we can't push a
// whole basket in one go. Instead of forcing the user through an "Open next →
// Open next" sequence, we show the whole list at once: tap a row to open that
// item in the store (one search), then tick it off once it's in your cart. When
// you're done, one button marks the ticked items as bought.
//
// We don't embed the store in an iframe — every partner sends
// X-Frame-Options: DENY — so each row opens the store in a new tab/app via a
// programmatic <a target="_blank"> click (reliable even inside iOS PWAs). All
// URLs carry the affiliate UTM params from buildPartnerUrl()/buildUrl().

import { useEffect, useState } from 'react';
import { Check, ExternalLink, ShoppingCart } from 'lucide-react';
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
  // Called when the user taps "Mark N bought" — the parent marks those items
  // purchased in the cart. Kitchen stock is added separately by scanning the
  // receipt (which also auto-clears the list).
  onShoppingComplete?: (items: ShoppingAssistantItem[]) => void;
  // Optional overrides for the multi-provider system (UAE/GCC/etc.).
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
  onShoppingComplete,
  storeLabel,
  accentClass,
  buildUrl,
}: Props) {
  // Items the user ticked as "in my cart / got it". This is the source of truth
  // for what gets marked purchased — opening a row also ticks it (you opened it
  // to add it), but the user can untick anything they didn't actually buy.
  const [checked, setChecked] = useState<Set<number>>(new Set());

  const label = storeLabel ?? STORE_LABEL[store];
  const accent = accentClass ?? `${STORE_BG[store]} ${STORE_BG_TEXT[store]}`;

  // Reset whenever the assistant is opened with a new run.
  useEffect(() => {
    if (open) setChecked(new Set());
  }, [open]);

  if (!open || items.length === 0) return null;

  const urlFor = (name: string) => (buildUrl ? buildUrl(name) : buildPartnerUrl(store, name));

  const toggle = (i: number) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  };

  const openItem = (i: number) => {
    const it = items[i];
    if (!it) return;
    const url = urlFor(it.name);
    if (url) {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
      onItemOpened?.(it, i);
    }
    // Opening an item ticks it — you opened it to add it. Untick if you didn't.
    setChecked((prev) => new Set(prev).add(i));
  };

  const markBought = () => {
    const bought = items.filter((_, i) => checked.has(i));
    if (bought.length > 0) onShoppingComplete?.(bought);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 flex items-stretch justify-center">
      <div className="w-full max-w-[390px] h-full bg-white flex flex-col overflow-hidden">
        {/* Header ─────────────────────────────────────────────────────── */}
        <div className={`${accent} px-4 py-3 flex items-center justify-between flex-shrink-0`}>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wider font-bold opacity-80">Shopping at</p>
            <h2 className="text-base font-bold truncate">{label}</h2>
          </div>
          <button
            onClick={onClose}
            className="bg-black/15 hover:bg-black/25 rounded-full px-3 py-1.5 text-xs font-bold"
            aria-label="Close"
          >
            Close
          </button>
        </div>

        {/* How-to banner ──────────────────────────────────────────────── */}
        <div className="flex-shrink-0 px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-800 leading-snug">
          {label} only lets you search one item at a time. Tap a row to open it in {label}, add it
          to your cart there, then tick it off here. When you're back, tap <b>Mark bought</b>.
        </div>

        {/* Checklist ──────────────────────────────────────────────────── */}
        <div className="flex-1 overflow-y-auto min-h-0">
          <div className="px-4 py-2 text-[10px] uppercase tracking-wider text-muted-foreground font-bold flex items-center justify-between sticky top-0 bg-white z-10 border-b border-border">
            <span>Your list</span>
            <span>{checked.size}/{items.length} ticked</span>
          </div>
          <ul className="divide-y divide-border">
            {items.map((it, i) => {
              const isChecked = checked.has(i);
              return (
                <li key={`${it.name}-${i}`} className="flex items-center gap-2 px-3 py-2.5">
                  {/* tick */}
                  <button
                    onClick={() => toggle(i)}
                    aria-label={isChecked ? 'Untick' : 'Tick as bought'}
                    className={`flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center border-2 transition-colors ${
                      isChecked ? 'bg-green-500 border-green-500 text-white' : 'border-muted-foreground/40 text-transparent'
                    }`}
                  >
                    <Check size={14} />
                  </button>
                  {/* name → opens the item in the store */}
                  <button
                    onClick={() => openItem(i)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className={`text-sm font-semibold truncate ${isChecked ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
                      {it.name}
                    </p>
                    {it.detail && <p className="text-[10px] text-muted-foreground truncate">{it.detail}</p>}
                  </button>
                  {/* open in store */}
                  <button
                    onClick={() => openItem(i)}
                    className={`flex-shrink-0 inline-flex items-center gap-1 rounded-full px-3 h-8 text-[11px] font-bold ${accent} hover:opacity-90`}
                    aria-label={`Open ${it.name} in ${label}`}
                  >
                    <ExternalLink size={12} /> Open
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Footer ─────────────────────────────────────────────────────── */}
        <div className="flex-shrink-0 px-4 py-3 border-t border-border bg-white">
          <Button
            onClick={markBought}
            disabled={checked.size === 0}
            className={`w-full h-12 rounded-[14px] font-bold gap-2 ${accent} hover:opacity-90 disabled:opacity-50`}
          >
            <ShoppingCart size={16} />
            {checked.size === 0 ? 'Tick items as you add them' : `Mark ${checked.size} bought`}
          </Button>
          <p className="text-[10px] text-muted-foreground text-center mt-1.5">
            Scan your receipt afterwards to add them to your kitchen — it also clears them here.
          </p>
        </div>
      </div>
    </div>
  );
}
