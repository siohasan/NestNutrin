import React, { useState, useEffect } from 'react';
import { useGetHomeStats, useGetProfile, useGetMealPlans } from '@workspace/api-client-react';
import type { MealPlan } from '@workspace/api-client-react';
import { format } from 'date-fns';
import { Search, ChefHat, Calendar, Flame, UtensilsCrossed, ShieldCheck, Camera, BadgeCheck, ShoppingBag, Wallet, ScanLine } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Link } from 'wouter';
import { Skeleton } from '@/components/ui/skeleton';
import { MEAL_DB, SNACK_DB } from '@/lib/mealDB';
import { supabase } from '@/lib/supabase';
import { availableStores } from '@/lib/region';
import { STORE_LABEL } from '@/pages/shopping';
import MealAnalyzerSheet from '@/components/MealAnalyzerSheet';

const MEAL_EMOJIS: Record<string, string> = {
  Breakfast: '🌅',
  Lunch: '🍱',
  Snack: '🫙',
  Dinner: '🌙',
};

function getMealKcal(name: string): number {
  const db = MEAL_DB.find(m => m.name === name);
  if (db) return db.kcal;
  const snack = Object.values(SNACK_DB).flat().find(s => s.name === name);
  return snack?.kcal ?? 0;
}

function TodayMealCard({ plan }: { plan: MealPlan | undefined }) {
  const meals = [
    { type: 'Breakfast', value: plan?.breakfast },
    { type: 'Lunch', value: plan?.lunch },
    { type: 'Snack', value: plan?.snack },
    { type: 'Dinner', value: plan?.dinner },
  ].filter(m => m.value);

  const totalKcal = meals.reduce((s, m) => s + getMealKcal(m.value!), 0);
  const filledCount = meals.length;

  if (filledCount === 0) {
    return (
      <Card className="bg-gradient-to-br from-emerald-600 to-green-700 text-white border-none shadow-card overflow-hidden">
        <CardContent className="p-5 relative">
          <ChefHat className="absolute right-[-20px] bottom-[-20px] h-32 w-32 text-white/10 rotate-12" />
          <div className="relative z-10">
            <p className="text-sm font-medium text-white/90 mb-1">Today's Plan</p>
            <h3 className="text-xl font-bold mb-4">No meals planned yet!</h3>
            <Link href="/app/planner" className="inline-flex items-center justify-center h-10 px-4 py-2 bg-white text-emerald-700 font-semibold rounded-full text-sm hover:bg-white/90 transition-colors shadow-sm">
              Plan your meals
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="bg-gradient-to-br from-emerald-600 to-green-700 text-white border-none shadow-card overflow-hidden">
      <CardContent className="p-5 relative">
        <div className="relative z-10">
          <div className="flex justify-between items-start mb-4">
            <div>
              <p className="text-sm font-medium text-white/80 mb-0.5">Today's Meals</p>
              <p className="text-xs text-white/60">{format(new Date(), 'EEEE, d MMM')}</p>
            </div>
            <div className="flex items-center gap-1 bg-white/20 rounded-full px-2 py-1">
              <Flame size={12} className="text-orange-200" />
              <span className="text-xs font-bold">{totalKcal} kcal</span>
            </div>
          </div>

          <div className="space-y-2.5">
            {meals.map(m => (
              <div key={m.type} className="flex items-center gap-2">
                <span className="text-base">{MEAL_EMOJIS[m.type]}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-semibold text-white/60 uppercase tracking-wide">{m.type}</p>
                  <p className="text-sm font-bold truncate">{m.value}</p>
                </div>
                <span className="text-[10px] text-white/60 font-medium flex-shrink-0">{getMealKcal(m.value!)} kcal</span>
              </div>
            ))}
          </div>

          {filledCount < 4 && (
            <Link href="/app/planner" className="mt-4 inline-flex items-center justify-center h-9 px-4 py-2 bg-white/20 text-white font-semibold rounded-full text-xs hover:bg-white/30 transition-colors gap-1.5">
              <Calendar size={12} /> Add remaining meals
            </Link>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default function Home() {
  const { data: profile, isLoading: profileLoading } = useGetProfile();
  const { data: stats, isLoading: statsLoading } = useGetHomeStats();
  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const { data: todayPlans, isLoading: plansLoading } = useGetMealPlans({ from: todayStr, to: todayStr });
  const todayPlan = todayPlans?.[0];

  const [search, setSearch] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [analyzerOpen, setAnalyzerOpen] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsAdmin(session?.user?.app_metadata?.['role'] === 'admin');
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      setIsAdmin(session?.user?.app_metadata?.['role'] === 'admin');
    });
    return () => subscription.unsubscribe();
  }, []);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good Morning' : hour < 18 ? 'Good Afternoon' : 'Good Evening';

  return (
    <div className="flex flex-col min-h-full pb-24 bg-background">
      <div className="bg-primary/30 px-6 pt-12 pb-6 rounded-b-[32px] shadow-sm">
        <div className="flex justify-between items-start mb-6">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{format(new Date(), 'EEEE, d MMM')}</p>
            <h1 className="text-2xl font-bold text-foreground mt-1">
              {greeting},{' '}
              {profileLoading ? (
                <Skeleton className="h-8 w-24 inline-block align-middle" />
              ) : (
                profile?.name?.split(' ')[0] || 'Chef'
              )}!
            </h1>
            {/* Member ID badge */}
            {(profile as unknown as { member_id?: string })?.member_id ? (
              <div className="mt-1.5 inline-flex items-center gap-1.5 bg-white/70 backdrop-blur-sm border border-secondary/20 rounded-full px-2.5 py-0.5 shadow-sm">
                <BadgeCheck size={11} className="text-secondary flex-shrink-0" />
                <span className="text-[10px] font-bold text-secondary tracking-widest font-mono">
                  {(profile as unknown as { member_id: string }).member_id}
                </span>
              </div>
            ) : profileLoading ? (
              <Skeleton className="h-5 w-32 mt-1.5 rounded-full" />
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <Link href="/app/admin">
                <div className="h-10 w-10 rounded-full bg-amber-500 shadow-md flex items-center justify-center cursor-pointer hover:bg-amber-600 transition-colors">
                  <ShieldCheck size={18} className="text-white" />
                </div>
              </Link>
            )}
            <Link href="/app/profile">
              <Avatar className="h-12 w-12 border-2 border-white shadow-md cursor-pointer hover:opacity-80 transition-opacity">
                <AvatarFallback className="bg-secondary text-white font-bold text-lg">
                  {profile?.name?.charAt(0) || 'K'}
                </AvatarFallback>
              </Avatar>
            </Link>
          </div>
        </div>

        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground h-5 w-5" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search recipes, ingredients..."
            className="w-full pl-12 h-12 rounded-full border-none shadow-sm bg-white/90 backdrop-blur-sm focus-visible:ring-secondary"
          />
        </div>
      </div>

      {/* ── Snap & Analyze banner ── */}
      <div className="px-6 mt-5">
        <button
          onClick={() => setAnalyzerOpen(true)}
          className="w-full rounded-2xl overflow-hidden bg-gradient-to-r from-emerald-600 to-green-700 shadow-md active:scale-[0.98] transition-transform"
        >
          <div className="flex items-center gap-4 px-5 py-4">
            <div className="bg-white/20 rounded-xl w-12 h-12 flex items-center justify-center flex-shrink-0">
              <Camera size={24} className="text-white" />
            </div>
            <div className="text-left flex-1">
              <p className="font-bold text-white text-base leading-tight">Snap &amp; Analyze</p>
              <p className="text-white/75 text-xs mt-0.5">Photo se calories &amp; nutrition jaano instantly</p>
            </div>
            <div className="text-3xl flex-shrink-0">📸</div>
          </div>
        </button>
        <Link href="/app/receipts">
          <button className="mt-2 w-full rounded-xl bg-secondary/10 border border-secondary/30 px-4 py-2 flex items-center gap-2 active:scale-[0.98] transition-transform">
            <ScanLine size={14} className="text-secondary flex-shrink-0" />
            <div className="text-left flex-1 min-w-0">
              <p className="text-xs font-bold text-secondary leading-tight">SpendLens</p>
              <p className="text-[10px] text-muted-foreground leading-tight">
                Snap. Predict. Your perfect household provision intelligence.
              </p>
            </div>
          </button>
        </Link>
      </div>

      <div className="px-6 mt-6 space-y-8">
        <section>
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Calendar className="text-secondary h-5 w-5" /> Today's Summary
            </h2>
            <Link href="/app/planner">
              <Badge variant="outline" className="text-xs font-semibold text-secondary border-secondary/30 cursor-pointer hover:bg-secondary/10">
                Full Week
              </Badge>
            </Link>
          </div>
          {plansLoading ? (
            <Skeleton className="h-40 w-full rounded-2xl" />
          ) : (
            <TodayMealCard plan={todayPlan} />
          )}
        </section>

        <section className="space-y-3">
          <Link href="/app/shop">
            <Card className="border-none shadow-card overflow-hidden cursor-pointer hover:shadow-md transition-shadow bg-gradient-to-br from-orange-50 to-yellow-50">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-orange-500 flex items-center justify-center flex-shrink-0">
                  <ShoppingBag size={20} className="text-white" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-sm text-foreground">Smart Shopping</p>
                  <p className="text-[11px] text-muted-foreground">
                    {(() => {
                      const stores = availableStores((profile as { country?: string } | undefined)?.country);
                      const names = stores.map(s => STORE_LABEL[s]);
                      const list =
                        names.length === 0
                          ? 'partner stores'
                          : names.length === 1
                          ? names[0]
                          : names.length === 2
                          ? `${names[0]} & ${names[1]}`
                          : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
                      return `Restock from ${list} in 2 taps`;
                    })()}
                  </p>
                </div>
                <Badge className="bg-orange-500 text-white border-0 text-[9px]">NEW</Badge>
              </CardContent>
            </Card>
          </Link>

          <Link href="/app/expenses">
            <Card className="border-none shadow-card overflow-hidden cursor-pointer hover:shadow-md transition-shadow bg-gradient-to-br from-fuchsia-50 to-purple-50">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-fuchsia-600 flex items-center justify-center flex-shrink-0">
                  <Wallet size={20} className="text-white" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-sm text-foreground">Household Expenses</p>
                  <p className="text-[11px] text-muted-foreground">
                    Rent, internet, maid · scan handwritten notes
                  </p>
                </div>
                <Badge className="bg-fuchsia-600 text-white border-0 text-[9px]">NEW</Badge>
              </CardContent>
            </Card>
          </Link>
        </section>

        <section>
          <h2 className="text-lg font-bold mb-3">Quick Overview</h2>
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-white p-4 rounded-[16px] shadow-card flex flex-col items-center justify-center text-center">
              <div className="text-2xl font-bold text-secondary mb-1">
                {statsLoading ? <Skeleton className="h-8 w-8" /> : stats?.kitchen_items_count || 0}
              </div>
              <div className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Kitchen Items</div>
            </div>
            <div className="bg-white p-4 rounded-[16px] shadow-card flex flex-col items-center justify-center text-center">
              <div className="text-2xl font-bold text-secondary mb-1">
                {statsLoading ? <Skeleton className="h-8 w-8" /> : stats?.meals_planned_this_week || 0}
              </div>
              <div className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Meals Planned</div>
            </div>
            <div className="bg-white p-4 rounded-[16px] shadow-card flex flex-col items-center justify-center text-center">
              <div className="text-2xl font-bold text-secondary mb-1">
                {statsLoading ? <Skeleton className="h-8 w-8" /> : stats?.saved_recipes_count || 0}
              </div>
              <div className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Saved Recipes</div>
            </div>
          </div>
        </section>

        <section>
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <UtensilsCrossed className="text-secondary h-5 w-5" /> Discover Recipes
            </h2>
            <Link href="/app/recipes">
              <Badge variant="outline" className="text-xs font-semibold text-secondary border-secondary/30 cursor-pointer hover:bg-secondary/10">
                See All
              </Badge>
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {['Breakfast', 'Lunch', 'Dinner', 'Snack'].map(course => (
              <Link key={course} href={`/app/recipes`}>
                <div className="bg-white rounded-2xl p-4 shadow-card flex flex-col gap-2 cursor-pointer hover:bg-primary/5 transition-colors">
                  <span className="text-2xl">{MEAL_EMOJIS[course]}</span>
                  <p className="font-semibold text-sm">{course}</p>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Browse Recipes</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <MealAnalyzerSheet open={analyzerOpen} onClose={() => setAnalyzerOpen(false)} />
    </div>
  );
}
