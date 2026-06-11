/**
 * Google Ads / gtag.js helpers.
 *
 * The gtag.js loader and base `config` calls live in index.html.
 * This module centralises the IDs and conversion events so they're easy to
 * update and reuse. All calls are guarded so analytics can never break the app
 * (e.g. when gtag is blocked by an ad blocker).
 */

// Google Ads tag ID — replace AW-XXXXXXXXXX with your real value.
export const GOOGLE_ADS_ID = 'AW-XXXXXXXXXX';

// Conversion label for a successful signup — replace with your real value.
export const SIGNUP_CONVERSION_LABEL = 'AW-XXXXXXXXXX/YYYYYYYYYYY';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

/** Fire the Google Ads conversion event for a successful signup. */
export function trackSignupConversion(): void {
  try {
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('event', 'conversion', {
        send_to: SIGNUP_CONVERSION_LABEL,
      });
    }
  } catch {
    // Swallow — analytics must never break signup.
  }
}

/** Fire the GA4 standard `sign_up` event for a successful signup. */
export function trackSignup(): void {
  try {
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('event', 'sign_up', { method: 'email' });
    }
  } catch {
    // Swallow — analytics must never break signup.
  }
}
