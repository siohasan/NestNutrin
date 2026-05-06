import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setBaseUrl, setAuthTokenGetter } from "@workspace/api-client-react";
import { supabase } from "@/lib/supabase";
import type { Session } from "@supabase/supabase-js";
import App from "./App";
import "./index.css";

// Configure API base URL.
// VITE_API_BASE_URL can be set to an absolute URL (e.g. for a deployed backend).
// Leaving it empty uses relative paths (/api/...) so the Vite dev proxy
// and the Replit path-based router both forward requests to the API server.
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "";
setBaseUrl(apiBaseUrl);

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

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((err) => {
      console.log("SW registration failed: ", err);
    });
  });
} else if ("serviceWorker" in navigator) {
  // Dev mode: unregister any service worker left over from a previous
  // production visit and clear its caches. Without this, an old SW keeps
  // serving the cached app shell and Vite HMR appears to do nothing.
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
    <App />
  </StrictMode>
);
