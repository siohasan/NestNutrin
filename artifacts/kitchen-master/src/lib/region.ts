// Shared region helpers — drives the country/state picker on the profile
// page and the country-aware visibility of grocery delivery partners.
//
// Keep this file framework-free so it can be imported from any page.

import type { Store } from '@/pages/shopping';

// ─── Country / state catalog ──────────────────────────────────────────────
// The country list mirrors the COUNTRY_CODES map on the API server so that
// member-id generation and partner visibility stay in sync. States are only
// curated for the two countries where we currently have a delivery partner;
// every other country falls back to a free-text input on the profile page.

export const COUNTRIES: ReadonlyArray<string> = [
  'India',
  'United Arab Emirates',
  'United States',
  'United Kingdom',
  'Canada',
  'Australia',
  'New Zealand',
  'Singapore',
  'Malaysia',
  'Saudi Arabia',
  'Qatar',
  'Bahrain',
  'Kuwait',
  'Oman',
  'Germany',
  'France',
  'Netherlands',
  'Sweden',
  'Norway',
  'Denmark',
  'Switzerland',
  'South Africa',
  'Kenya',
  'Sri Lanka',
  'Bangladesh',
  'Pakistan',
  'Nepal',
  'Bhutan',
  'Myanmar',
  'Thailand',
  'Indonesia',
  'Philippines',
  'Japan',
  'South Korea',
  'China',
  'Hong Kong',
];

export const INDIA_STATES: ReadonlyArray<string> = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka',
  'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  // Union Territories
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];

export const UAE_EMIRATES: ReadonlyArray<string> = [
  'Abu Dhabi', 'Dubai', 'Sharjah', 'Ajman', 'Umm Al Quwain', 'Ras Al Khaimah', 'Fujairah',
];

export function statesForCountry(country: string | null | undefined): ReadonlyArray<string> {
  const c = (country ?? '').trim();
  if (c === 'India') return INDIA_STATES;
  if (c === 'United Arab Emirates' || c === 'UAE') return UAE_EMIRATES;
  return [];
}

// ─── Partner visibility ───────────────────────────────────────────────────
// India profiles see the two Indian quick-commerce partners (Instamart,
// Blinkit); UAE profiles see Noon. Everywhere else we fall back to showing
// every partner so the user is never stuck with an empty footer — they can
// still pick whichever store they happen to use.

export function availableStores(country: string | null | undefined): ReadonlyArray<Store> {
  const c = (country ?? '').trim();
  if (c === 'India') return ['instamart', 'blinkit'];
  if (c === 'United Arab Emirates' || c === 'UAE') return ['noon', 'instashop'];
  // Other countries have no integrated delivery partner. Returning the Indian
  // stores here leaked INR (₹) pack prices to non-India users (the pack
  // catalogue is India-only INR). No partner footer; the grocery list still works.
  return [];
}

// ─── Currency ─────────────────────────────────────────────────────────────
// India shows ₹ (INR), UAE / GCC shows AED. Everywhere else falls back
// to ₹ for now since the seed-price tables are INR-based; receipt prices
// always use whatever currency the scan reported.

export type CurrencyCode = 'INR' | 'AED' | 'USD';

export function currencyForCountry(country: string | null | undefined): {
  code: CurrencyCode;
  symbol: string;
} {
  const c = (country ?? '').trim();
  if (c === 'United Arab Emirates' || c === 'UAE' ||
      c === 'Saudi Arabia' || c === 'Qatar' || c === 'Bahrain' ||
      c === 'Kuwait' || c === 'Oman') {
    return { code: 'AED', symbol: 'AED ' };
  }
  if (c === 'United States') return { code: 'USD', symbol: '$' };
  return { code: 'INR', symbol: '₹' };
}

// Profile country can live under either `country` (legacy) or `n` (new
// shorthand used by the API to keep payloads small). This helper returns
// whichever is present so partner visibility stays correct.
export function profileCountry(profile: unknown): string | null | undefined {
  if (!profile || typeof profile !== 'object') return undefined;
  const p = profile as { country?: string | null; n?: string | null };
  return p.country ?? p.n;
}
