import { ExternalLink, Smartphone } from 'lucide-react';
import {
  buildKsaProviderUrl,
  getKsaProviderMeta,
  isAppOnlyKsaProvider,
  usePreferredKsaProviders,
  type KsaProvider,
} from '@/lib/ksaProviders';

interface Props {
  itemName: string;
  layout?: 'stacked' | 'inline';
  onProviderClick?: (provider: KsaProvider, itemName: string) => void;
}

export default function PreferredKsaProviderChips({
  itemName,
  layout = 'stacked',
  onProviderClick,
}: Props) {
  const { picks } = usePreferredKsaProviders();

  if (picks.length === 0) return null;

  const wrapClass =
    layout === 'stacked'
      ? 'flex flex-col gap-1 flex-shrink-0 min-w-[120px]'
      : 'grid grid-cols-2 gap-1.5';

  return (
    <div className={wrapClass}>
      {picks.map((p) => {
        const meta = getKsaProviderMeta(p);
        const href = buildKsaProviderUrl(p, itemName);
        const appOnly = isAppOnlyKsaProvider(p);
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
