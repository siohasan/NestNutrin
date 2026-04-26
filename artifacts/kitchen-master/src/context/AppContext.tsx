import { Profile, HouseholdMember, MealPlan, KitchenItem, Recipe } from "@workspace/api-client-react";
import React, { createContext, useContext, useState, ReactNode } from "react";
import { User } from "@supabase/supabase-js";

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
