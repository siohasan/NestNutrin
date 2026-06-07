// Resolves the deep-link URL for the user's PRIMARY preferred grocery
// provider, given their country. Centralises the per-region provider hooks
// + URL builders so callers (e.g. the planner "My Cart" footer) can open a
// grocery item in the right external app without re-wiring every region.
//
// Each region hook's `picks` always has a sensible first element (it falls
// back to that region's DEFAULT_PICKS), so `picks[0]` is safe; the `??`
// literals are belt-and-braces only.

import { useCallback } from 'react';
import { usePreferredProviders, buildProviderUrl } from './uaeProviders';
import { usePreferredIndiaProviders, buildIndiaProviderUrl } from './indiaProviders';
import { usePreferredLankaProviders, buildLankaProviderUrl } from './lankaProviders';
import { usePreferredPakistanProviders, buildPakistanProviderUrl } from './pakistanProviders';
import { usePreferredChinaProviders, buildChinaProviderUrl } from './chinaProviders';
import { usePreferredKsaProviders, buildKsaProviderUrl } from './ksaProviders';
import { usePreferredQatarProviders, buildQatarProviderUrl } from './qatarProviders';
import { usePreferredOmanProviders, buildOmanProviderUrl } from './omanProviders';
import { usePreferredUsaProviders, buildUsaProviderUrl } from './usaProviders';
import { usePreferredCanadaProviders, buildCanadaProviderUrl } from './canadaProviders';

export function useFirstPreferredProviderUrl(): (
  country: string | null | undefined,
  itemName: string,
) => string {
  const uae = usePreferredProviders();
  const india = usePreferredIndiaProviders();
  const lanka = usePreferredLankaProviders();
  const pakistan = usePreferredPakistanProviders();
  const china = usePreferredChinaProviders();
  const ksa = usePreferredKsaProviders();
  const qatar = usePreferredQatarProviders();
  const oman = usePreferredOmanProviders();
  const usa = usePreferredUsaProviders();
  const canada = usePreferredCanadaProviders();

  return useCallback(
    (country, itemName) => {
      const c = (country ?? '').trim();
      if (c === 'United Arab Emirates' || c === 'UAE')
        return buildProviderUrl(uae.picks[0] ?? 'noon', itemName);
      if (c === 'Sri Lanka')
        return buildLankaProviderUrl(lanka.picks[0] ?? 'keells', itemName);
      if (c === 'Pakistan')
        return buildPakistanProviderUrl(pakistan.picks[0] ?? 'pandamart', itemName);
      if (c === 'China')
        return buildChinaProviderUrl(china.picks[0] ?? 'meituan', itemName);
      if (c === 'Saudi Arabia' || c === 'KSA')
        return buildKsaProviderUrl(ksa.picks[0] ?? 'hungerstation', itemName);
      if (c === 'Qatar')
        return buildQatarProviderUrl(qatar.picks[0] ?? 'talabatqa', itemName);
      if (c === 'Oman')
        return buildOmanProviderUrl(oman.picks[0] ?? 'talabatom', itemName);
      if (
        c === 'United States' ||
        c === 'United States of America' ||
        c === 'USA' ||
        c === 'US'
      )
        return buildUsaProviderUrl(usa.picks[0] ?? 'instacart', itemName);
      if (c === 'Canada')
        return buildCanadaProviderUrl(canada.picks[0] ?? 'instacartca', itemName);
      // Default market is India (INR-based seed data) → Blinkit.
      return buildIndiaProviderUrl(india.picks[0] ?? 'blinkit', itemName);
    },
    [
      uae.picks,
      india.picks,
      lanka.picks,
      pakistan.picks,
      china.picks,
      ksa.picks,
      qatar.picks,
      oman.picks,
      usa.picks,
      canada.picks,
    ],
  );
}
