import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setBaseUrl, setAuthTokenGetter } from "@workspace/api-client-react";
import { supabase } from "@/lib/supabase";
import App from "./App";
import "./index.css";

// Configure API base URL.
// VITE_API_BASE_URL can be set to an absolute URL (e.g. for a deployed backend).
// Leaving it empty uses relative paths (/api/...) so the Vite dev proxy
// and the Replit path-based router both forward requests to the API server.
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "";
setBaseUrl(apiBaseUrl);

// Inject the Supabase JWT access token into every API request.
// The API server validates this Bearer token via supabaseAdmin.auth.getUser().
// If the token is close to expiry, force a refresh so it never arrives stale.
setAuthTokenGetter(async () => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;

  const expiresAt = session.expires_at ?? 0;
  const nowSeconds = Date.now() / 1000;
  const secsUntilExpiry = expiresAt - nowSeconds;

  if (secsUntilExpiry < 60) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    return refreshed.session?.access_token ?? null;
  }

  return session.access_token;
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((err) => {
      console.log("SW registration failed: ", err);
    });
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
