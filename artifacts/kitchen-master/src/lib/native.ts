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
const DINNER_REMINDER_ID = 1003; // "what's for dinner?" — every day, evening
const REMINDER_IDS = [MEAL_REMINDER_ID, SHOP_REMINDER_ID, DINNER_REMINDER_ID];

const OPTOUT_KEY = 'nn-reminders-optout'; // set when the user turns reminders OFF
const ASKED_KEY = 'nn-notif-asked'; // so we prompt for permission at most once

const getFlag = (k: string) => {
  try { return localStorage.getItem(k) === '1'; } catch { return false; }
};
const setFlag = (k: string, v: boolean) => {
  try { v ? localStorage.setItem(k, '1') : localStorage.removeItem(k); } catch { /* ignore */ }
};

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
 * Schedule the recurring on-device reminders (idempotent — same ids overwrite):
 *   • daily 09:00  — plan today's meals
 *   • daily 17:30  — what's for dinner? (the strongest come-back-tonight hook)
 *   • weekly Sat 10:00 — grocery run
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
          body: 'A minute now saves the “what to cook?” panic later. Open NestNutrin.',
          schedule: { on: { hour: 9, minute: 0 }, allowWhileIdle: true },
        },
        {
          id: DINNER_REMINDER_ID,
          title: 'What’s for dinner tonight? 🍛',
          body: 'See your family’s plan, portions and grocery list in NestNutrin.',
          schedule: { on: { hour: 17, minute: 30 }, allowWhileIdle: true },
        },
        {
          id: SHOP_REMINDER_ID,
          title: 'Grocery run coming up 🛒',
          body: 'Review your smart shopping list before you head to the store.',
          schedule: { on: { weekday: 7, hour: 10, minute: 0 }, allowWhileIdle: true },
        },
      ],
    });
    setFlag(OPTOUT_KEY, false); // explicit enable clears any prior opt-out
    return true;
  } catch {
    return false;
  }
}

export async function disableMealReminders(): Promise<void> {
  setFlag(OPTOUT_KEY, true); // remember: don't auto-reschedule after this
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalNotifications.cancel({
      notifications: REMINDER_IDS.map((id) => ({ id })),
    });
  } catch {
    /* ignore */
  }
}

/**
 * Auto-enable daily reminders for signed-in users (called on app launch).
 * Respects an explicit opt-out, prompts for permission at most once, and is
 * safe to call every launch (scheduling the same ids just refreshes them).
 * This is what actually pulls people back day-to-day.
 */
export async function ensureDailyRemindersScheduled(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  if (getFlag(OPTOUT_KEY)) return; // user turned them off — honour it
  try {
    const status = await LocalNotifications.checkPermissions();
    if (status.display === 'denied') return; // can't schedule; don't nag
    if (status.display !== 'granted') {
      if (getFlag(ASKED_KEY)) return; // already asked once, not granted — stop
      setFlag(ASKED_KEY, true);
      const req = await LocalNotifications.requestPermissions();
      if (req.display !== 'granted') return;
    }
    await enableMealReminders();
  } catch {
    /* non-fatal */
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
