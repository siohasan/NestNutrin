import React, { useState } from 'react';
import { useGetHomeStats, useGetProfile } from '@workspace/api-client-react';
import { format } from 'date-fns';
import { Search, ChefHat, Heart, Calendar } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Card, CardContent } from '@/components/ui/card';
import { Link } from 'wouter';
import { Skeleton } from '@/components/ui/skeleton';

export default function Home() {
  const { data: profile, isLoading: profileLoading } = useGetProfile();
  const { data: stats, isLoading: statsLoading } = useGetHomeStats();
  
  const [search, setSearch] = useState('');

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good Morning' : hour < 18 ? 'Good Afternoon' : 'Good Evening';

  return (
    <div className="flex flex-col min-h-full pb-24 bg-background">
      {/* Header */}
      <div className="bg-primary/30 px-6 pt-12 pb-6 rounded-b-[32px] shadow-sm">
        <div className="flex justify-between items-start mb-6">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{format(new Date(), 'EEEE, d MMM')}</p>
            <h1 className="text-2xl font-bold text-foreground mt-1">
              {greeting}, {profileLoading ? <Skeleton className="h-8 w-24 inline-block align-middle" /> : profile?.name?.split(' ')[0] || 'Chef'}!
            </h1>
          </div>
          <Link href="/app/profile">
            <Avatar className="h-12 w-12 border-2 border-white shadow-md cursor-pointer hover:opacity-80 transition-opacity">
              <AvatarFallback className="bg-secondary text-white font-bold text-lg">
                {profile?.name?.charAt(0) || 'K'}
              </AvatarFallback>
            </Avatar>
          </Link>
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

      <div className="px-6 mt-6 space-y-8">
        {/* Featured Meal Plan Card */}
        <section>
          <h2 className="text-lg font-bold mb-3 flex items-center gap-2">
            <Calendar className="text-secondary h-5 w-5" /> Your Meal Plan
          </h2>
          <Card className="bg-gradient-to-br from-secondary to-accent text-white border-none shadow-card overflow-hidden">
            <CardContent className="p-5 relative">
              <ChefHat className="absolute right-[-20px] bottom-[-20px] h-32 w-32 text-white/10 rotate-12" />
              <div className="relative z-10">
                <p className="text-sm font-medium text-white/90 mb-1">Today's Highlight</p>
                <h3 className="text-xl font-bold mb-4">Set up your meal plan for the week!</h3>
                <Link href="/app/planner" className="inline-flex items-center justify-center h-10 px-4 py-2 bg-white text-secondary font-semibold rounded-full text-sm hover:bg-white/90 transition-colors shadow-sm">
                  Go to Planner
                </Link>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Quick Stats */}
        <section>
          <h2 className="text-lg font-bold mb-3">Quick Overview</h2>
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-white p-4 rounded-[16px] shadow-card flex flex-col items-center justify-center text-center">
              <p className="text-2xl font-bold text-secondary mb-1">
                {statsLoading ? <Skeleton className="h-8 w-8" /> : stats?.kitchen_items_count || 0}
              </p>
              <p className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Kitchen Items</p>
            </div>
            <div className="bg-white p-4 rounded-[16px] shadow-card flex flex-col items-center justify-center text-center">
              <p className="text-2xl font-bold text-secondary mb-1">
                {statsLoading ? <Skeleton className="h-8 w-8" /> : stats?.meals_planned_this_week || 0}
              </p>
              <p className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Meals Planned</p>
            </div>
            <div className="bg-white p-4 rounded-[16px] shadow-card flex flex-col items-center justify-center text-center">
              <p className="text-2xl font-bold text-secondary mb-1">
                {statsLoading ? <Skeleton className="h-8 w-8" /> : stats?.saved_recipes_count || 0}
              </p>
              <p className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Saved Recipes</p>
            </div>
          </div>
        </section>

      </div>
    </div>
  );
}
