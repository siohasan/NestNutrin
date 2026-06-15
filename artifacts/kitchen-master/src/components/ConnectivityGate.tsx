import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, WifiOff, RefreshCw } from "lucide-react";
import { API_PREFIX } from "@/lib/apiBase";

type Status = "checking" | "online" | "offline";

/**
 * Gates the whole app behind a backend reachability check.
 *
 * Why this exists: the native app is a WebView shell with no bundled backend —
 * login goes straight to Supabase (always up), but every screen's data comes
 * from our API server. If that server is unreachable (cold autoscale start, a
 * deploy that's down, or a build shipped without VITE_API_BASE_URL) the user
 * could sign in and then stare at empty/erroring screens — which reads as a
 * broken app (and is exactly what fails app-store review).
 *
 * Instead we probe /api/healthz on launch. Because an autoscale backend can
 * cold-start slowly, we retry a few times (each fetch also helps wake it) and
 * only show the manual "try again" screen once it's genuinely unreachable.
 */
const PROBE_TIMEOUT_MS = 10_000;
const AUTO_ATTEMPTS = 3;
const RETRY_DELAY_MS = 2_000;

async function probeOnce(signal: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch(`${API_PREFIX}/api/healthz`, {
      signal,
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function ConnectivityGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>("checking");
  const [attempt, setAttempt] = useState(0);
  const cancelled = useRef(false);

  const run = useCallback(async () => {
    setStatus("checking");
    for (let i = 1; i <= AUTO_ATTEMPTS; i++) {
      if (cancelled.current) return;
      setAttempt(i);

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
      const ok = await probeOnce(ctrl.signal);
      clearTimeout(timer);

      if (cancelled.current) return;
      if (ok) {
        setStatus("online");
        return;
      }
      if (i < AUTO_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
      }
    }
    if (!cancelled.current) setStatus("offline");
  }, []);

  useEffect(() => {
    cancelled.current = false;
    void run();
    return () => {
      cancelled.current = true;
    };
  }, [run]);

  if (status === "online") return <>{children}</>;

  return (
    <div className="flex-1 min-h-0 w-full bg-background flex flex-col items-center justify-center p-8 text-center">
      <div className="w-24 h-24 rounded-full overflow-hidden shadow-lg mb-6 bg-white">
        <img
          src="/logo.png"
          alt="NestNutrin"
          className="w-full h-full object-contain"
        />
      </div>

      {status === "checking" ? (
        <>
          <Loader2 className="w-8 h-8 text-primary animate-spin mb-4" />
          <p className="text-sm text-muted-foreground">
            Connecting to NestNutrin…
            {attempt > 1 ? ` (attempt ${attempt} of ${AUTO_ATTEMPTS})` : ""}
          </p>
        </>
      ) : (
        <>
          <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center mb-5">
            <WifiOff className="w-7 h-7 text-muted-foreground" />
          </div>
          <h1 className="text-xl font-bold text-foreground mb-2">
            Can&apos;t reach NestNutrin
          </h1>
          <p className="text-sm text-muted-foreground max-w-xs mb-6">
            We couldn&apos;t connect to our servers. Please check your internet
            connection and try again.
          </p>
          <button
            type="button"
            onClick={() => void run()}
            className="inline-flex items-center justify-center gap-2 h-12 px-8 rounded-[14px] bg-primary text-primary-foreground text-base font-semibold shadow-sm active:scale-[0.98] transition-transform"
          >
            <RefreshCw className="w-5 h-5" />
            Try again
          </button>
        </>
      )}
    </div>
  );
}

export default ConnectivityGate;
