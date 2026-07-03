// Liquid Glass platform plumbing.
//
// - Tunes glass blur per platform (Android WebView compositing is slower, so
//   it gets 16px/160% vs iOS 24px/180%).
// - Android: full edge-to-edge (content renders behind transparent status +
//   navigation bars; Android 15/SDK 35 enforces this anyway) and injects the
//   REAL window insets as --sat/--sab CSS vars, because env(safe-area-inset-*)
//   is unreliable in Android WebView. iOS keeps env() (viewport-fit=cover).
// - Adds a `kb-open` class on <html> while the on-screen keyboard is visible
//   so the floating tab bar can hide instead of jumping above the keyboard.
import { Capacitor } from '@capacitor/core';

export async function initGlassPlatform(): Promise<void> {
  const root = document.documentElement;
  const platform = Capacitor.getPlatform();

  if (platform === 'android') {
    root.style.setProperty('--glass-blur', '16px');
    root.style.setProperty('--glass-sat', '160%');
  }

  if (!Capacitor.isNativePlatform()) return;

  // Keyboard visibility -> hide the floating tab bar (Android especially:
  // the WebView resizes and a fixed bottom bar would ride up the keyboard).
  try {
    const { Keyboard } = await import('@capacitor/keyboard');
    void Keyboard.addListener('keyboardWillShow', () => root.classList.add('kb-open'));
    void Keyboard.addListener('keyboardWillHide', () => root.classList.remove('kb-open'));
  } catch {
    /* keyboard plugin unavailable (web) — visualViewport fallback below */
  }
  // Fallback/extra signal: visualViewport shrink of >150px means keyboard.
  const vv = window.visualViewport;
  if (vv) {
    const full = vv.height;
    vv.addEventListener('resize', () => {
      root.classList.toggle('kb-open', full - vv.height > 150);
    });
  }

  if (platform === 'android') {
    try {
      const { EdgeToEdge } = await import('@capawesome/capacitor-android-edge-to-edge-support');
      // We draw our own chrome behind the system bars: disable the plugin's
      // automatic padding and read the raw insets instead.
      await EdgeToEdge.disable().catch(() => {});
      const { StatusBar, Style } = await import('@capacitor/status-bar');
      await StatusBar.setOverlaysWebView({ overlay: true });
      const dark = root.classList.contains('dark');
      await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
      const insets = await EdgeToEdge.getInsets();
      const density = window.devicePixelRatio || 1;
      root.style.setProperty('--sat', `${Math.round(insets.top / density)}px`);
      root.style.setProperty('--sab', `${Math.round(insets.bottom / density)}px`);
    } catch {
      // Plugin missing at runtime: fall back to safe defaults so the bars
      // still clear a typical status bar / gesture pill.
      root.style.setProperty('--sat', '28px');
      root.style.setProperty('--sab', '16px');
    }
  }
}
