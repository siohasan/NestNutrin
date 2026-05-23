import { ExternalLink } from 'lucide-react';
import {
  buildIndiaProviderUrl,
  getIndiaProviderMeta,
  usePreferredIndiaProviders,
  type IndiaProvider,
} from '@/lib/indiaProviders';

interface Props {
  itemName: string;
  layout?: 'stacked' | 'inline';
  onProviderClick?: (provider: IndiaProvider, itemName: string) => void;
}

// India counterpart of PreferredProviderChips — renders one "Find on X"
// button per preferred Indian grocery provider, deep-linking to that
// partner's search URL. On Android / iOS with the partner's app installed
// the system intercepts the URL and opens the native app via App Links /
// Universal Links; otherwise the browser opens the search page.
export default function PreferredIndiaProviderChips({
  itemName,
  layout = 'stacked',
  onProviderClick,
}: Props) {
  const { picks } = usePreferredIndiaProviders();

  if (picks.length === 0) return null;

  const wrapClass =
    layout === 'stacked'
      ? 'flex flex-col gap-1 flex-shrink-0 min-w-[120px]'
      : 'grid grid-cols-2 gap-1.5';

  return (
    <div className={wrapClass}>
      {picks.map((p) => {
        const meta = getIndiaProviderMeta(p);
        const href = buildIndiaProviderUrl(p, itemName);
        return (
          <a
            key={p}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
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
