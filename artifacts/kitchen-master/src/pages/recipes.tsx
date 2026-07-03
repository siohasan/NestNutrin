import React, { useState, useMemo, useEffect, useCallback, lazy, Suspense } from 'react';
import { useSearch, useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useGetRecipes, useSaveRecipe, useUnsaveRecipe, useGetHouseholdMembers, useGetSavedRecipes, useUpsertMealPlan } from '@workspace/api-client-react';
import type { Recipe } from '@workspace/api-client-react';
import { Search, Heart, Clock, PlayCircle, Info, ChevronRight, CheckCircle2, ChevronDown, ChevronUp, CalendarCheck, Smile, Utensils, Share2 } from 'lucide-react';
import { shareContent } from '@/lib/native';
import { courseImage, dietImage, recipeImage } from '@/lib/foodImages';
import { trustedMoodScore, MoodBadge, HealthBadge } from '@/lib/mood-badge';
import { healthOverall, nutritionFromServing, type ScoreBasis, type ServingNutrition } from '@/lib/nutrition';
import { usePendingPlannerPick, clearPendingPlannerPick, formatPickLabel } from '@/lib/plannerHandoff';
import { useToast } from '@/hooks/use-toast';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { HealthScoreCard, type ScoreNutrition } from '@/components/HealthScoreCard';
import { useMoodScore } from '@/lib/mood';

const MoodScoreStudio = lazy(() => import('@/components/MoodScoreStudio'));

type CourseOption = {
  key: string;
  label: string;
  emoji: string;
  gradient: string;
};

const COURSE_OPTIONS: CourseOption[] = [
  { key: 'All', label: 'All', emoji: '🍽️', gradient: 'from-emerald-400 to-teal-500' },
  { key: 'Breakfast', label: 'Breakfast', emoji: '🌅', gradient: 'from-amber-300 to-orange-400' },
  { key: 'Indian Breakfast', label: 'Indian Brkfst', emoji: '🥘', gradient: 'from-yellow-400 to-amber-500' },
  { key: 'South Indian Breakfast', label: 'S. Indian', emoji: '🥞', gradient: 'from-orange-300 to-red-400' },
  { key: 'North Indian Breakfast', label: 'N. Indian', emoji: '🫓', gradient: 'from-rose-300 to-pink-400' },
  { key: 'World Breakfast', label: 'World Brkfst', emoji: '🥐', gradient: 'from-yellow-300 to-orange-300' },
  { key: 'Brunch', label: 'Brunch', emoji: '🥗', gradient: 'from-lime-300 to-green-400' },
  { key: 'Lunch', label: 'Lunch', emoji: '🍛', gradient: 'from-orange-400 to-amber-500' },
  { key: 'Main Course', label: 'Main Course', emoji: '🍲', gradient: 'from-red-400 to-rose-500' },
  { key: 'One Pot Dish', label: 'One Pot', emoji: '🍚', gradient: 'from-amber-400 to-yellow-500' },
  { key: 'Dinner', label: 'Dinner', emoji: '🌙', gradient: 'from-indigo-400 to-purple-500' },
  { key: 'Side Dish', label: 'Side Dish', emoji: '🥬', gradient: 'from-green-400 to-emerald-500' },
  { key: 'Appetizer', label: 'Appetizer', emoji: '🥟', gradient: 'from-pink-400 to-fuchsia-500' },
  { key: 'Snack', label: 'Snack', emoji: '🍿', gradient: 'from-yellow-400 to-orange-500' },
  { key: 'Dessert', label: 'Dessert', emoji: '🍰', gradient: 'from-pink-300 to-rose-400' },
];

type DietOption = {
  key: string;
  label: string;
  emoji: string;
  gradient: string;
};

const DIETS: DietOption[] = [
  { key: 'All', label: 'All', emoji: '✨', gradient: 'from-slate-400 to-slate-600' },
  { key: 'Vegetarian', label: 'Veg', emoji: '🥦', gradient: 'from-green-400 to-emerald-500' },
  { key: 'Non Vegeterian', label: 'Non-Veg', emoji: '🍗', gradient: 'from-red-400 to-rose-500' },
  { key: 'Vegan', label: 'Vegan', emoji: '🌱', gradient: 'from-lime-400 to-green-500' },
  { key: 'Eggetarian', label: 'Eggetarian', emoji: '🥚', gradient: 'from-yellow-300 to-amber-400' },
  { key: 'Gluten Free', label: 'Gluten Free', emoji: '🌾', gradient: 'from-amber-300 to-orange-400' },
  { key: 'High Protein Vegetarian', label: 'Hi-Pro Veg', emoji: '💪', gradient: 'from-teal-400 to-cyan-500' },
  { key: 'High Protein Non Vegetarian', label: 'Hi-Pro NV', emoji: '🏋️', gradient: 'from-orange-400 to-red-500' },
  { key: 'Diabetic Friendly', label: 'Diabetic', emoji: '🩺', gradient: 'from-blue-400 to-indigo-500' },
  { key: 'No Onion No Garlic (Sattvic)', label: 'Sattvic', emoji: '🕉️', gradient: 'from-orange-300 to-amber-400' },
];

export default function Recipes() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const qc = useQueryClient();
  const pendingPick = usePendingPlannerPick();
  const upsertMealPlan = useUpsertMealPlan();
  const plannerLabel = pendingPick ? formatPickLabel(pendingPick) : undefined;
  const useForPlanner = useCallback((name: string) => {
    if (!pendingPick) return;
    const key = pendingPick.mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
    upsertMealPlan.mutate(
      { data: { plan_date: pendingPick.date, [key]: name } },
      {
        onSuccess: () => {
          // Refresh planner caches so the new slot + kcal/cost chips show
          // up immediately when we land back on /app/planner.
          void qc.invalidateQueries({ queryKey: ['/api/meal-plans'] });
          void qc.invalidateQueries({ queryKey: ['imported-recipes'] });
          void qc.invalidateQueries({ queryKey: ['planner-community-recipes'] });
          toast({ title: `${pendingPick.mealType} set to ${name}` });
          clearPendingPlannerPick();
          setLocation('/app/planner');
        },
        onError: () => toast({ title: 'Failed to save', variant: 'destructive' }),
      },
    );
  }, [pendingPick, upsertMealPlan, toast, setLocation, qc]);
  const queryString = useSearch();
  const initialQ = useMemo(() => {
    try { return new URLSearchParams(queryString).get('q') ?? ''; } catch { return ''; }
  }, [queryString]);
  const [search, setSearch] = useState(initialQ);
  useEffect(() => { setSearch(initialQ); }, [initialQ]);
  const [course, setCourse] = useState('All');
  const [diet, setDiet] = useState('All');
  const [sortMode, setSortMode] = useState<'default' | 'mood' | 'health'>('default');
  const [scoreBasis, setScoreBasis] = useState<ScoreBasis>('100g');
  const [minMood, setMinMood] = useState(0);
  const [minHealth, setMinHealth] = useState(0);
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [moodCalcOpen, setMoodCalcOpen] = useState(false);
  const [showCourseGrid, setShowCourseGrid] = useState(true);
  const [showDietGrid, setShowDietGrid] = useState(true);

  const handlePickCourse = (key: string) => {
    setCourse(key);
    setShowCourseGrid(false);
  };
  const handlePickDiet = (key: string) => {
    setDiet(key);
    setShowDietGrid(false);
  };

  const activeCourse = COURSE_OPTIONS.find(c => c.key === course) ?? COURSE_OPTIONS[0];
  const activeDiet = DIETS.find(d => d.key === diet) ?? DIETS[0];

  const { data: members } = useGetHouseholdMembers();

  const primaryMember = members && members.length > 0 ? members[0] : undefined;

  const { data: recipes, isLoading } = useGetRecipes({
    course: course !== 'All' ? course : undefined,
    diet: diet !== 'All' ? diet : undefined,
    search: search || undefined
  });

  // Mood + health sort/filter applied CLIENT-SIDE. The /recipes response already
  // includes the stored mood_* columns (select *), so mood is never recomputed.
  // Health is personalized (depends on the user profile) and never stored, so we
  // compute it on the fly via scoreRecipe. When mood mode is engaged, hide
  // recipes whose score is present but untrustworthy (matched_ratio < 0.70);
  // recipes with a null score stay and sort last (same for health when no usable
  // nutrition or no profile).
  type MoodRecipe = Recipe & {
    mood_score_100g?: number | null;
    mood_score_serving?: number | null;
    mood_matched_ratio?: number | null;
    nutrition?: ScoreNutrition | null;
  };
  const displayRecipes = useMemo(() => {
    const list = (recipes ?? []) as MoodRecipe[];
    const health = (r: MoodRecipe) =>
      // Health score is always per-serving — sodium/calorie thresholds are
      // per-meal, so scoring on a per-100g basis wrongly rates salty/dense
      // dishes as healthy (a biryani scoring 10/10 sodium).
      healthOverall(nutritionFromServing(r.nutrition as ServingNutrition | null | undefined, 'portion'), primaryMember);
    const mood = (r: MoodRecipe) => trustedMoodScore(r, scoreBasis);
    const moodEngaged = sortMode === 'mood' || minMood > 0;
    let filtered = list.slice();
    if (moodEngaged) {
      filtered = filtered.filter(r => {
        const raw = scoreBasis === 'portion' ? r.mood_score_serving : r.mood_score_100g;
        const hasScore = typeof raw === 'number' && Number.isFinite(raw);
        if (hasScore && mood(r) == null) return false;
        if (minMood > 0 && (mood(r) ?? -1) < minMood) return false;
        return true;
      });
    }
    if (minHealth > 0) {
      filtered = filtered.filter(r => (health(r) ?? -1) >= minHealth);
    }
    if (sortMode === 'mood') {
      filtered.sort((a, b) => {
        const ma = mood(a), mb = mood(b);
        // Recipes without a trustworthy score sort last; tie-break by name.
        if (ma == null && mb == null) return (a.name ?? '').localeCompare(b.name ?? '');
        if (ma == null) return 1;
        if (mb == null) return -1;
        if (mb !== ma) return mb - ma;
        return (a.name ?? '').localeCompare(b.name ?? '');
      });
    } else if (sortMode === 'health') {
      filtered.sort((a, b) => {
        const ha = health(a), hb = health(b);
        // Recipes without a usable health score sort last; tie-break by name.
        if (ha == null && hb == null) return (a.name ?? '').localeCompare(b.name ?? '');
        if (ha == null) return 1;
        if (hb == null) return -1;
        if (hb !== ha) return hb - ha;
        return (a.name ?? '').localeCompare(b.name ?? '');
      });
    }
    return filtered;
  }, [recipes, sortMode, scoreBasis, minMood, minHealth, primaryMember]);

  const { data: savedRecipesData, refetch: refetchSaved } = useGetSavedRecipes();
  const savedIds = useMemo(() => new Set(savedRecipesData ?? []), [savedRecipesData]);

  const saveRecipe = useSaveRecipe();
  const unsaveRecipe = useUnsaveRecipe();

  const handleToggleFavorite = (recipeId: string, isSaved: boolean) => {
    if (isSaved) {
      unsaveRecipe.mutate({ recipeId }, { onSuccess: () => void refetchSaved() });
    } else {
      saveRecipe.mutate({ recipeId }, { onSuccess: () => void refetchSaved() });
    }
  };

  const { data: mood } = useMoodScore(selectedRecipe?.id);

  const renderRecipeScore = (recipe: Recipe) => {
    const nutrition = (recipe as Recipe & { nutrition?: ScoreNutrition }).nutrition;
    return (
      <HealthScoreCard
        nutrition={nutrition}
        userProfile={primaryMember}
        mood={mood ?? null}
      />
    );
  };

  return (
    <div className="flex flex-col min-h-full pb-24 bg-background">
      {pendingPick && (
        <div className="bg-secondary/90 backdrop-blur-xl border-b border-white/10 text-white px-4 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2 flex items-center justify-between gap-2 sticky top-0 z-30">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <CalendarCheck size={16} className="flex-shrink-0" />
            <div className="text-xs leading-tight min-w-0">
              <div className="font-semibold truncate">Picking for {plannerLabel}</div>
              <div className="text-[10px] opacity-80">Tap "Use for..." on any recipe below.</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { clearPendingPlannerPick(); setLocation('/app/planner'); }}
            className="text-[10px] font-semibold px-2 py-1 rounded-full bg-card/15 hover:bg-card/25 flex-shrink-0"
          >
            Cancel
          </button>
        </div>
      )}
      <div className="bg-card/70 backdrop-blur-xl border-b border-border/40 px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-2 sticky top-0 z-20">
        <div className="relative mb-2">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search recipes..."
            className="w-full pl-11 h-10 rounded-full border-border bg-muted/50 focus-visible:ring-secondary text-sm"
          />
        </div>

        <button
          onClick={() => setLocation('/app/catalog')}
          className="w-full mb-2 flex items-center justify-between px-3 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm"
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Utensils className="w-4 h-4" />
            <span>Meal Explorer</span>
            <span className="text-[10px] uppercase opacity-80">1,500 meals</span>
          </span>
          <ChevronRight className="w-4 h-4" />
        </button>

        {showCourseGrid ? (
          <div className="flex gap-2 mb-3 overflow-x-auto scrollbar-none -mx-1 px-1 py-0.5">
            {COURSE_OPTIONS.map(opt => {
              const active = course === opt.key;
              return (
                <button
                  key={opt.key}
                  onClick={() => handlePickCourse(opt.key)}
                  className={`relative w-[92px] shrink-0 aspect-[4/5] rounded-2xl overflow-hidden transition-transform duration-150 active:scale-95 ${
                    active ? 'ring-2 ring-secondary shadow-lg' : 'shadow-sm'
                  }`}
                >
                  <img
                    src={courseImage(opt.key)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
                  {active && <div className="absolute inset-0 bg-secondary/25" />}
                  <span className="absolute bottom-2 inset-x-1 text-[10px] font-bold leading-tight text-white text-center drop-shadow-md">
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <button
            onClick={() => setShowCourseGrid(true)}
            className="w-full mb-2 flex items-center justify-between px-2.5 py-2 rounded-xl bg-card border border-border shadow-sm"
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <img src={courseImage(activeCourse.key)} alt="" className="w-7 h-7 rounded-lg object-cover" />
              <span className="text-[10px] uppercase text-muted-foreground">Course</span>
              <span>{activeCourse.label}</span>
            </span>
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          </button>
        )}

        {showDietGrid ? (
          <div className="flex gap-2 overflow-x-auto scrollbar-none -mx-1 px-1 py-0.5">
            {DIETS.map(d => {
              const active = diet === d.key;
              return (
                <button
                  key={d.key}
                  onClick={() => handlePickDiet(d.key)}
                  className={`relative w-[80px] shrink-0 aspect-square rounded-2xl overflow-hidden transition-transform duration-150 active:scale-95 ${
                    active ? 'ring-2 ring-secondary shadow-lg' : 'shadow-sm'
                  }`}
                >
                  <img
                    src={dietImage(d.key)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
                  {active && <div className="absolute inset-0 bg-secondary/25" />}
                  <span className="absolute bottom-1.5 inset-x-1 text-[10px] font-bold leading-tight text-white text-center drop-shadow-md">
                    {d.label}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <button
            onClick={() => setShowDietGrid(true)}
            className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl bg-card border border-border shadow-sm"
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <img src={dietImage(activeDiet.key)} alt="" className="w-7 h-7 rounded-lg object-cover" />
              <span className="text-[10px] uppercase text-muted-foreground">Diet</span>
              <span>{activeDiet.label}</span>
            </span>
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          </button>
        )}

        {/* Mood + health sort and filters */}
        <div className="mt-3 space-y-2">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-0.5" role="group" aria-label="Score basis">
            {(['100g', 'portion'] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setScoreBasis(b)}
                aria-pressed={scoreBasis === b}
                className={`flex-1 text-xs font-semibold rounded-md px-2 py-1.5 transition-colors ${
                  scoreBasis === b ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                }`}
              >
                {b === '100g' ? 'Per 100g' : 'Per portion'}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Smile size={14} className="text-secondary shrink-0" />
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as 'default' | 'mood' | 'health')}
              className="flex-1 text-xs rounded-lg border border-border bg-background px-2 py-1.5"
              aria-label="Sort recipes"
            >
              <option value="default">A–Z (default)</option>
              <option value="mood">Mood score (high→low)</option>
              <option value="health">Health score (high→low)</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={String(minMood)}
              onChange={(e) => setMinMood(Number(e.target.value))}
              className="flex-1 text-xs rounded-lg border border-border bg-background px-2 py-1.5"
              aria-label="Filter by mood score"
            >
              <option value="0">Any mood</option>
              <option value="6">Good mood (6+)</option>
              <option value="8">Best mood (8+)</option>
            </select>
            <select
              value={String(minHealth)}
              onChange={(e) => setMinHealth(Number(e.target.value))}
              className="flex-1 text-xs rounded-lg border border-border bg-background px-2 py-1.5"
              aria-label="Filter by health score"
            >
              <option value="0">Any health</option>
              <option value="6">Good health (6+)</option>
              <option value="8">Best health (8+)</option>
            </select>
          </div>
        </div>
      </div>

      <div className="px-6 mt-6 grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-2xl" />
          ))
        ) : displayRecipes.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            No recipes found. Try a different search.
          </div>
        ) : (
          displayRecipes.map((recipe) => (
            <div
              key={recipe.id}
              className="bg-card rounded-2xl p-3.5 shadow-card flex gap-3.5 cursor-pointer border border-transparent hover:border-primary/50 transition-all duration-150 active:scale-[0.98]"
              onClick={() => setSelectedRecipe(recipe)}
            >
              <div className="w-[84px] h-[84px] rounded-xl overflow-hidden flex-shrink-0 shadow-sm">
                <img
                  src={recipeImage(recipe.name, recipe.course)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-start mb-1">
                  <h3 className="font-bold text-base truncate pr-2">{recipe.name}</h3>
                  <div className="flex items-center gap-1.5 shrink-0">
                  {(() => { const m = trustedMoodScore(recipe as MoodRecipe, scoreBasis); return m != null ? <MoodBadge score={m} basis={scoreBasis} /> : null; })()}
                  {(() => { const h = healthOverall(nutritionFromServing((recipe as MoodRecipe).nutrition as ServingNutrition | null | undefined, 'portion'), primaryMember); return h != null ? <HealthBadge score={h} basis="portion" /> : null; })()}
                  <button 
                    onClick={(e) => { e.stopPropagation(); handleToggleFavorite(recipe.id, savedIds.has(recipe.id)); }}
                    className="text-muted-foreground hover:text-red-500"
                  >
                    <Heart className={`h-5 w-5 ${savedIds.has(recipe.id) ? 'fill-red-500 text-red-500' : ''}`} />
                  </button>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground mb-2">{recipe.cuisine} • {recipe.course}</p>
                {pendingPick && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); useForPlanner(recipe.name); }}
                    className="mb-1.5 inline-flex items-center gap-1 h-6 px-2 rounded-md bg-secondary text-white text-[10px] font-semibold hover:bg-secondary/90"
                  >
                    <CalendarCheck size={11} /> Use for {plannerLabel}
                  </button>
                )}
                <div className="flex items-center gap-1.5">
                  <div className="flex items-center text-[10px] font-medium text-foreground shrink-0">
                    <Clock className="w-3 h-3 mr-0.5 text-secondary" />{recipe.prep_time || 20}m
                  </div>
                  {(() => {
                    const n = (recipe as Recipe & { nutrition?: { cal_per_100g?: number } }).nutrition;
                    const calPer100g = n?.cal_per_100g;
                    if (calPer100g && calPer100g > 0) {
                      return (
                        <Badge className="text-[9px] py-0 px-1.5 h-4 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold border-0 shrink-0">
                          {calPer100g}kcal/100g
                        </Badge>
                      );
                    }
                    return null;
                  })()}
                  <Badge variant="outline" className="text-[9px] py-0 px-1.5 h-4 border-primary text-primary-foreground bg-primary/10 truncate max-w-[80px]">
                    {recipe.diet_types?.[0] || 'Veg'}
                  </Badge>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {selectedRecipe && (
        <Dialog open={!!selectedRecipe} onOpenChange={(open) => { if (!open) { setSelectedRecipe(null); setMoodCalcOpen(false); } }}>
          <DialogContent className="w-screen max-w-none h-[100dvh] max-h-none p-0 overflow-hidden flex flex-col rounded-none border-0 lg:max-w-[480px] lg:h-[92vh] lg:rounded-[24px] [&>button]:hidden">
            {/* ── Full-bleed photo hero ─────────────────────────────────── */}
            <div className="relative h-[38vh] min-h-[240px] flex-shrink-0">
              <img
                src={recipeImage(selectedRecipe.name, selectedRecipe.course)}
                alt=""
                decoding="async"
                className="absolute inset-0 w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/30" />
              <button
                type="button"
                aria-label="Close"
                onClick={() => { setSelectedRecipe(null); setMoodCalcOpen(false); }}
                className="absolute left-4 w-9 h-9 rounded-full bg-black/35 backdrop-blur flex items-center justify-center text-white shadow-sm active:scale-95"
                style={{ top: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
              >
                <ChevronDown size={20} />
              </button>
              <button
                type="button"
                aria-label="Share recipe"
                onClick={() => {
                  const r = selectedRecipe;
                  const ings = (r.ingredients ?? []).slice(0, 8).join(', ');
                  shareContent({
                    title: r.name,
                    text: `${r.name} — a ${r.cuisine ?? ''} ${r.course ?? 'recipe'} from NestNutrin.${ings ? `\n\nIngredients: ${ings}` : ''}`,
                    url: 'https://nestnutrin.com',
                    dialogTitle: 'Share this recipe',
                  });
                }}
                className="absolute right-4 w-9 h-9 rounded-full bg-black/35 backdrop-blur flex items-center justify-center text-white shadow-sm active:scale-95"
                style={{ top: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
              >
                <Share2 size={17} />
              </button>
              <div className="absolute bottom-4 left-5 right-5">
                <DialogTitle className="text-[26px] leading-tight font-bold text-white drop-shadow-md">
                  {selectedRecipe.name}
                </DialogTitle>
                <p className="text-sm text-white/85 mt-1 drop-shadow">{selectedRecipe.cuisine} • {selectedRecipe.course}</p>
              </div>
            </div>
            
            <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-6">
              <div className="space-y-8">
                {selectedRecipe.youtube_link && (
                  <a href={selectedRecipe.youtube_link} target="_blank" rel="noreferrer" className="flex items-center justify-between bg-card p-4 rounded-xl shadow-sm border">
                    <div className="flex items-center gap-3">
                      <PlayCircle className="w-8 h-8 text-red-500" />
                      <div>
                        <p className="font-semibold text-sm">Watch Recipe</p>
                        <p className="text-xs text-muted-foreground">{selectedRecipe.channel}</p>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-muted-foreground" />
                  </a>
                )}

                {(() => {
                  const n = (selectedRecipe as Recipe & { nutrition?: { cal?: number; protein?: number; carbs?: number; fat?: number; fiber?: number; sodium?: number; cal_per_100g?: number; total_grams?: number } }).nutrition;
                  // Convert per-serving values to per-100g using total_grams (per serving).
                  const grams = n?.total_grams ?? 0;
                  const factor = grams > 0 ? 100 / grams : 0;
                  const cal100 = n?.cal_per_100g ?? Math.round((n?.cal ?? 0) * factor);
                  // Guard on the DISPLAYED value: if there's effectively no nutrition
                  // (couldn't be computed/estimated), show a friendly note instead of
                  // a card full of zeros.
                  if (!n || cal100 <= 0) {
                    return (
                      <div className="bg-muted/40 border border-border rounded-xl p-3 text-xs text-muted-foreground text-center">
                        Nutrition details aren’t available for this recipe yet.
                      </div>
                    );
                  }
                  const protein100 = (n.protein ?? 0) * factor;
                  const carbs100 = (n.carbs ?? 0) * factor;
                  const fat100 = (n.fat ?? 0) * factor;
                  const fiber100 = (n.fiber ?? 0) * factor;
                  const sodium100 = (n.sodium ?? 0) * factor;
                  return (
                    <div className="bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-200 rounded-2xl p-4">
                      <div className="flex items-baseline justify-between mb-3">
                        <h4 className="font-bold text-base">Nutrition</h4>
                        <span className="text-[10px] text-muted-foreground">per 100g</span>
                      </div>
                      <div className="flex items-center justify-center mb-4">
                        <div className="text-center">
                          <div className="text-4xl font-extrabold text-emerald-600 leading-none">
                            {Math.round(cal100)}
                          </div>
                          <div className="text-xs text-muted-foreground mt-1">kcal / 100g</div>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="bg-card rounded-lg py-2 px-1">
                          <div className="text-sm font-bold text-foreground">{protein100.toFixed(1)}g</div>
                          <div className="text-[10px] text-muted-foreground">Protein</div>
                        </div>
                        <div className="bg-card rounded-lg py-2 px-1">
                          <div className="text-sm font-bold text-foreground">{carbs100.toFixed(1)}g</div>
                          <div className="text-[10px] text-muted-foreground">Carbs</div>
                        </div>
                        <div className="bg-card rounded-lg py-2 px-1">
                          <div className="text-sm font-bold text-foreground">{fat100.toFixed(1)}g</div>
                          <div className="text-[10px] text-muted-foreground">Fat</div>
                        </div>
                        <div className="bg-card rounded-lg py-2 px-1">
                          <div className="text-sm font-bold text-foreground">{fiber100.toFixed(1)}g</div>
                          <div className="text-[10px] text-muted-foreground">Fiber</div>
                        </div>
                        <div className="bg-card rounded-lg py-2 px-1 col-span-2">
                          <div className="text-sm font-bold text-foreground">{Math.round(sodium100)}mg</div>
                          <div className="text-[10px] text-muted-foreground">Sodium</div>
                        </div>
                      </div>
                      {grams > 0 && (
                        <p className="text-[10px] text-center text-muted-foreground mt-2">
                          ~{Math.round(grams)}g per serving · {Math.round(n.cal ?? 0)} kcal/serving
                        </p>
                      )}
                    </div>
                  );
                })()}

                {renderRecipeScore(selectedRecipe)}

                <button
                  onClick={() => setMoodCalcOpen(true)}
                  className="w-full rounded-xl border bg-[#E6E6FA] px-4 py-3 flex items-center gap-2 text-left active:scale-[0.98] transition-transform"
                >
                  <span className="text-secondary text-lg">🧮</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold text-base leading-tight">Mood Score calculator</span>
                    <span className="block text-xs text-muted-foreground leading-tight">Tweak this recipe's ingredients live</span>
                  </span>
                  <ChevronRight className="w-5 h-5 text-muted-foreground flex-shrink-0" />
                </button>

                <div>
                  <h4 className="font-bold text-lg mb-3 flex items-center gap-2">
                    <span className="text-secondary">🥣</span> Ingredients
                    {selectedRecipe.ingredients && (
                      <span className="text-xs font-normal text-muted-foreground">({selectedRecipe.ingredients.length})</span>
                    )}
                  </h4>
                  {selectedRecipe.ingredients && selectedRecipe.ingredients.length > 0 ? (
                    <ul className="space-y-2">
                      {selectedRecipe.ingredients.map((ing: string, i: number) => (
                        <li key={i} className="flex items-start gap-2 text-sm">
                          <span className="text-secondary mt-0.5">•</span> <span>{ing}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">No ingredients listed.</p>
                  )}
                </div>

                <div>
                  <h4 className="font-bold text-lg mb-3 flex items-center gap-2">
                    <span className="text-secondary">📝</span> Instructions
                    {selectedRecipe.instructions && (
                      <span className="text-xs font-normal text-muted-foreground">({selectedRecipe.instructions.length} steps)</span>
                    )}
                  </h4>
                  {selectedRecipe.instructions && selectedRecipe.instructions.length > 0 ? (
                    <ol className="space-y-4">
                      {selectedRecipe.instructions.map((inst: string, i: number) => (
                        <li key={i} className="flex gap-3 text-sm">
                          <span className="font-bold text-secondary flex-shrink-0">{i + 1}.</span>
                          <span className="leading-relaxed">{inst}</span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">No instructions listed.</p>
                  )}
                </div>

                <div className="h-8" />
              </div>
            </div>
          </DialogContent>

          <Sheet open={moodCalcOpen} onOpenChange={setMoodCalcOpen}>
            <SheetContent side="bottom" className="h-[100dvh] p-0 gap-0 flex flex-col">
              <SheetHeader className="px-5 pt-5 pb-3 border-b border-border text-left space-y-0.5">
                <SheetTitle className="flex items-center gap-2 text-base">
                  <span className="text-secondary">🧮</span> Mood Score calculator
                </SheetTitle>
                <SheetDescription className="text-xs">
                  Tweak {selectedRecipe.name}'s ingredients live
                </SheetDescription>
              </SheetHeader>
              <div className="flex-1 overflow-y-auto px-4 py-4">
                <Suspense fallback={<p className="text-sm text-muted-foreground py-6 text-center">Loading calculator…</p>}>
                  {moodCalcOpen && (
                    <MoodScoreStudio
                      initialIngredients={selectedRecipe.ingredients ?? []}
                      initialServings={selectedRecipe.servings ?? 4}
                    />
                  )}
                </Suspense>
              </div>
            </SheetContent>
          </Sheet>
        </Dialog>
      )}
    </div>
  );
}
