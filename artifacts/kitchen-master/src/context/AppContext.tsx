import { Profile, HouseholdMember, MealPlan, KitchenItem, Recipe } from "@workspace/api-client-react";
import React, { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

interface AppContextType {
  user: User | null;
  setUser: (user: User | null) => void;
  profile: Profile | null;
  setProfile: (profile: Profile | null) => void;
  householdMembers: HouseholdMember[];
  setHouseholdMembers: (members: HouseholdMember[]) => void;
  mealPlan: MealPlan[];
  setMealPlan: (plan: MealPlan[]) => void;
  myKitchen: KitchenItem[];
  setMyKitchen: (items: KitchenItem[]) => void;
  savedRecipes: Recipe[];
  setSavedRecipes: (recipes: Recipe[]) => void;
  selectedCulture: string;
  setSelectedCulture: (culture: string) => void;
  selectedDiet: string;
  setSelectedDiet: (diet: string) => void;
  selectedAllergies: string[];
  setSelectedAllergies: (allergies: string[]) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [householdMembers, setHouseholdMembers] = useState<HouseholdMember[]>([]);
  const [mealPlan, setMealPlan] = useState<MealPlan[]>([]);
  const [myKitchen, setMyKitchen] = useState<KitchenItem[]>([]);
  const [savedRecipes, setSavedRecipes] = useState<Recipe[]>([]);
  const [selectedCulture, setSelectedCulture] = useState<string>("South Indian");
  const [selectedDiet, setSelectedDiet] = useState<string>("Vegetarian");
  const [selectedAllergies, setSelectedAllergies] = useState<string[]>([]);

  // Keep the user object in sync with the Supabase session at all times.
  // This covers: initial load, token refresh, sign-in from another tab, and sign-out.
  useEffect(() => {
    // Seed user from the persisted session on first render.
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      // Clear derived profile data when the user signs out so stale data
      // from a previous session is never shown to the next user.
      if (!session) {
        setProfile(null);
        setHouseholdMembers([]);
        setMealPlan([]);
        setMyKitchen([]);
        setSavedRecipes([]);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  return (
    <AppContext.Provider
      value={{
        user,
        setUser,
        profile,
        setProfile,
        householdMembers,
        setHouseholdMembers,
        mealPlan,
        setMealPlan,
        myKitchen,
        setMyKitchen,
        savedRecipes,
        setSavedRecipes,
        selectedCulture,
        setSelectedCulture,
        selectedDiet,
        setSelectedDiet,
        selectedAllergies,
        setSelectedAllergies,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error("useAppContext must be used within an AppProvider");
  }
  return context;
}
