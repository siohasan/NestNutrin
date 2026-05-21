import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { Home, BookOpen, Calendar, Refrigerator, Users, Sparkles, Tag } from 'lucide-react';
import { supabase } from '@/lib/supabase';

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

  const navItems = [
    { path: '/app/home', label: 'Home', icon: Home },
    { path: '/app/recipes', label: 'Recipes', icon: BookOpen },
    { path: '/app/import', label: 'Import', icon: Sparkles },
    { path: '/app/community', label: 'Community', icon: Users },
    { path: '/app/kitchen', label: 'Kitchen', icon: Refrigerator },
    { path: '/app/planner', label: 'Planner', icon: Calendar },
    { path: '/app/pricebook', label: 'Prices', icon: Tag },
  ];
  void isAdmin;

  return (
    <div className="flex-1 flex flex-col overflow-hidden relative">
      <div className="flex-1 overflow-y-auto pb-20">
        {children}
      </div>

      <div className="absolute bottom-0 w-full bg-white border-t border-border px-1.5 py-2 pb-safe flex justify-between items-center shadow-[0_-4px_20px_rgba(0,0,0,0.05)] z-50">
        {navItems.map((item) => {
          const isActive = location.startsWith(item.path);
          const Icon = item.icon;
          return (
            <Link
              key={item.path}
              href={item.path}
              className={`flex flex-col items-center justify-center space-y-0.5 flex-1 min-w-0 h-12 transition-colors ${
                isActive
                  ? item.path === '/app/admin' ? 'text-amber-600' : 'text-[#E65100]'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon size={18} strokeWidth={isActive ? 2.5 : 2} />
              <span className="text-[8px] font-medium">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
