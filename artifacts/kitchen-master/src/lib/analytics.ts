// Lightweight, privacy-respecting product analytics so we can actually measure
// what drives continued use (activation steps, feature taps, screen views)
// instead of guessing. Fire-and-forget: track() NEVER throws and NEVER blocks
// the UI. Events are batched and flushed to /api/events; if the events table
// isn't created yet the server no-ops, so this is safe to ship immediately.
import { API_PREFIX } from '@/lib/apiBase';
import { supabase } from '@/lib/supabase';

type Props = Record<string, string | number | boolean | null | undefined>;
interface Event { event: string; props?: Props; ts: number }

const queue: Event[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let sessionId = '';
try {
  sessionId = localStorage.getItem('nn-sid') || '';
  if (!sessionId) {
    sessionId = `${Date.now().toString(36)}-${Math.floor(performance.now())}`;
    localStorage.setItem('nn-sid', sessionId);
  }
} catch { /* storage unavailable */ }

async function flush(): Promise<void> {
  flushTimer = undefined;
  if (queue.length === 0) return;
  const batch = queue.splice(0, queue.length);
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return; // only track signed-in usage
    await fetch(`${API_PREFIX}/api/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId, events: batch }),
      keepalive: true,
    });
  } catch {
    // Never resurface — analytics must not affect the app. Drop the batch.
  }
}

/** Record a product event. Safe to call anywhere; never throws or blocks. */
export function track(event: string, props?: Props): void {
  try {
    queue.push({ event, props, ts: Date.now() });
    if (!flushTimer) flushTimer = setTimeout(() => void flush(), 4000);
    if (queue.length >= 20) void flush();
  } catch { /* ignore */ }
}

/** Convenience for screen views. */
export function trackScreen(name: string): void {
  track('screen_view', { screen: name });
}

// Best-effort flush when the tab/app is backgrounded so we don't lose the tail.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
  });
}
