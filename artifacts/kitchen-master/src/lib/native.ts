// Native device capabilities (Capacitor). Each function guards for platform and
// degrades gracefully on the web so the same UI works everywhere.
//
// These back the iOS "native experience" features:
//   - Share      -> @capacitor/share      (native iOS/Android share sheet)
//   - Reminders  -> @capacitor/local-notifications (on-device meal/grocery reminders)
//   - Location   -> @capacitor/geolocation (Core Location: nearby stores)
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Geolocation } from '@capacitor/geolocation';
import { StatusBar, Style } from '@capacitor/status-bar';

export const isNativePlatform = () => Capacitor.isNativePlatform();

/* ------------------------------------------------------------- Status bar -- */

/**
 * Make the native status bar (clock/battery strip) match the app theme so the
 * app reads as native, not web. On iOS the WebView draws under the status bar
 * (handled by CSS safe-area padding on headers); here we only set the text
 * colour. On Android we also reserve the bar and paint its background.
 */
export async function syncStatusBar(mode: 'light' | 'dark'): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    // Style.Light = dark text (for light backgrounds); Style.Dark = light text.
    await StatusBar.setStyle({ style: mode === 'dark' ? Style.Dark : Style.Light });
    if (Capacitor.getPlatform() === 'android') {
      await StatusBar.setOverlaysWebView({ overlay: false });
      await StatusBar.setBackgroundColor({ color: mode === 'dark' ? '#0b0f14' : '#ffffff' });
    }
  } catch {
    /* status bar plugin unavailable — non-fatal */
  }
}

/* ------------------------------------------------------------------ Share -- */

export type SharePayload = { title?: string; text?: string; url?: string; dialogTitle?: string };

/** Open the native share sheet; falls back to Web Share API, then clipboard. */
export async function shareContent(payload: SharePayload): Promise<'shared' | 'copied' | 'failed'> {
  const { title, text, url, dialogTitle } = payload;
  try {
    if (Capacitor.isNativePlatform()) {
      await Share.share({ title, text, url, dialogTitle });
      return 'shared';
    }
    // Web: prefer the native browser share sheet where available (mobile Safari/Chrome).
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (typeof nav.share === 'function') {
      await nav.share({ title, text, url });
      return 'shared';
    }
    // Last resort: copy a text summary to the clipboard.
    const blob = [title, text, url].filter(Boolean).join('\n');
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(blob);
      return 'copied';
    }
    return 'failed';
  } catch (err) {
    // User cancelling the share sheet throws AbortError — treat as a no-op, not an error.
    const name = (err as { name?: string })?.name;
    if (name === 'AbortError') return 'shared';
    return 'failed';
  }
}

/* ------------------------------------------------------ Local notifications -- */

const MEAL_REMINDER_ID = 1001; // "plan your meals" — every day, morning
const SHOP_REMINDER_ID = 1002; // "check your shopping list" — weekly

/** Ask for notification permission (native only). Returns true if granted. */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const status = await LocalNotifications.checkPermissions();
    if (status.display === 'granted') return true;
    const req = await LocalNotifications.requestPermissions();
    return req.display === 'granted';
  } catch {
    return false;
  }
}

/**
 * Schedule recurring on-device meal & grocery reminders.
 * Meal reminder daily at 09:00; shopping reminder weekly (Saturday 10:00).
 */
export async function enableMealReminders(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  const ok = await ensureNotificationPermission();
  if (!ok) return false;
  try {
    await LocalNotifications.schedule({
      notifications: [
        {
          id: MEAL_REMINDER_ID,
          title: 'Plan today’s meals 🍲',
          body: 'Open NestNutrin to plan healthy, budget-friendly meals for your family.',
          schedule: { on: { hour: 9, minute: 0 }, allowWhileIdle: true },
        },
        {
          id: SHOP_REMINDER_ID,
          title: 'Grocery run coming up 🛒',
          body: 'Review your smart shopping list before you head to the store.',
          schedule: { on: { weekday: 7, hour: 10, minute: 0 }, allowWhileIdle: true },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

export async function disableMealReminders(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalNotifications.cancel({
      notifications: [{ id: MEAL_REMINDER_ID }, { id: SHOP_REMINDER_ID }],
    });
  } catch {
    /* ignore */
  }
}

/** Are the recurring reminders currently scheduled? */
export async function mealRemindersEnabled(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const pending = await LocalNotifications.getPending();
    return pending.notifications.some((n) => n.id === MEAL_REMINDER_ID);
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------- Geolocation -- */

export type Coords = { latitude: number; longitude: number };

/** Get the current device location (Core Location on iOS). null if unavailable/denied. */
export async function getCurrentLocation(): Promise<Coords | null> {
  try {
    if (Capacitor.isNativePlatform()) {
      const perm = await Geolocation.checkPermissions();
      if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
        const req = await Geolocation.requestPermissions();
        if (req.location !== 'granted' && req.coarseLocation !== 'granted') return null;
      }
    }
    const pos = await Geolocation.getCurrentPosition({
      enableHighAccuracy: false,
      timeout: 10_000,
      maximumAge: 300_000,
    });
    return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
  } catch {
    return null;
  }
}

/** Great-circle distance in km between two coordinates (Haversine). */
export function distanceKm(a: Coords, b: Coords): number {
  const R = 6371;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLon = ((b.longitude - a.longitude) * Math.PI) / 180;
  const lat1 = (a.latitude * Math.PI) / 180;
  const lat2 = (b.latitude * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.sin(dLon / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
