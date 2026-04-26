import React, { useState } from 'react';
import { useGetProfile, useGetHouseholdMembers, useUpdateProfile } from '@workspace/api-client-react';
import type { HouseholdMember } from '@workspace/api-client-react';
import { supabase } from '@/lib/supabase';
import { useLocation } from 'wouter';
import { Settings, LogOut, User as UserIcon, Activity } from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { calculateTDEE, getBMICategory, calcBMI } from '@/lib/nutrition';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';

export default function Profile() {
  const [, setLocation] = useLocation();
  const { data: profile, isLoading: profileLoading } = useGetProfile();
  const { data: members, isLoading: membersLoading } = useGetHouseholdMembers();

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setLocation('/login');
  };

  const getBMIColor = (cat: string) => {
    switch (cat) {
      case 'Underweight': return 'text-blue-500 bg-blue-50 border-blue-200';
      case 'Normal': return 'text-green-600 bg-green-50 border-green-200';
      case 'Overweight': return 'text-orange-500 bg-orange-50 border-orange-200';
      case 'Obese': return 'text-red-500 bg-red-50 border-red-200';
      default: return 'text-muted-foreground bg-muted border-border';
    }
  };

  const totalTDEE = members?.reduce((sum, m) => sum + calculateTDEE(m), 0) || 0;

  return (
    <div className="flex flex-col min-h-full pb-24 bg-background">
      <div className="bg-primary/30 px-6 pt-12 pb-8 rounded-b-[32px] shadow-sm text-center relative">
        <Button variant="ghost" size="icon" className="absolute top-12 right-4 text-foreground/80 hover:text-foreground">
          <Settings size={24} />
        </Button>
        <Avatar className="h-24 w-24 border-4 border-white shadow-md mx-auto mb-4">
          <AvatarFallback className="bg-secondary text-white font-bold text-3xl">
            {profile?.name?.charAt(0) || 'K'}
          </AvatarFallback>
        </Avatar>
        <h1 className="text-2xl font-bold text-foreground">
          {profileLoading ? <Skeleton className="h-8 w-32 mx-auto" /> : profile?.name}
        </h1>
        <p className="text-sm text-muted-foreground font-medium mt-1">
          {profileLoading ? <Skeleton className="h-4 w-48 mx-auto mt-2" /> : profile?.email}
        </p>
      </div>

      <div className="px-6 mt-8 space-y-8">
        <section>
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-bold">Household Members</h2>
            <Button variant="outline" size="sm" className="rounded-full text-xs font-semibold h-8 border-primary text-primary-foreground bg-primary/10 hover:bg-primary/20">
              + Add Member
            </Button>
          </div>

          <div className="space-y-3">
            {membersLoading ? (
              <Skeleton className="h-24 w-full rounded-2xl" />
            ) : members?.length === 0 ? (
              <div className="bg-white rounded-2xl p-6 text-center border shadow-sm">
                <p className="text-muted-foreground mb-4">Add your family members to personalize meal plans and health scores.</p>
                <Button className="bg-secondary text-white rounded-full">Add First Member</Button>
              </div>
            ) : (
              members?.map((m: HouseholdMember) => {
                const bmi = calcBMI(m.weight_kg ?? 0, m.height_cm ?? 0);
                const bmiCat = getBMICategory(bmi);
                const tdee = calculateTDEE(m);
                
                return (
                  <div key={m.id} className="bg-white rounded-2xl p-4 shadow-card flex flex-col gap-3 relative overflow-hidden">
                    <div className="flex justify-between items-start">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                          <UserIcon size={20} />
                        </div>
                        <div>
                          <h3 className="font-bold text-base leading-tight">{m.name}</h3>
                          <p className="text-xs text-muted-foreground">{m.age} yrs • {m.gender}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs font-bold text-secondary mb-1">{tdee} kcal</p>
                        <p className="text-[10px] text-muted-foreground uppercase">Daily Target</p>
                      </div>
                    </div>
                    
                    <div className="flex gap-2 items-center pt-2 border-t border-border/50">
                      <Badge variant="outline" className={`text-[10px] py-0 h-5 font-semibold ${getBMIColor(bmiCat)}`}>
                        BMI {bmi} ({bmiCat})
                      </Badge>
                      {m.health_goal && (
                        <Badge variant="outline" className="text-[10px] py-0 h-5 font-semibold text-foreground bg-muted">
                          {m.health_goal}
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section>
          <div className="bg-white rounded-2xl p-5 shadow-card flex items-center justify-between border-l-4 border-secondary">
            <div>
              <p className="text-xs text-muted-foreground font-semibold uppercase tracking-wider mb-1">Household TDEE</p>
              <h3 className="text-2xl font-bold text-foreground">{totalTDEE} <span className="text-sm font-medium text-muted-foreground normal-case">kcal/day</span></h3>
            </div>
            <Activity className="text-secondary/20 h-12 w-12" />
          </div>
        </section>

        <section>
          <h2 className="text-lg font-bold mb-4">Preferences</h2>
          <div className="bg-white rounded-2xl p-4 shadow-card space-y-4">
            <div>
              <p className="text-sm font-medium text-muted-foreground mb-2">Food Culture</p>
              <Badge className="bg-primary/20 text-foreground border-primary/30 hover:bg-primary/30 text-sm py-1">
                {profile?.food_culture || 'Not set'}
              </Badge>
            </div>
          </div>
        </section>

        <Button 
          variant="outline" 
          onClick={handleSignOut}
          className="w-full text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive h-12 rounded-[14px] font-semibold flex items-center justify-center gap-2"
        >
          <LogOut size={18} /> Sign Out
        </Button>
      </div>
    </div>
  );
}
