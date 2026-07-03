import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App as CapApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { setBaseUrl, setAuthTokenGetter } from "@workspace/api-client-react";
import { supabase } from "@/lib/supabase";
import type { Session } from "@supabase/supabase-js";
import App from "./App";
import { RootErrorBoundary } from "./components/RootErrorBoundary";
import { applyTheme, getStoredTheme } from "./lib/theme";
import { initGlassPlatform } from "./lib/glassPlatform";
import "./index.css";
import "./styles/glass.css";

// Apply the saved light/dark preference before React renders so there's no flash.
applyTheme(getStoredTheme());

// Liquid Glass platform plumbing: per-platform blur tuning, Android
// edge-to-edge with real insets injected as --sat/--sab CSS vars, and
// keyboard visibility class for the floating tab bar.
void initGlassPlatform();

// Configure API base URL.
// VITE_API_BASE_URL can be set to an absolute URL (e.g. for a deployed backend).
// Leaving it empty uses relative paths (/api/...) so the Vite dev proxy
// and the Replit path-based router both forward requests to the API server.
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
setBaseUrl(apiBaseUrl);

// In Capacitor (iOS/Android), the WebView origin is https://localhost, so any
// raw fetch('/api/...') call resolves to https://localhost/api/... and fails.
// Monkey-patch window.fetch so every relative /api/... URL is routed to the
// remote API host. The api-client already handles this via setBaseUrl, but
// many pages still use raw fetch() directly — this catches them all.
const isCapacitorNative =
  typeof window !== "undefined" &&
  (((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
    .Capacitor?.isNativePlatform?.() ??
    false) ||
    /(android|iphone|ipad|ipod).*capacitor/i.test(
      typeof navigator !== "undefined" ? navigator.userAgent : "",
    ));

// Hard guard: a native build with no VITE_API_BASE_URL means every relative
// /api call resolves to https://localhost inside the WebView and silently
// fails (Receipt Scan, Snap & Analyze, Barcode lookup, passkeys, …). Surface
// the misconfiguration loudly in the device console instead of failing silent.
if (isCapacitorNative && !apiBaseUrl) {
  console.error(
    "VITE_API_BASE_URL is not set — native API calls will fail (they resolve to https://localhost inside the Capacitor WebView). Set VITE_API_BASE_URL to the deployed backend URL at build time.",
  );
}

if (isCapacitorNative && apiBaseUrl) {
  const originalFetch = window.fetch.bind(window);
  const localOrigin = window.location.origin; // e.g. https://localhost

  const rewriteUrl = (raw: string): string | null => {
    // Root-relative: '/api/...' -> prepend remote base
    if (raw.startsWith("/api/") || raw === "/api") {
      return `${apiBaseUrl}${raw}`;
    }
    // Absolute URL with the WebView's local origin (Request/URL objects
    // normalize root-relative paths against location.origin, so we must
    // also catch 'https://localhost/api/...').
    if (raw.startsWith(`${localOrigin}/api/`) || raw === `${localOrigin}/api`) {
      return `${apiBaseUrl}${raw.slice(localOrigin.length)}`;
    }
    return null;
  };

  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    let url: string | null = null;
    if (typeof input === "string") url = input;
    else if (input instanceof URL) url = input.toString();
    else if (typeof Request !== "undefined" && input instanceof Request)
      url = input.url;

    if (url) {
      const rewritten = rewriteUrl(url);
      if (rewritten) {
        if (typeof input === "string") return originalFetch(rewritten, init);
        if (input instanceof URL)
          return originalFetch(new URL(rewritten), init);
        return originalFetch(new Request(rewritten, input as Request), init);
      }
    }
    return originalFetch(input as RequestInfo, init);
  }) as typeof window.fetch;
}

// Recover from the iOS "blank screen after resume" problem on BOTH the native
// app and the installed (home-screen) PWA. iOS suspends a backgrounded app and
// can purge the WebView's render layer while the JS context stays alive; on
// reopen the user sees a blank screen — white in light mode, BLACK in dark mode
// — until they hard-close. Capacitor reloads on a full content-process
// TERMINATION, but the suspend/purge case slips through, and the PWA isn't
// covered by Capacitor at all.
//
// Strategy: remember when we were last hidden; when we become visible again,
// reload if (a) the React root is empty, or (b) we were away long enough that
// iOS likely purged the render. The time-based reload is limited to
// purge-prone contexts (native app + standalone PWA) so ordinary desktop
// tab-switches never reload. Listeners cover every path: visibilitychange /
// pageshow (web + PWA) and Capacitor appStateChange / resume (native).
{
  const BACKGROUND_RELOAD_MS = 30_000;
  let backgroundedAt = 0;

  const standalonePWA =
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches) ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  const purgeProne = Capacitor.isNativePlatform() || standalonePWA;

  const markHidden = () => {
    backgroundedAt = Date.now();
  };
  const recoverIfBlank = () => {
    const root = document.getElementById("root");
    const rootEmpty = !root || root.childElementCount === 0;
    const awayTooLong =
      purgeProne &&
      backgroundedAt > 0 &&
      Date.now() - backgroundedAt > BACKGROUND_RELOAD_MS;
    if (rootEmpty || awayTooLong) {
      window.location.reload();
    }
  };

  // Web + PWA (Safari): fires whenever the tab/app is hidden or shown again.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") markHidden();
    else recoverIfBlank();
  });
  // Safari bfcache restore (PWA back/forward or resume).
  window.addEventListener("pageshow", (e) => {
    if ((e as PageTransitionEvent).persisted) recoverIfBlank();
  });

  // Native (Capacitor): appStateChange / resume fire where visibilitychange may not.
  if (Capacitor.isNativePlatform()) {
    void CapApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) recoverIfBlank();
      else markHidden();
    });
    void CapApp.addListener("resume", recoverIfBlank);
  }
}

// Keep the most recent Supabase session in memory so the token getter can
// serve it instantly without an async getSession() round-trip on every request.
// onAuthStateChange fires for INITIAL_SESSION, SIGNED_IN, TOKEN_REFRESHED,
// and SIGNED_OUT, so this variable is always up to date.
let _cachedSession: Session | null = null;

supabase.auth.onAuthStateChange((_event, session) => {
  _cachedSession = session;
});

// Seed the cache immediately from the persisted session so the very first
// API call (before the listener fires) already has a token.
supabase.auth.getSession().then(({ data }) => {
  if (_cachedSession === null) {
    _cachedSession = data.session;
  }
});

// Inject the Supabase JWT access token into every API request.
// The API server validates this Bearer token via supabaseAdmin.auth.getUser().
// We rely on Supabase's built-in auto-refresh (triggered by onAuthStateChange)
// rather than doing our own expiry check here.
// If _cachedSession is not yet populated (e.g. an API call fires before the
// onAuthStateChange INITIAL_SESSION event), fall back to getSession() once so
// the very first request is never sent without a token.
setAuthTokenGetter(async () => {
  if (_cachedSession !== null) {
    return _cachedSession.access_token;
  }
  const { data } = await supabase.auth.getSession();
  _cachedSession = data.session;
  return _cachedSession?.access_token ?? null;
});

const isNativeApp =
  typeof window !== "undefined" &&
  (((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
    .Capacitor?.isNativePlatform?.() ??
    false) ||
    /(android|iphone|ipad|ipod).*capacitor/i.test(navigator.userAgent));

if ("serviceWorker" in navigator && import.meta.env.PROD && !isNativeApp) {
  // Reload once when a new service worker takes control, so a fresh deploy is
  // applied immediately instead of the user being stuck on a stale cached
  // version (the cause of old/broken-looking layouts on the PWA).
  let swReloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (swReloaded) return;
    swReloaded = true;
    window.location.reload();
  });
  window.addEventListener("load", () => {
    // ABSOLUTE path: a relative "./sw.js" resolves wrong on deep routes
    // (e.g. /app/home -> /app/sw.js -> 404), so the SW never updates there.
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        // Pull the latest SW on every load so deploys propagate quickly.
        void reg.update();
      })
      .catch((err) => {
        console.log("SW registration failed: ", err);
      });
  });
} else if ("serviceWorker" in navigator) {
  // Native app OR dev mode: unregister any leftover SW and clear caches so a
  // stale production SW can't hijack requests inside the Capacitor WebView
  // or block Vite HMR during development.
  void navigator.serviceWorker.getRegistrations().then((regs) => {
    for (const r of regs) void r.unregister();
  });
  if ("caches" in window) {
    void caches.keys().then((names) => {
      for (const n of names) void caches.delete(n);
    });
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </StrictMode>
);
