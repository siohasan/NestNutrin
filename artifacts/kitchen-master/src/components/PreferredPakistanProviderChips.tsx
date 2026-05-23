import { ExternalLink } from 'lucide-react';
import {
  buildPakistanProviderUrl,
  getPakistanProviderMeta,
  usePreferredPakistanProviders,
  type PakistanProvider,
} from '@/lib/pakistanProviders';

interface Props {
  itemName: string;
  layout?: 'stacked' | 'inline';
  onProviderClick?: (provider: PakistanProvider, itemName: string) => void;
}

// Pakistan counterpart of PreferredProviderChips — renders one
// "Find on X" button per preferred PK grocery provider, deep-linking
// to the URL-encoded search URL. The OS hands off to the native
// partner app via Android App Links / iOS Universal Links when
// installed; otherwise it opens the browser search page.
export default function PreferredPakistanProviderChips({
  itemName,
  layout = 'stacked',
  onProviderClick,
}: Props) {
  const { picks } = usePreferredPakistanProviders();

  if (picks.length === 0) return null;

  const wrapClass =
    layout === 'stacked'
      ? 'flex flex-col gap-1 flex-shrink-0 min-w-[120px]'
      : 'grid grid-cols-2 gap-1.5';

  return (
    <div className={wrapClass}>
      {picks.map((p) => {
        const meta = getPakistanProviderMeta(p);
        const href = buildPakistanProviderUrl(p, itemName);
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
