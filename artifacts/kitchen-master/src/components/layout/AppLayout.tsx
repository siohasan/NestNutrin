import React from 'react';
import { Link, useLocation } from 'wouter';
import { Home, BookOpen, Calendar, Refrigerator } from 'lucide-react';

interface AppLayoutProps {
  children: React.ReactNode;
}

export default function AppLayout({ children }: AppLayoutProps) {
  const [location] = useLocation();

  const navItems = [
    { path: '/app/home', label: 'Home', icon: Home },
    { path: '/app/recipes', label: 'Recipes', icon: BookOpen },
    { path: '/app/planner', label: 'Planner', icon: Calendar },
    { path: '/app/kitchen', label: 'Kitchen', icon: Refrigerator },
  ];

  return (
    <div className="flex-1 flex flex-col overflow-hidden relative">
      <div className="flex-1 overflow-y-auto pb-20">
        {children}
      </div>

      <div className="absolute bottom-0 w-full bg-white border-t border-border px-6 py-2 pb-safe flex justify-between items-center shadow-[0_-4px_20px_rgba(0,0,0,0.05)] z-50">
        {navItems.map((item) => {
          const isActive = location.startsWith(item.path);
          const Icon = item.icon;

          return (
            <Link
              key={item.path}
              href={item.path}
              className={`flex flex-col items-center justify-center space-y-1 w-16 h-12 transition-colors ${isActive ? 'text-[#E65100]' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <Icon size={24} strokeWidth={isActive ? 2.5 : 2} />
              <span className="text-[10px] font-medium">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
