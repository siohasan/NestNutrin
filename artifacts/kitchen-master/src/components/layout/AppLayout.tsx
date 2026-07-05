import React, { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { Home, BookOpen, Calendar, Refrigerator, Users, ShoppingCart, User as UserIcon } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { isIOS, isNative } from '@/lib/apiBase';
import { trackScreen } from '@/lib/analytics';
import { ensureDailyRemindersScheduled } from '@/lib/native';

interface AppLayoutProps {
  children: React.ReactNode;
}

export default function AppLayout({ children }: AppLayoutProps) {
  const [location] = useLocation();
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsAdmin(session?.user?.app_metadata?.['role'] === 'admin');
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      setIsAdmin(session?.user?.app_metadata?.['role'] === 'admin');
    });
    return () => subscription.unsubscribe();
  }, []);

  // Central screen-view analytics: every /app route change is one event, so we
  // can measure DAU + which features people actually return to.
  useEffect(() => {
    const screen = location.replace(/^\/app\//, '').split('/')[0] || 'home';
    trackScreen(screen);
  }, [location]);

  // Auto-schedule the daily meal/dinner reminders once the user is in the app
  // (native only; respects opt-out; prompts for permission at most once). This
  // is the core come-back-tomorrow hook.
  useEffect(() => { void ensureDailyRemindersScheduled(); }, []);

  // Each tab gets its own brand colour. Active state shows a soft pill of
  // the same hue behind the icon for a more colourful, playful nav.
  const navItems = [
    { path: '/app/home',      label: 'Home',      icon: Home,         color: 'text-orange-600',  pill: 'bg-orange-100'  },
    { path: '/app/recipes',   label: 'Recipes',   icon: BookOpen,     color: 'text-rose-600',    pill: 'bg-rose-100'    },
    // Community (public user recipes) is hidden on iOS only, pending report/block
    // moderation (Apple Guideline 1.2). Kept on Android and web/PWA.
    ...(isIOS ? [] : [
    { path: '/app/community', label: 'Community', icon: Users,        color: 'text-sky-600',     pill: 'bg-sky-100'     }]),
    { path: '/app/kitchen',   label: 'Kitchen',   icon: Refrigerator, color: 'text-emerald-600', pill: 'bg-emerald-100' },
    { path: '/app/planner',   label: 'Planner',   icon: Calendar,     color: 'text-indigo-600',  pill: 'bg-indigo-100'  },
    { path: '/app/shop',      label: 'My Cart',   icon: ShoppingCart, color: 'text-amber-600',   pill: 'bg-amber-100'   },
  ];
  void isAdmin;

  // Sliding "lens" highlight (iOS 26 Liquid Glass): measure the active tab and
  // glide the lens under it. Re-measures on tab change and resize.
  const barRef = useRef<HTMLDivElement | null>(null);
  const [lens, setLens] = useState<{ x: number; w: number } | null>(null);
  const activeIndex = navItems.findIndex((i) => location.startsWith(i.path));
  useLayoutEffect(() => {
    const measure = () => {
      const bar = barRef.current;
      if (!bar || activeIndex < 0) { setLens(null); return; }
      const el = bar.querySelectorAll<HTMLElement>('[data-tab]')[activeIndex];
      if (!el) { setLens(null); return; }
      setLens({ x: el.offsetLeft + 6, w: el.offsetWidth - 12 });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [activeIndex, navItems.length]);

  return (
    <div className="flex-1 flex overflow-hidden relative">
      {/* ── Desktop sidebar (lg+, WEB ONLY) ─────────────────────────────────
          Never rendered in the installed apps: a native app must always use
          the mobile bottom-tab shell, even on wide screens (tablets,
          Chromebooks, PC emulators) where the lg: breakpoint would match and
          make the app read as a website. */}
      {!isNative && (
      <aside className="hidden lg:flex lg:flex-col w-60 shrink-0 border-r border-border bg-card">
        <Link href="/app/home" className="flex items-center gap-3 px-5 h-16 border-b border-border shrink-0">
          <span className="w-9 h-9 rounded-xl overflow-hidden bg-white shadow-sm shrink-0">
            <img src="/logo.png" alt="" className="w-full h-full object-contain" />
          </span>
          <span className="font-bold text-lg tracking-tight text-foreground">NestNutrin</span>
        </Link>
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const isActive = location.startsWith(item.path);
            const Icon = item.icon;
            return (
              <Link
                key={item.path}
                href={item.path}
                data-testid={`nav-desktop-${item.label.toLowerCase()}`}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-[15px] font-semibold transition-colors ${
                  isActive ? `${item.pill} ${item.color}` : 'text-muted-foreground hover:bg-muted'
                }`}
              >
                <Icon size={20} strokeWidth={isActive ? 2.5 : 2} className={isActive ? item.color : ''} />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <Link
          href="/app/profile"
          className={`flex items-center gap-3 m-3 px-3 py-2.5 rounded-xl text-[15px] font-semibold transition-colors ${
            location.startsWith('/app/profile') ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted'
          }`}
        >
          <UserIcon size={20} /> Profile
        </Link>
      </aside>
      )}

      {/* ── Main content ────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col overflow-hidden relative">
        <div
          className={`flex-1 overflow-y-auto ${isNative ? '' : 'lg:pb-8'}`}
          style={{ paddingBottom: 'calc(var(--sab, env(safe-area-inset-bottom)) + 96px)' }}
        >
          {/* Centered content on desktop web (wide enough for grids); always
              full width inside the installed apps. */}
          <div className={`w-full ${isNative ? '' : 'lg:max-w-5xl lg:mx-auto'}`}>
            {children}
          </div>
        </div>

        {/* ── Floating glass pill tab bar (iOS 26 Liquid Glass).
            Content scrolls BEHIND it; hides while the keyboard is open. ──── */}
        <div
          ref={barRef}
          className={`${isNative ? '' : 'lg:hidden '}tab-bar glass glass-bar fixed left-4 right-4 z-50 rounded-[32px] h-16 flex items-center px-1.5`}
          style={{ bottom: 'calc(var(--sab, env(safe-area-inset-bottom)) + 10px)' }}
        >
          {lens && (
            <div
              className="tab-lens"
              style={{ width: lens.w, transform: `translateX(${lens.x}px)` }}
            />
          )}
          {navItems.map((item) => {
            const isActive = location.startsWith(item.path);
            const Icon = item.icon;
            return (
              <Link
                key={item.path}
                href={item.path}
                data-tab
                data-testid={`nav-${item.label.toLowerCase()}`}
                className="relative z-10 flex flex-col items-center justify-center gap-0.5 flex-1 min-w-0 h-full transition-transform duration-150 active:scale-90"
              >
                <Icon
                  size={19}
                  strokeWidth={isActive ? 2.5 : 2}
                  className={isActive ? 'text-[#E65100]' : 'text-muted-foreground'}
                />
                <span className={`text-[9px] font-bold ${isActive ? 'text-[#E65100]' : 'text-muted-foreground'}`}>
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
