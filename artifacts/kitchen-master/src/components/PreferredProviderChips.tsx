import { ExternalLink } from 'lucide-react';
import {
  buildProviderUrl,
  getProviderMeta,
  usePreferredProviders,
  type UAEProvider,
} from '@/lib/uaeProviders';

interface Props {
  itemName: string;
  // Stacked = column layout (used inside the dense planner grocery list).
  // Inline = row layout (used inside the shopping suggestion cards).
  layout?: 'stacked' | 'inline';
  // Optional click-tracking hook so callers can wire their own analytics
  // without this component pulling in a specific tracker.
  onProviderClick?: (provider: UAEProvider, itemName: string) => void;
}

// Renders one "Find on X" button per preferred provider, deep-linking to
// that provider's search URL with the URL-encoded ingredient name. Used on
// the grocery list and Smart Shopping pages.
export default function PreferredProviderChips({
  itemName,
  layout = 'stacked',
  onProviderClick,
}: Props) {
  const { picks } = usePreferredProviders();

  if (picks.length === 0) return null;

  const wrapClass =
    layout === 'stacked'
      ? 'flex flex-col gap-1 flex-shrink-0 min-w-[120px]'
      : 'grid grid-cols-2 gap-1.5';

  return (
    <div className={wrapClass}>
      {picks.map((p) => {
        const meta = getProviderMeta(p);
        const href = buildProviderUrl(p, itemName);
        return (
          <a
            key={p}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              // Caller may live inside a clickable row — stop propagation
              // so the row's onClick (mark-purchased, open-detail, etc.)
              // doesn't fire when the user just wants to open the partner.
              e.stopPropagation();
              onProviderClick?.(p, itemName);
            }}
            className={`flex items-center justify-between gap-2 rounded-full pl-2.5 pr-2 py-1 text-[10px] font-bold transition-colors ${meta.chipClass}`}
            title={`Find ${itemName} on ${meta.label}`}
          >
            <span className="flex items-center gap-1 truncate">
              {meta.label}
              <ExternalLink size={9} className="flex-shrink-0" />
            </span>
          </a>
        );
      })}
    </div>
  );
}
