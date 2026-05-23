import { ExternalLink, Smartphone } from 'lucide-react';
import {
  buildChinaProviderUrl,
  getChinaProviderMeta,
  isAppOnlyChinaProvider,
  usePreferredChinaProviders,
  type ChinaProvider,
} from '@/lib/chinaProviders';

interface Props {
  itemName: string;
  layout?: 'stacked' | 'inline';
  onProviderClick?: (provider: ChinaProvider, itemName: string) => void;
}

// China counterpart of PreferredProviderChips — renders one "Find on X"
// button per preferred Chinese grocery provider. Most Chinese providers
// only expose a custom URI scheme (e.g. `hema://`, `pinduoduo://`); on
// mobile with the partner app installed the OS hands off to the native
// app. On desktop / browsers without the app the link no-ops — we
// surface a tiny phone icon for those entries so the user knows they
// need the app installed.
export default function PreferredChinaProviderChips({
  itemName,
  layout = 'stacked',
  onProviderClick,
}: Props) {
  const { picks } = usePreferredChinaProviders();

  if (picks.length === 0) return null;

  const wrapClass =
    layout === 'stacked'
      ? 'flex flex-col gap-1 flex-shrink-0 min-w-[120px]'
      : 'grid grid-cols-2 gap-1.5';

  return (
    <div className={wrapClass}>
      {picks.map((p) => {
        const meta = getChinaProviderMeta(p);
        const href = buildChinaProviderUrl(p, itemName);
        const appOnly = isAppOnlyChinaProvider(p);
        const Icon = appOnly ? Smartphone : ExternalLink;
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
            title={
              appOnly
                ? `Open ${itemName} in the ${meta.label} app (requires the app to be installed)`
                : `Find ${itemName} on ${meta.label}`
            }
          >
            <span className="flex items-center gap-1 truncate">
              {meta.label}
              <Icon size={9} className="flex-shrink-0" />
            </span>
          </a>
        );
      })}
    </div>
  );
}
