// Light/dark theme handling. The app's CSS (index.css) switches palette via a
// `dark` class on <html> (`@custom-variant dark (&:is(.dark *))`), so toggling
// that class flips every CSS-variable-driven colour. Preference is persisted in
// localStorage and applied on startup (main.tsx) to avoid a flash.

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'nn-theme';

/** Saved preference, defaulting to light when unset or unavailable. */
export function getStoredTheme(): ThemeMode {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** Apply a theme to the document (no persistence). */
export function applyTheme(mode: ThemeMode): void {
  const root = document.documentElement;
  root.classList.toggle('dark', mode === 'dark');
  // Tell native form controls / scrollbars to match the theme.
  root.style.colorScheme = mode;
  // Keep the native status bar (clock/battery strip) in sync so the app reads
  // as native. Lazy import so Capacitor isn't pulled into the web theme path.
  // No-op off-device.
  void import('./native').then((m) => m.syncStatusBar(mode)).catch(() => {});
}

/** Persist and apply a theme. */
export function setTheme(mode: ThemeMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* storage may be unavailable (private mode) — apply anyway */
  }
  applyTheme(mode);
}
