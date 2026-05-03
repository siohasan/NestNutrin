import { useEffect } from 'react';
import { useLocation } from 'wouter';
import { supabase } from '@/lib/supabase';
import { ChefHat, Loader2 } from 'lucide-react';

const BASE_PATH = import.meta.env.BASE_URL ?? '/';
const API_PREFIX = BASE_PATH.endsWith('/') ? BASE_PATH.slice(0, -1) : BASE_PATH;

async function getPostLoginRoute(accessToken: string): Promise<string> {
  try {
    const res = await fetch(`${API_PREFIX}/api/household-members`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.ok) {
      const members = (await res.json()) as unknown[];
      if (!members || members.length === 0) return '/app/profile?setup=true';
    }
  } catch {
    // fallback to home if check fails
  }
  return '/app/home';
}

export default function Splash() {
  const [, setLocation] = useLocation();

  useEffect(() => {
    let resolved = false;

    const resolve = async (hasSession: boolean, accessToken?: string) => {
      if (resolved) return;
      resolved = true;
      const alreadyShown = sessionStorage.getItem('nn_welcome_shown') === '1';
      if (hasSession && accessToken) {
        const route = await getPostLoginRoute(accessToken);
        if (alreadyShown) {
          setLocation(route);
        } else {
          sessionStorage.setItem('nn_post_welcome', route);
          setLocation('/welcome');
        }
      } else {
        if (alreadyShown) {
          setLocation('/login');
        } else {
          sessionStorage.setItem('nn_post_welcome', '/login');
          setLocation('/welcome');
        }
      }
    };

    // Supabase automatically processes OAuth hash/code tokens from the URL on load.
    // getSession() resolves once that processing is complete.
    supabase.auth.getSession().then(({ data }) => {
      void resolve(!!data.session, data.session?.access_token);
    });

    // Also listen for the SIGNED_IN event fired when Supabase finishes
    // exchanging OAuth tokens from the URL (Google OAuth callback).
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session) {
        void resolve(true, session.access_token);
      } else if (event === 'SIGNED_OUT') {
        void resolve(false);
      }
    });

    // Fallback: if neither fires within 3 seconds, go to login
    const fallback = setTimeout(() => void resolve(false), 3000);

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
        <div className="w-28 h-28 rounded-full overflow-hidden shadow-xl mb-6 bg-white">
          <img src="/logo.png" alt="NestNutrin" className="w-full h-full object-contain" />
        </div>

        <h1 className="text-4xl font-bold text-foreground tracking-tight mb-2">
          NestNutrin
        </h1>

        <p className="text-foreground/80 font-medium text-center max-w-xs mb-12">
          Your Smart Grocery &amp; Meal Planner
        </p>

        <Loader2 className="w-8 h-8 text-secondary animate-spin" />
      </div>
    </div>
  );
}
