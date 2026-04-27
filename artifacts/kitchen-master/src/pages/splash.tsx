import { useEffect } from 'react';
import { useLocation } from 'wouter';
import { supabase } from '@/lib/supabase';
import { ChefHat, Loader2 } from 'lucide-react';

export default function Splash() {
  const [, setLocation] = useLocation();

  useEffect(() => {
    let resolved = false;

    const resolve = (hasSession: boolean) => {
      if (resolved) return;
      resolved = true;
      setLocation(hasSession ? '/app/home' : '/login');
    };

    // Supabase automatically processes OAuth hash tokens from the URL on load.
    // getSession() returns the session once processing is complete.
    supabase.auth.getSession().then(({ data }) => {
      resolve(!!data.session);
    });

    // Also listen for the SIGNED_IN event fired when Supabase finishes
    // exchanging the OAuth tokens from the URL hash (Google OAuth callback).
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session) {
        resolve(true);
      } else if (event === 'SIGNED_OUT') {
        resolve(false);
      }
    });

    // Fallback: if neither fires within 3 seconds, go to login
    const fallback = setTimeout(() => resolve(false), 3000);

    return () => {
      subscription.unsubscribe();
      clearTimeout(fallback);
    };
  }, [setLocation]);

  return (
    <div className="min-h-[100dvh] w-full bg-primary flex flex-col items-center justify-center p-6 relative overflow-hidden">
      <div className="absolute top-[-10%] left-[-10%] w-[300px] h-[300px] bg-white/10 rounded-full blur-3xl" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[300px] h-[300px] bg-secondary/10 rounded-full blur-3xl" />

      <div className="z-10 flex flex-col items-center animate-in slide-in-from-bottom-8 fade-in duration-700">
        <div className="w-24 h-24 bg-secondary rounded-full flex items-center justify-center shadow-xl mb-6">
          <ChefHat size={48} className="text-white" strokeWidth={2.5} />
        </div>

        <h1 className="text-4xl font-bold text-foreground tracking-tight mb-2">
          Kitchen Master
        </h1>

        <p className="text-foreground/80 font-medium text-center max-w-xs mb-12">
          Your Smart Grocery &amp; Meal Planner
        </p>

        <Loader2 className="w-8 h-8 text-secondary animate-spin" />
      </div>
    </div>
  );
}
