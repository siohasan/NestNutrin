import { ExternalLink, Smartphone, Globe } from 'lucide-react';
import {
  buildOmanProviderUrl,
  getOmanProviderMeta,
  isAppOnlyOmanProvider,
  isHomepageOnlyOmanProvider,
  usePreferredOmanProviders,
  type OmanProvider,
} from '@/lib/omanProviders';

interface Props {
  itemName: string;
  layout?: 'stacked' | 'inline';
  onProviderClick?: (provider: OmanProvider, itemName: string) => void;
}

export default function PreferredOmanProviderChips({
  itemName,
  layout = 'stacked',
  onProviderClick,
}: Props) {
  const { picks } = usePreferredOmanProviders();

  if (picks.length === 0) return null;

  const wrapClass =
    layout === 'stacked'
      ? 'flex flex-col gap-1 flex-shrink-0 min-w-[120px]'
      : 'grid grid-cols-2 gap-1.5';

  return (
    <div className={wrapClass}>
      {picks.map((p) => {
        const meta = getOmanProviderMeta(p);
        const href = buildOmanProviderUrl(p, itemName);
        const appOnly = isAppOnlyOmanProvider(p);
        const homepageOnly = isHomepageOnlyOmanProvider(p);
        const Icon = appOnly ? Smartphone : homepageOnly ? Globe : ExternalLink;
        const title = appOnly
          ? `Open ${itemName} in the ${meta.label} app (requires the app to be installed)`
          : homepageOnly
            ? `Open ${meta.label} homepage — search for "${itemName}" once it loads`
            : `Find ${itemName} on ${meta.label}`;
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
            title={title}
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
