import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { Home, BookOpen, Calendar, Refrigerator, Users, ShoppingCart } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { isNative } from '@/lib/apiBase';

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

  // Each tab gets its own brand colour. Active state shows a soft pill of
  // the same hue behind the icon for a more colourful, playful nav bar.
  const navItems = [
    { path: '/app/home',      label: 'Home',      icon: Home,         color: 'text-orange-600',  pill: 'bg-orange-100'  },
    { path: '/app/recipes',   label: 'Recipes',   icon: BookOpen,     color: 'text-rose-600',    pill: 'bg-rose-100'    },
    // Community (public user recipes) is hidden in the native apps until
    // report/block moderation ships (Apple Guideline 1.2). Still available on
    // web/PWA. The server also returns only own recipes while paused.
    ...(isNative ? [] : [
    { path: '/app/community', label: 'Community', icon: Users,        color: 'text-sky-600',     pill: 'bg-sky-100'     }]),
    { path: '/app/kitchen',   label: 'Kitchen',   icon: Refrigerator, color: 'text-emerald-600', pill: 'bg-emerald-100' },
    { path: '/app/planner',   label: 'Planner',   icon: Calendar,     color: 'text-indigo-600',  pill: 'bg-indigo-100'  },
    { path: '/app/shop',      label: 'My Cart',   icon: ShoppingCart, color: 'text-amber-600',   pill: 'bg-amber-100'   },
  ];
  void isAdmin;

  return (
    <div className="flex-1 flex flex-col overflow-hidden relative">
      <div className="flex-1 overflow-y-auto pb-20">
        {children}
      </div>

      <div className="absolute bottom-0 w-full bg-white border-t border-border px-1.5 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] flex justify-between items-center shadow-[0_-4px_20px_rgba(0,0,0,0.05)] z-50">
        {navItems.map((item) => {
          const isActive = location.startsWith(item.path);
          const Icon = item.icon;
          return (
            <Link
              key={item.path}
              href={item.path}
              data-testid={`nav-${item.label.toLowerCase()}`}
              className="flex flex-col items-center justify-center gap-0.5 flex-1 min-w-0 h-12 transition-colors"
            >
              <span
                className={`flex items-center justify-center w-9 h-7 rounded-full transition-all ${
                  isActive ? item.pill : 'bg-transparent'
                }`}
              >
                <Icon
                  size={18}
                  strokeWidth={isActive ? 2.5 : 2}
                  className={isActive ? item.color : 'text-muted-foreground'}
                />
              </span>
              <span
                className={`text-[8px] font-bold ${
                  isActive ? item.color : 'text-muted-foreground'
                }`}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
