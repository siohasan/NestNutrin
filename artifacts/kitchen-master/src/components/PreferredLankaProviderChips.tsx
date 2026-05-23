import { ExternalLink } from 'lucide-react';
import {
  buildLankaProviderUrl,
  getLankaProviderMeta,
  usePreferredLankaProviders,
  type LankaProvider,
} from '@/lib/lankaProviders';

interface Props {
  itemName: string;
  layout?: 'stacked' | 'inline';
  onProviderClick?: (provider: LankaProvider, itemName: string) => void;
}

// Sri Lanka counterpart of PreferredProviderChips — renders one
// "Find on X" button per preferred LK grocery provider, deep-linking
// to the search URL. The OS hands off to the native partner app via
// App Links / Universal Links when installed; otherwise it opens the
// search page in the browser.
export default function PreferredLankaProviderChips({
  itemName,
  layout = 'stacked',
  onProviderClick,
}: Props) {
  const { picks } = usePreferredLankaProviders();

  if (picks.length === 0) return null;

  const wrapClass =
    layout === 'stacked'
      ? 'flex flex-col gap-1 flex-shrink-0 min-w-[120px]'
      : 'grid grid-cols-2 gap-1.5';

  return (
    <div className={wrapClass}>
      {picks.map((p) => {
        const meta = getLankaProviderMeta(p);
        const href = buildLankaProviderUrl(p, itemName);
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
