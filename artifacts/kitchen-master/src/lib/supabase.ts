import { createClient } from '@supabase/supabase-js';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    // Web OAuth (Google/Apple) redirects back with a `?code=` that must be
    // exchanged for a session on load — without this the user lands back on
    // /login. Native uses signInWithIdToken directly, so it stays off there.
    detectSessionInUrl: !Capacitor.isNativePlatform(),
    flowType: 'pkce',
  },
});

// On iOS the JS context can be frozen while backgrounded, which stalls the
// token auto-refresh timer and leaves a stale session on resume. Drive the
// refresh timer off the native app state: stop it when backgrounded, restart
// it and re-validate the session the moment we return to the foreground.
if (Capacitor.isNativePlatform()) {
  void CapApp.addListener('appStateChange', async ({ isActive }) => {
    if (isActive) {
      supabase.auth.startAutoRefresh();
      await supabase.auth.getSession();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}
