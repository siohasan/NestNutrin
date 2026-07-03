import React, { useState, useEffect, useCallback, useMemo, lazy, Suspense } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import {
  Search, Plus, Star, Globe, Lock, Link2, ChevronLeft, ChevronDown,
  Trash2, Edit2, Send, X, Check, Loader2, Users, ChefHat,
  ExternalLink, MessageSquare, Heart, Sparkles, Pencil, Share2, CalendarCheck,
  ChevronRight, Smile,
} from 'lucide-react';
import { isIOS } from '@/lib/apiBase';
import { recipeImage, communityTagImage } from '@/lib/foodImages';
import { trustedMoodScore, MoodBadge, HealthBadge } from '@/lib/mood-badge';
import { healthOverall, nutritionFromTotals, nutritionFromServing, type UserProfileInput, type NutritionInput, type ScoreBasis, type ServingNutrition } from '@/lib/nutrition';
import { useGetSavedRecipes, useGetRecipes, useGetProfile, useUpsertMealPlan, useGetHouseholdMembers, useUnsaveRecipe } from '@workspace/api-client-react';
import { HealthScoreCard } from '@/components/HealthScoreCard';
import { useMoodScore } from '@/lib/mood';
const MoodScoreStudio = lazy(() => import('@/components/MoodScoreStudio'));
import { usePendingPlannerPick, clearPendingPlannerPick, formatPickLabel } from '@/lib/plannerHandoff';
import { profileCountry, currencyForCountry } from '@/lib/region';
import { convertCurrency } from '@/lib/mealCost';
import {
  COMMUNITY_CATEGORIES, isStapleCategory, sanitizeCategories,
  sanitizeMeasureBasis, GRAMS_PER_TBSP, type MeasureBasis,
} from '@/lib/communityCategories';
import { CategoryPicker, MeasureBasisSelector } from '@/components/CategoryPicker';
import type { Recipe } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';

// ─── Types ────────────────────────────────────────────────────────────────────

interface CommunityRecipe {
  id: string;
  user_id: string;
  author_name?: string;
  title: string;
  description?: string;
  course?: string;
  diet?: string;
  emoji?: string;
  ingredients: string[];
  steps: string[];
  social_link?: string;
  is_public: boolean;
  cost?: number | null;
  categories?: string[] | null;
  measure_basis?: string | null;
  total_calories?: number | string | null;
  total_protein?: number | string | null;
  total_carbs?: number | string | null;
  total_fat?: number | string | null;
  total_fiber?: number | string | null;
  total_sodium?: number | string | null;
  total_grams?: number | string | null;
  gl?: number | string | null;
  servings?: number | string | null;
  mood_score_100g?: number | null;
  mood_score_serving?: number | null;
  mood_antidep?: number | null;
  mood_serotonin?: number | null;
  mood_dopamine?: number | null;
  mood_matched_ratio?: number | null;
  avg_rating: number;
  ratings_count: number;
  created_at: string;
  ratings?: RecipeRating[];
}

interface RecipeRating {
  id: string;
  user_id: string;
  author_name?: string;
  rating: number;
  comment?: string;
  created_at: string;
}

// ─── API helpers ──────────────────────────────────────────────────────────────

async function getToken(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? '';
}

async function apiFetch<T>(path: string, opts?: RequestInit): Promise<T> {
  const token = await getToken();
  const res = await fetch(path, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(opts?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((err as { error?: string }).error ?? res.statusText);
  }
  return res.json() as Promise<T>;
}

// ─── Star rating ──────────────────────────────────────────────────────────────

function StarRow({ value, max = 5, size = 16, interactive = false, onChange }: {
  value: number; max?: number; size?: number; interactive?: boolean;
  onChange?: (v: number) => void;
}) {
  const [hovered, setHovered] = useState(0);
  const display = interactive ? (hovered || value) : value;
  return (
    <div className="flex gap-0.5">
      {Array.from({ length: max }).map((_, i) => (
        <Star
          key={i}
          size={size}
          className={`${display > i ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/30'} ${interactive ? 'cursor-pointer transition-transform hover:scale-110' : ''}`}
          onClick={() => interactive && onChange?.(i + 1)}
          onMouseEnter={() => interactive && setHovered(i + 1)}
          onMouseLeave={() => interactive && setHovered(0)}
        />
      ))}
    </div>
  );
}

// ─── Recipe card ──────────────────────────────────────────────────────────────

function RecipeCard({ recipe, userId, onPress, onDelete, onEdit, onUseForPlanner, plannerLabel, isSaved, onToggleSave, userProfile, basis = 'portion' }: {
  recipe: CommunityRecipe; userId: string;
  onPress: () => void; onDelete?: () => void; onEdit?: () => void;
  onUseForPlanner?: () => void; plannerLabel?: string;
  isSaved?: boolean; onToggleSave?: () => void;
  userProfile?: UserProfileInput; basis?: ScoreBasis;
}) {
  const isOwner = recipe.user_id === userId;
  return (
    <Card
      className="rounded-2xl border-border shadow-card cursor-pointer hover:border-secondary/40 transition-all duration-150 active:scale-[0.98]"
      onClick={onPress}
    >
      <CardContent className="p-4">
        <div className="flex gap-3">
          <div className="w-[84px] h-[84px] rounded-xl overflow-hidden flex-shrink-0 shadow-sm">
            <img
              src={recipeImage(recipe.title, recipe.course)}
              alt=""
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-1 mb-1">
              <h3 className="font-bold text-sm leading-tight line-clamp-1 flex-1">{recipe.title}</h3>
              {(() => { const m = trustedMoodScore(recipe, basis); return m != null ? <MoodBadge score={m} basis={basis} /> : null; })()}
              {(() => { const h = healthOverall(nutritionFromTotals(recipe, 'portion'), userProfile); return h != null ? <HealthBadge score={h} basis="portion" /> : null; })()}
              <div className="flex items-center gap-1 flex-shrink-0">
                {onToggleSave && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onToggleSave(); }}
                    className="p-0.5 text-rose-400 hover:text-rose-500"
                    aria-label={isSaved ? 'Remove from favourites' : 'Add to favourites'}
                  >
                    <Heart size={14} className={isSaved ? 'fill-rose-400' : ''} />
                  </button>
                )}
                {isOwner && (
                  recipe.is_public
                    ? <Globe size={11} className="text-secondary" />
                    : <Lock size={11} className="text-muted-foreground" />
                )}
                {isOwner && onEdit && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onEdit(); }}
                    className="text-muted-foreground hover:text-secondary p-0.5"
                    aria-label="Edit recipe"
                  >
                    <Edit2 size={12} />
                  </button>
                )}
                {isOwner && onDelete && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onDelete(); }}
                    className="text-muted-foreground hover:text-destructive p-0.5"
                    aria-label="Delete recipe"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground mb-1.5">
              by {recipe.author_name || 'Anonymous'} · {recipe.course}
            </p>
            <div className="flex items-center gap-2">
              <StarRow value={recipe.avg_rating} size={11} />
              <span className="text-[10px] text-muted-foreground">
                {recipe.ratings_count > 0 ? `${recipe.avg_rating.toFixed(1)} (${recipe.ratings_count})` : 'No ratings yet'}
              </span>
            </div>
            {recipe.social_link && (
              <a
                href={recipe.social_link} target="_blank" rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-secondary font-medium"
              >
                <Link2 size={10} /> Watch / View
              </a>
            )}
          </div>
        </div>
        {recipe.description && (
          <p className="text-xs text-muted-foreground mt-2 line-clamp-2">{recipe.description}</p>
        )}
        {onUseForPlanner && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onUseForPlanner(); }}
            className="mt-2 w-full flex items-center justify-center gap-1.5 h-8 rounded-lg bg-secondary text-white text-xs font-semibold hover:bg-secondary/90"
          >
            <CalendarCheck size={13} /> Use for {plannerLabel ?? 'planner'}
          </button>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Recipe detail sheet ─────────────────────────────────────────────────────

function RecipeDetailSheet({ recipe, userId, onClose, onRated, isSaved, onToggleSave }: {
  recipe: CommunityRecipe; userId: string;
  onClose: () => void; onRated: () => void;
  isSaved?: boolean; onToggleSave?: () => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: members } = useGetHouseholdMembers();
  const primaryMember = members && members.length > 0 ? members[0] : undefined;
  const [userRating, setUserRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const toNum = (v: unknown): number => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const recipeServings = Math.max(1, toNum(recipe.servings) || 1);
  const recipeCal = toNum(recipe.total_calories);
  const scoreNutrition = recipeCal > 0
    ? {
        cal: recipeCal / recipeServings,
        protein: toNum(recipe.total_protein) / recipeServings,
        fiber: toNum(recipe.total_fiber) / recipeServings,
        sodium: toNum(recipe.total_sodium) / recipeServings,
        // Per-serving glycemic load. Prefer the accurate persisted GL (Σ carbs×GI
        // computed server-side); fall back to the carbs/2 estimate for recipes
        // shared before glycemic_load_migration.sql was applied.
        gl: recipe.gl != null
          ? toNum(recipe.gl) / recipeServings
          : (toNum(recipe.total_carbs) / recipeServings) / 2,
      }
    : null;

  const { data: mood } = useMoodScore(recipe.id);

  const isOwner = recipe.user_id === userId;
  const myPrevRating = recipe.ratings?.find(r => r.user_id === userId);

  useEffect(() => {
    if (myPrevRating) {
      setUserRating(myPrevRating.rating);
      setComment(myPrevRating.comment ?? '');
    }
  }, [myPrevRating]);

  const submitRating = async () => {
    if (userRating === 0) { toast({ title: 'Please select a star rating', variant: 'destructive' }); return; }
    setSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const name = session?.user?.user_metadata?.['full_name'] ?? session?.user?.email ?? 'User';
      await apiFetch(`/api/community/recipes/${recipe.id}/ratings`, {
        method: 'POST',
        body: JSON.stringify({ rating: userRating, comment: comment.trim() || null, author_name: name }),
      });
      toast({ title: 'Rating submitted!' });
      void qc.invalidateQueries({ queryKey: ['community-recipe', recipe.id] });
      onRated();
    } catch (e) {
      toast({ title: (e as Error).message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-screen max-w-none h-[100dvh] max-h-none p-0 overflow-hidden flex flex-col rounded-none border-0 lg:max-w-[480px] lg:h-[92vh] lg:rounded-[24px] [&>button]:hidden">
        {/* ── Full-bleed photo hero ─────────────────────────────────── */}
        <div className="relative h-[38vh] min-h-[240px] flex-shrink-0">
          <img
            src={recipeImage(recipe.title, recipe.course)}
            alt=""
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/30" />
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="absolute left-4 w-9 h-9 rounded-full bg-black/35 backdrop-blur flex items-center justify-center text-white shadow-sm active:scale-95"
            style={{ top: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
          >
            <ChevronDown size={20} />
          </button>
          <div
            className="absolute right-4 flex items-center gap-2"
            style={{ top: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
          >
            {recipe.social_link && (
              <a
                href={recipe.social_link} target="_blank" rel="noreferrer"
                aria-label="Watch recipe"
                className="w-9 h-9 rounded-full bg-black/35 backdrop-blur flex items-center justify-center text-white shadow-sm active:scale-95"
              >
                <ExternalLink size={16} />
              </a>
            )}
            {onToggleSave && (
              <button
                type="button"
                onClick={onToggleSave}
                aria-label={isSaved ? 'Remove from favourites' : 'Add to favourites'}
                className="w-9 h-9 rounded-full bg-black/35 backdrop-blur flex items-center justify-center text-white shadow-sm active:scale-95"
              >
                <Heart size={16} className={isSaved ? 'fill-rose-400 text-rose-400' : ''} />
              </button>
            )}
          </div>
          <div className="absolute bottom-4 left-5 right-5">
            <DialogTitle className="text-[26px] leading-tight font-bold text-white drop-shadow-md">
              {recipe.title}
            </DialogTitle>
            <p className="text-sm text-white/85 mt-1 drop-shadow">
              by {recipe.author_name || 'Anonymous'} · {recipe.course} · {recipe.diet}
            </p>
            <div className="flex items-center gap-2 mt-1.5">
              <StarRow value={recipe.avg_rating} size={14} />
              <span className="text-xs text-white/80 drop-shadow">
                {recipe.ratings_count > 0 ? `${recipe.avg_rating.toFixed(1)} · ${recipe.ratings_count} rating${recipe.ratings_count !== 1 ? 's' : ''}` : 'No ratings yet'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5 space-y-6">
          {recipe.description && (
            <p className="text-sm text-muted-foreground leading-relaxed">{recipe.description}</p>
          )}

          <HealthScoreCard nutrition={scoreNutrition} userProfile={primaryMember} mood={mood ?? null} />

          {recipe.ingredients?.length > 0 && (
            <div>
              <h4 className="font-bold text-sm mb-2 flex items-center gap-1.5">🥣 Ingredients <span className="text-xs font-normal text-muted-foreground">({recipe.ingredients.length})</span></h4>
              <ul className="space-y-1.5">
                {recipe.ingredients.map((ing, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm">
                    <span className="text-secondary mt-0.5 flex-shrink-0">•</span>{ing}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {recipe.steps?.length > 0 && (
            <div>
              <h4 className="font-bold text-sm mb-2 flex items-center gap-1.5">📝 Steps</h4>
              <ol className="space-y-3">
                {recipe.steps.map((step, i) => (
                  <li key={i} className="flex gap-3 text-sm">
                    <span className="font-bold text-secondary flex-shrink-0 w-5">{i + 1}.</span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {isOwner && (
            <div className="border border-dashed border-border rounded-2xl p-3 text-center">
              <p className="text-xs text-muted-foreground">
                You can't rate your own recipe. Share it with others to collect ratings & reviews.
              </p>
            </div>
          )}

          {!isOwner && (
            <div className="border border-border rounded-2xl p-4 space-y-3">
              <h4 className="font-bold text-sm flex items-center gap-1.5"><Star size={14} className="text-amber-400" /> Rate this Recipe</h4>
              <StarRow value={userRating} size={24} interactive onChange={setUserRating} />
              <Textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share your experience (optional)..."
                className="text-sm rounded-xl min-h-[70px] resize-none"
              />
              <Button onClick={submitRating} disabled={submitting} className="w-full rounded-xl bg-secondary hover:bg-secondary/90 text-white font-semibold">
                {submitting ? <Loader2 size={16} className="animate-spin mr-2" /> : <Send size={14} className="mr-2" />}
                {myPrevRating ? 'Update Rating' : 'Submit Rating'}
              </Button>
            </div>
          )}

          {(recipe.ratings?.length ?? 0) > 0 && (
            <div>
              <h4 className="font-bold text-sm mb-3 flex items-center gap-1.5">
                <MessageSquare size={14} className="text-secondary" /> Community Ratings ({recipe.ratings!.length})
              </h4>
              <div className="space-y-3">
                {recipe.ratings!.map((r) => (
                  <div key={r.id} className="bg-muted/40 rounded-xl p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold">{r.author_name || 'Anonymous'}</span>
                      <StarRow value={r.rating} size={11} />
                    </div>
                    {r.comment && <p className="text-xs text-muted-foreground leading-relaxed">{r.comment}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="h-4" />
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Create / Edit form ───────────────────────────────────────────────────────

const COURSE_OPTIONS = ['Breakfast', 'Indian Breakfast', 'South Indian Breakfast', 'Lunch', 'Main Course', 'Dinner', 'Snack', 'Dessert', 'Side Dish'];
const DIET_OPTIONS = ['Vegetarian', 'Non Vegeterian', 'Vegan', 'Eggetarian', 'Gluten Free', 'High Protein Vegetarian', 'Diabetic Friendly'];
const EMOJI_OPTIONS = ['🍲', '🥘', '🍛', '🥗', '🫓', '🥞', '🍱', '🍜', '🥙', '🍚', '🍝', '🥣', '🧆', '🫔', '🍤', '🍰', '🧁', '🍮'];

function CreateRecipeSheet({ onClose, onCreated, recipe }: {
  onClose: () => void;
  onCreated: () => void;
  recipe?: CommunityRecipe;
}) {
  const { toast } = useToast();
  const { data: profile } = useGetProfile();
  const currency = currencyForCountry(profileCountry(profile));
  const [saving, setSaving] = useState(false);
  const isEdit = !!recipe;
  const [form, setForm] = useState<{
    title: string; description: string; course: string; diet: string;
    emoji: string; ingredients: string[]; steps: string[]; social_link: string;
    is_public: boolean; cost: string;
  }>({
    title: recipe?.title ?? '',
    description: recipe?.description ?? '',
    course: recipe?.course ?? 'Main Course',
    diet: recipe?.diet ?? 'Vegetarian',
    emoji: recipe?.emoji ?? '🍲',
    ingredients: recipe?.ingredients?.length ? [...recipe.ingredients] : [''],
    steps: recipe?.steps?.length ? [...recipe.steps] : [''],
    social_link: recipe?.social_link ?? '',
    is_public: recipe?.is_public ?? true,
    cost: recipe?.cost != null ? String(recipe.cost) : '',
  });
  const [categories, setCategories] = useState<string[]>(sanitizeCategories(recipe?.categories));
  const [measureBasis, setMeasureBasis] = useState<MeasureBasis>(
    sanitizeMeasureBasis(recipe?.measure_basis) === 'per_serving'
      ? 'per_100g'
      : sanitizeMeasureBasis(recipe?.measure_basis),
  );
  const isStaple = isStapleCategory(categories);
  const toggleCategory = (c: string) =>
    setCategories(prev => (prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]));

  const set = (key: string, val: unknown) => setForm(f => ({ ...f, [key]: val }));
  const updateList = (key: 'ingredients' | 'steps', idx: number, val: string) => {
    const arr = [...form[key]];
    arr[idx] = val;
    set(key, arr);
  };
  const addRow = (key: 'ingredients' | 'steps') => set(key, [...form[key], '']);
  const removeRow = (key: 'ingredients' | 'steps', idx: number) => {
    const arr = [...form[key]];
    arr.splice(idx, 1);
    set(key, arr.length ? arr : ['']);
  };

  const save = async () => {
    if (!form.title.trim()) { toast({ title: 'Recipe name is required', variant: 'destructive' }); return; }
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const name = session?.user?.user_metadata?.['full_name'] ?? session?.user?.email ?? 'User';
      const trimmedCost = form.cost.trim();
      const costNum = trimmedCost === '' ? null : Number(trimmedCost);
      const body = JSON.stringify({
        ...form,
        author_name: name,
        ingredients: form.ingredients.filter(i => i.trim()),
        steps: form.steps.filter(s => s.trim()),
        social_link: form.social_link.trim() || null,
        cost: costNum != null && Number.isFinite(costNum) ? costNum : null,
        categories,
        measure_basis: isStaple ? measureBasis : 'per_serving',
      });
      if (isEdit) {
        await apiFetch(`/api/community/recipes/${recipe!.id}`, { method: 'PUT', body });
        toast({ title: 'Recipe updated' });
      } else {
        await apiFetch('/api/community/recipes', { method: 'POST', body });
        toast({ title: form.is_public ? '🎉 Recipe shared with the community!' : 'Recipe saved privately!' });
      }
      onCreated();
      onClose();
    } catch (e) {
      toast({ title: (e as Error).message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[390px] h-[90vh] p-0 overflow-hidden flex flex-col rounded-t-[24px]">
        <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-border flex-shrink-0">
          <DialogTitle className="text-lg font-bold">Create Recipe</DialogTitle>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={20} /></button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-5">
          {/* Emoji picker */}
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-2 block">Pick an Emoji</label>
            <div className="flex flex-wrap gap-2">
              {EMOJI_OPTIONS.map(e => (
                <button key={e} onClick={() => set('emoji', e)}
                  className={`text-2xl w-10 h-10 rounded-xl flex items-center justify-center transition-all ${form.emoji === e ? 'bg-secondary/20 ring-2 ring-secondary' : 'bg-muted/50 hover:bg-muted'}`}>
                  {e}
                </button>
              ))}
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Recipe Name *</label>
            <Input value={form.title} onChange={e => set('title', e.target.value)}
              placeholder="e.g. Maa ki Dal Tadka" className="rounded-xl h-11" />
          </div>

          {/* Description */}
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Description</label>
            <Textarea value={form.description} onChange={e => set('description', e.target.value)}
              placeholder="What makes this recipe special?" className="rounded-xl text-sm min-h-[70px] resize-none" />
          </div>

          {/* Course + Diet */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Course</label>
              <select value={form.course} onChange={e => set('course', e.target.value)}
                className="w-full h-11 rounded-xl border border-input bg-background px-3 text-sm font-medium">
                {COURSE_OPTIONS.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Diet</label>
              <select value={form.diet} onChange={e => set('diet', e.target.value)}
                className="w-full h-11 rounded-xl border border-input bg-background px-3 text-sm font-medium">
                {DIET_OPTIONS.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>

          {/* Categories (multi-select) */}
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-2 block">
              Categories <span className="font-normal">— pick all that apply</span>
            </label>
            <CategoryPicker selected={categories} onToggle={toggleCategory} />
            {isStaple && (
              <div className="mt-3 bg-amber-50 border border-amber-200 rounded-2xl p-3 space-y-2">
                <p className="text-[11px] font-semibold text-amber-800">
                  Kitchen staple — measured by quantity, not servings
                </p>
                <MeasureBasisSelector value={measureBasis} onChange={setMeasureBasis} />
              </div>
            )}
          </div>

          {/* Ingredients */}
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Ingredients</label>
            <div className="space-y-2">
              {form.ingredients.map((ing, i) => (
                <div key={i} className="flex gap-2">
                  <Input value={ing} onChange={e => updateList('ingredients', i, e.target.value)}
                    placeholder={`e.g. 1 cup dal`} className="rounded-xl h-9 text-sm flex-1" />
                  {form.ingredients.length > 1 && (
                    <button onClick={() => removeRow('ingredients', i)} className="text-muted-foreground hover:text-destructive flex-shrink-0">
                      <X size={16} />
                    </button>
                  )}
                </div>
              ))}
              <button onClick={() => addRow('ingredients')}
                className="text-xs text-secondary font-semibold flex items-center gap-1 hover:underline">
                <Plus size={12} /> Add ingredient
              </button>
            </div>
          </div>

          {/* Steps */}
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Steps</label>
            <div className="space-y-2">
              {form.steps.map((step, i) => (
                <div key={i} className="flex gap-2">
                  <div className="flex-shrink-0 w-5 h-9 flex items-center justify-center font-bold text-secondary text-xs">{i + 1}.</div>
                  <Textarea value={step} onChange={e => updateList('steps', i, e.target.value)}
                    placeholder={`Step ${i + 1}...`} className="rounded-xl text-sm min-h-[52px] resize-none flex-1" />
                  {form.steps.length > 1 && (
                    <button onClick={() => removeRow('steps', i)} className="text-muted-foreground hover:text-destructive flex-shrink-0 mt-1.5">
                      <X size={16} />
                    </button>
                  )}
                </div>
              ))}
              <button onClick={() => addRow('steps')}
                className="text-xs text-secondary font-semibold flex items-center gap-1 hover:underline">
                <Plus size={12} /> Add step
              </button>
            </div>
          </div>

          {/* Cost — per serving for dishes, per batch for staples */}
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">
              {isStaple ? 'Cost per batch' : 'Cost per serving'} ({currency.symbol.trim()}, optional)
            </label>
            <Input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={form.cost}
              onChange={e => set('cost', e.target.value)}
              placeholder={`e.g. ${currency.code === 'AED' ? '4' : currency.code === 'USD' ? '2' : '35'}`}
              className="rounded-xl h-11 text-sm"
            />
            <p className="text-[10px] text-muted-foreground mt-1">
              In {currency.symbol.trim()}. Used by the planner instead of estimating from prices.
            </p>
          </div>

          {/* Social link */}
          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Social Media / Recipe Link (optional)</label>
            <div className="relative">
              <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
              <Input value={form.social_link} onChange={e => set('social_link', e.target.value)}
                placeholder="YouTube, Instagram, blog URL…" className="rounded-xl h-11 pl-9 text-sm" />
            </div>
            <p className="text-[10px] text-muted-foreground mt-1">Others can click this to watch you make the recipe</p>
          </div>

          {/* Visibility */}
          <div className="flex items-center justify-between bg-muted/50 rounded-2xl px-4 py-3">
            <div className="flex items-center gap-2.5">
              {form.is_public ? <Globe size={16} className="text-secondary" /> : <Lock size={16} className="text-muted-foreground" />}
              <div>
                <p className="text-sm font-semibold">{form.is_public ? 'Share with community' : 'Keep private'}</p>
                <p className="text-[10px] text-muted-foreground">{form.is_public ? 'Everyone can see and rate this' : 'Only visible to you'}</p>
              </div>
            </div>
            <button
              onClick={() => set('is_public', !form.is_public)}
              className={`relative w-12 h-6 rounded-full transition-colors ${form.is_public ? 'bg-secondary' : 'bg-muted-foreground/30'}`}
            >
              <span className={`absolute top-0.5 w-5 h-5 bg-card rounded-full shadow transition-transform ${form.is_public ? 'translate-x-6' : 'translate-x-0.5'}`} />
            </button>
          </div>

          <div className="h-4" />
        </div>

        <div className="px-5 pb-5 pt-3 border-t border-border flex-shrink-0">
          <Button onClick={save} disabled={saving} className="w-full h-12 rounded-2xl bg-secondary hover:bg-secondary/90 text-white font-bold text-base">
            {saving ? <Loader2 size={18} className="animate-spin mr-2" /> : <Check size={18} className="mr-2" />}
            {form.is_public ? 'Share Recipe' : 'Save Recipe'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Favourite recipe card (from the built-in recipe DB) ──────────────────────

function FavouriteRecipeCard({ recipe, onPress, onUseForPlanner, plannerLabel, onRemove }: { recipe: Recipe; onPress: () => void; onUseForPlanner?: () => void; plannerLabel?: string; onRemove?: () => void }) {
  return (
    <Card
      className="rounded-2xl border-border shadow-card cursor-pointer hover:border-secondary/40 transition-all duration-150 active:scale-[0.98]"
      onClick={onPress}
    >
      <CardContent className="p-4">
        <div className="flex gap-3">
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
            <div className="flex items-start justify-between gap-1 mb-1">
              <h3 className="font-bold text-sm leading-tight line-clamp-1 flex-1">{recipe.name}</h3>
              {onRemove ? (
                <button
                  onClick={(e) => { e.stopPropagation(); onRemove(); }}
                  className="flex-shrink-0 mt-0.5 p-0.5 text-rose-400 hover:text-rose-500"
                  aria-label="Remove from favourites"
                >
                  <Heart size={14} className="fill-rose-400" />
                </button>
              ) : (
                <Heart size={13} className="text-rose-400 fill-rose-400 flex-shrink-0 mt-0.5" />
              )}
            </div>
            <p className="text-[10px] text-muted-foreground mb-1.5">
              {recipe.course}{Array.isArray(recipe.diet_types) && recipe.diet_types[0] ? ` · ${recipe.diet_types[0]}` : ''}
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              {(recipe as unknown as { kcal?: number }).kcal && (
                <Badge className="text-[9px] px-1.5 py-0 bg-orange-50 text-orange-600 border-0 rounded-full">
                  🔥 {(recipe as unknown as { kcal: number }).kcal} kcal
                </Badge>
              )}
              {Array.isArray(recipe.diet_types) && recipe.diet_types.map((d: string) => (
                <Badge key={d} className="text-[9px] px-1.5 py-0 bg-green-50 text-green-700 border-0 rounded-full">{d}</Badge>
              ))}
            </div>
          </div>
        </div>
        {(recipe as unknown as { description?: string }).description && (
          <p className="text-xs text-muted-foreground mt-2 line-clamp-2">
            {(recipe as unknown as { description: string }).description}
          </p>
        )}
        {onUseForPlanner && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onUseForPlanner(); }}
            className="mt-2 w-full flex items-center justify-center gap-1.5 h-8 rounded-lg bg-secondary text-white text-xs font-semibold hover:bg-secondary/90"
          >
            <CalendarCheck size={13} /> Use for {plannerLabel ?? 'planner'}
          </button>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Favourite recipe detail ───────────────────────────────────────────────────

function FavouriteRecipeDetail({ recipe, onClose, onRemove }: { recipe: Recipe; onClose: () => void; onRemove?: () => void }) {
  const r = recipe as unknown as {
    emoji?: string; name: string; course?: string; diet_types?: string[];
    kcal?: number; description?: string;
    ingredients?: string[]; steps?: string[];
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-screen max-w-none h-[100dvh] max-h-none p-0 overflow-hidden flex flex-col rounded-none border-0 lg:max-w-[480px] lg:h-[92vh] lg:rounded-[24px] [&>button]:hidden">
        {/* ── Full-bleed photo hero ─────────────────────────────────── */}
        <div className="relative h-[38vh] min-h-[240px] flex-shrink-0">
          <img
            src={recipeImage(r.name, r.course)}
            alt=""
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/30" />
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="absolute left-4 w-9 h-9 rounded-full bg-black/35 backdrop-blur flex items-center justify-center text-white shadow-sm active:scale-95"
            style={{ top: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
          >
            <ChevronDown size={20} />
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label="Remove from favourites"
              className="absolute right-4 w-9 h-9 rounded-full bg-black/35 backdrop-blur flex items-center justify-center text-white shadow-sm active:scale-95"
              style={{ top: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
            >
              <Heart size={16} className="fill-rose-400 text-rose-400" />
            </button>
          )}
          <div className="absolute bottom-4 left-5 right-5">
            <DialogTitle className="text-[26px] leading-tight font-bold text-white drop-shadow-md">
              {r.name}
            </DialogTitle>
            <p className="text-sm text-white/85 mt-1 drop-shadow">
              {r.course}{r.diet_types?.[0] ? ` · ${r.diet_types[0]}` : ''}
              {r.kcal ? ` · 🔥 ${r.kcal} kcal` : ''}
            </p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5 space-y-6">
          {r.description && (
            <p className="text-sm text-muted-foreground leading-relaxed">{r.description}</p>
          )}

          {r.ingredients && r.ingredients.length > 0 && (
            <div>
              <h4 className="font-bold text-sm mb-2 flex items-center gap-1.5">
                🥣 Ingredients <span className="text-xs font-normal text-muted-foreground">({r.ingredients.length})</span>
              </h4>
              <ul className="space-y-1.5">
                {r.ingredients.map((ing, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm">
                    <span className="text-rose-400 mt-0.5 flex-shrink-0">•</span>{ing}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {r.steps && r.steps.length > 0 && (
            <div>
              <h4 className="font-bold text-sm mb-2 flex items-center gap-1.5">📝 Steps</h4>
              <ol className="space-y-3">
                {r.steps.map((step, i) => (
                  <li key={i} className="flex gap-3 text-sm">
                    <span className="font-bold text-rose-400 flex-shrink-0 w-5">{i + 1}.</span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div className="h-4" />
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Imported (AI) recipe types & card ───────────────────────────────────────

interface ImportedRecipeRow {
  id: string;
  source_type: 'photo' | 'dish' | 'url' | 'text' | 'youtube';
  name: string;
  courses?: string[] | null;
  categories?: string[] | null;
  measure_basis?: string | null;
  servings: number | string;
  time_minutes: number;
  total_calories: number | string;
  total_protein: number | string | null;
  total_carbs: number | string | null;
  total_fat: number | string | null;
  total_fiber: number | string | null;
  total_sodium: number | string | null;
  total_grams: number | string | null;
  gl?: number | string | null;
  mood_score_100g?: number | null;
  mood_score_serving?: number | null;
  mood_antidep?: number | null;
  mood_serotonin?: number | null;
  mood_dopamine?: number | null;
  mood_matched_ratio?: number | null;
  total_cost: number | string | null;
  currency: string | null;
  is_favorite?: boolean;
  shared_community_recipe_id?: string | null;
  source_value?: string | null;
  created_at: string;
}

// New `categories` is canonical for the Community area; fall back to the legacy
// `courses` array so recipes saved before the migration still show tags.
function importedCategories(r: { categories?: string[] | null; courses?: string[] | null }): string[] {
  if (Array.isArray(r.categories) && r.categories.length > 0) return r.categories;
  return Array.isArray(r.courses) ? r.courses : [];
}

interface ImportedIngredient {
  name: string;
  display_qty: string | null;
  grams: number | string;
  cal_per_100g: number | string;
  protein_per_100g: number | string;
  carbs_per_100g: number | string | null;
  fat_per_100g: number | string | null;
  fiber_per_100g: number | string | null;
  sodium_per_100g: number | string | null;
  nutrition_source: 'openfoodfacts' | 'fallback_db' | 'ai_estimate' | 'unknown';
  cost: number | string | null;
  // Current Price Book row used to cost this ingredient (for edit prefill).
  pb_price?: number | null;
  pb_unit?: string | null;
  pb_currency?: string | null;
  pb_matched?: boolean;
}
interface ImportedStep { text: string; position: number }
interface ImportedRecipeDetail extends ImportedRecipeRow {
  ingredients: ImportedIngredient[];
  steps: ImportedStep[];
}

// Units the cost engine understands (mirrors PB_EDITABLE_UNITS on the server).
const PRICE_UNIT_OPTIONS = ['kg', 'g', 'l', 'ml', 'piece', 'bunch'] as const;
interface EditableIngredient {
  name: string;
  display_qty: string;
  grams: string;
  // Per-unit price in the viewer's currency + its unit. origPrice/origUnit are
  // the prefilled snapshot so we only push rows the user actually changed.
  price: string;
  unit: string;
  origPrice: string;
  origUnit: string;
}

function ImportedRecipeDetailDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: members } = useGetHouseholdMembers();
  const { data: profile } = useGetProfile();
  const primaryMember = members && members.length > 0 ? members[0] : undefined;
  // Viewer's display currency — used to prefill and save editable prices.
  const editCur = currencyForCountry(profileCountry(profile));
  const { data, isLoading } = useQuery<ImportedRecipeDetail>({
    queryKey: ['imported-recipe', id],
    queryFn: () => apiFetch<ImportedRecipeDetail>(`/api/imports/recipes/${id}`),
    refetchOnWindowFocus: false,
  });

  const { data: mood } = useMoodScore(id);

  const [moodCalcOpen, setMoodCalcOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editServings, setEditServings] = useState('1');
  const [editTime, setEditTime] = useState('0');
  const [editIngs, setEditIngs] = useState<EditableIngredient[]>([]);
  const [editSteps, setEditSteps] = useState<string[]>([]);
  const [editCategories, setEditCategories] = useState<string[]>([]);
  const [editMeasureBasis, setEditMeasureBasis] = useState<MeasureBasis>('per_100g');
  const toggleEditCategory = (c: string) =>
    setEditCategories(prev => (prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]));
  const editIsStaple = isStapleCategory(editCategories);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [favBusy, setFavBusy] = useState(false);

  const startEdit = () => {
    if (!data) return;
    setEditName(data.name);
    setEditServings(String(data.servings));
    setEditTime(String(data.time_minutes));
    setEditIngs(data.ingredients.map((i) => {
      // Prefill the per-unit price (converted to the viewer's currency) only when
      // the matched row uses a unit the cost engine can convert; otherwise leave
      // it blank so we don't show a misleading number.
      const costable =
        i.pb_matched &&
        i.pb_unit != null &&
        (PRICE_UNIT_OPTIONS as readonly string[]).includes(i.pb_unit);
      const priceStr =
        costable && i.pb_price != null
          ? String(Math.round(convertCurrency(Number(i.pb_price), i.pb_currency || 'INR', editCur.code) * 100) / 100)
          : '';
      const unitStr = costable && i.pb_unit ? i.pb_unit : 'kg';
      return {
        name: i.name,
        display_qty: i.display_qty ?? '',
        grams: String(typeof i.grams === 'number' ? i.grams : Number(i.grams) || 0),
        price: priceStr,
        unit: unitStr,
        origPrice: priceStr,
        origUnit: unitStr,
      };
    }));
    setEditSteps(data.steps.map((s) => s.text));
    setEditCategories(sanitizeCategories(importedCategories(data)));
    setEditMeasureBasis(
      sanitizeMeasureBasis(data.measure_basis) === 'per_serving'
        ? 'per_100g'
        : sanitizeMeasureBasis(data.measure_basis),
    );
    setEditing(true);
  };
  const saveEdit = async () => {
    setSaving(true);
    try {
      await apiFetch(`/api/imports/recipes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName,
          servings: Number(editServings) || 1,
          time_minutes: Number(editTime) || 0,
          ingredients: editIngs
            .filter((i) => i.name.trim())
            .map((i) => {
              const base = { name: i.name.trim(), display_qty: i.display_qty, grams: Number(i.grams) || 0 };
              // Only push a Price Book correction when the user actually changed
              // the price/unit and entered a valid non-negative number.
              const changed = i.price.trim() !== '' && (i.price !== i.origPrice || i.unit !== i.origUnit);
              const p = Number(i.price);
              if (changed && Number.isFinite(p) && p >= 0) {
                return { ...base, price: p, unit: i.unit, price_currency: editCur.code };
              }
              return base;
            }),
          steps: editSteps.map((s) => s.trim()).filter(Boolean),
          categories: editCategories,
          measure_basis: editIsStaple ? editMeasureBasis : 'per_serving',
        }),
      });
      await qc.invalidateQueries({ queryKey: ['imported-recipe', id] });
      await qc.invalidateQueries({ queryKey: ['imported-recipes'] });
      toast({ title: 'Recipe updated' });
      setEditing(false);
    } catch (e) {
      toast({ title: (e as Error).message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };
  const doShare = async () => {
    if (!data) return;
    if (data.shared_community_recipe_id) {
      toast({ title: 'Already shared to Community' });
      return;
    }
    setSharing(true);
    try {
      await apiFetch(`/api/imports/recipes/${id}/share`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: ['imported-recipe', id] });
      await qc.invalidateQueries({ queryKey: ['imported-recipes'] });
      await qc.invalidateQueries({ queryKey: ['community-recipes'] });
      toast({ title: 'Shared to Community 🎉' });
    } catch (e) {
      toast({ title: (e as Error).message, variant: 'destructive' });
    } finally {
      setSharing(false);
    }
  };
  const toggleFav = async () => {
    if (!data) return;
    setFavBusy(true);
    try {
      await apiFetch(`/api/imports/recipes/${id}/favorite`, {
        method: 'PATCH',
        body: JSON.stringify({ is_favorite: !data.is_favorite }),
      });
      await qc.invalidateQueries({ queryKey: ['imported-recipe', id] });
      await qc.invalidateQueries({ queryKey: ['imported-recipes'] });
    } catch (e) {
      toast({ title: (e as Error).message, variant: 'destructive' });
    } finally {
      setFavBusy(false);
    }
  };
  const num = (v: unknown): number => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const sourceBadge = (s: ImportedIngredient['nutrition_source']): { label: string; cls: string } => {
    switch (s) {
      case 'openfoodfacts': return { label: 'OFF',      cls: 'bg-emerald-50 text-emerald-700' };
      case 'fallback_db':   return { label: 'Fallback', cls: 'bg-blue-50 text-blue-700' };
      case 'ai_estimate':   return { label: 'AI',       cls: 'bg-purple-50 text-purple-700' };
      default:              return { label: '—',        cls: 'bg-muted text-muted-foreground' };
    }
  };
  // Stored cost is in the recipe's own currency (INR for AI imports). Convert
  // into the viewer's local currency so a UAE user sees AED, not ₹.
  const cur = data?.currency || 'INR';
  const userCur = currencyForCountry(profileCountry(profile));
  const sym = userCur.symbol;
  const toUserCost = (v: number) => convertCurrency(v, cur, userCur.code);
  const servings = num(data?.servings) || 1;

  // Old rows were saved before we persisted macro totals; recompute from
  // ingredients when the stored totals are missing or zero.
  const computed = (() => {
    let g = 0, kcal = 0, p = 0, c = 0, f = 0, fib = 0, sod = 0, cost = 0, costed = false;
    for (const ing of data?.ingredients ?? []) {
      const grams = num(ing.grams);
      g    += grams;
      kcal += (num(ing.cal_per_100g)     * grams) / 100;
      p    += (num(ing.protein_per_100g) * grams) / 100;
      c    += (num(ing.carbs_per_100g)   * grams) / 100;
      f    += (num(ing.fat_per_100g)     * grams) / 100;
      fib  += (num(ing.fiber_per_100g)   * grams) / 100;
      sod  += (num(ing.sodium_per_100g)  * grams) / 100;
      if (ing.cost != null) { cost += num(ing.cost); costed = true; }
    }
    return { g, kcal, p, c, f, fib, sod, cost: costed ? cost : null };
  })();
  const pick = (stored: unknown, fallback: number): number => {
    const s = num(stored);
    return s > 0 ? s : fallback;
  };
  const totalCal     = pick(data?.total_calories, computed.kcal);
  const totalProtein = pick(data?.total_protein,  computed.p);
  const totalCarbs   = pick(data?.total_carbs,    computed.c);
  const totalFat     = pick(data?.total_fat,      computed.f);
  const totalFiber   = pick(data?.total_fiber,    computed.fib);
  const totalSodium  = pick(data?.total_sodium,   computed.sod);
  const totalGrams   = pick(data?.total_grams,    computed.g);
  const totalCost    = data?.total_cost != null && num(data.total_cost) > 0
    ? num(data.total_cost) : computed.cost;
  const cal100g  = totalGrams > 0 ? Math.round((totalCal / totalGrams) * 100) : 0;
  const cost100g = totalGrams > 0 && totalCost != null
    ? (totalCost / totalGrams) * 100 : null;
  // Kitchen staples are measured by quantity (per 100g / per tbsp), not servings.
  const detailStaple = isStapleCategory(importedCategories(data ?? {}));
  const detailBasisGrams = data?.measure_basis === 'per_tbsp' ? GRAMS_PER_TBSP : 100;
  const detailUnit = data?.measure_basis === 'per_tbsp' ? 'tbsp' : '100g';
  const perUnit = (v: number) => (totalGrams > 0 ? (v * detailBasisGrams) / totalGrams : 0);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[390px] h-[88vh] p-0 overflow-hidden flex flex-col rounded-t-[24px]">
        {isLoading || !data ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className="animate-spin text-secondary" />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto overscroll-contain">
            <div className="px-5 pt-5 pb-3 border-b border-border">
              {/* pr-9 keeps the title clear of the dialog's absolute
                  close-X (right-4 top-4); the favourite button is
                  placed to the LEFT of the close-X so they no longer
                  collide. */}
              <DialogTitle className="text-lg font-bold leading-tight flex items-start gap-2 pr-9">
                <Sparkles size={16} className="text-secondary mt-0.5 shrink-0" />
                {editing ? (
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="flex-1 border-b border-border bg-transparent text-base font-bold outline-none focus:border-secondary"
                  />
                ) : (
                  <span className="flex-1">{data.name}</span>
                )}
                <button
                  onClick={toggleFav}
                  disabled={favBusy}
                  className="text-rose-400 hover:text-rose-500 disabled:opacity-40 shrink-0"
                  aria-label="Favourite"
                >
                  <Heart size={18} className={data.is_favorite ? 'fill-rose-400' : ''} />
                </button>
              </DialogTitle>
              {editing ? (
                <div className="flex items-center gap-2 mt-2 text-[11px]">
                  <label className="flex items-center gap-1">
                    <span className="text-muted-foreground">Servings</span>
                    <input
                      type="number" min={1} value={editServings}
                      onChange={(e) => setEditServings(e.target.value)}
                      className="w-12 border-b border-border bg-transparent tabular-nums outline-none focus:border-secondary text-center"
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    <span className="text-muted-foreground">Time (min)</span>
                    <input
                      type="number" min={0} value={editTime}
                      onChange={(e) => setEditTime(e.target.value)}
                      className="w-14 border-b border-border bg-transparent tabular-nums outline-none focus:border-secondary text-center"
                    />
                  </label>
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground mt-1">
                  {detailStaple ? 'Batch' : `${data.servings} servings`} · ~{data.time_minutes} min · {data.ingredients.length} ingredients
                </p>
              )}
              {/* Category tags — a recipe can belong to several. */}
              {editing ? (
                <div className="mt-2">
                  <p className="text-[10px] font-semibold text-muted-foreground mb-1">Categories (pick all that apply)</p>
                  <div className="max-h-44 overflow-y-auto overscroll-contain -mx-1 px-1">
                    <CategoryPicker selected={editCategories} onToggle={toggleEditCategory} />
                  </div>
                  {editIsStaple && (
                    <div className="mt-2 bg-amber-50 border border-amber-200 rounded-2xl p-3 space-y-2">
                      <p className="text-[10px] font-semibold text-amber-800">
                        Kitchen staple — measured by quantity, not servings
                      </p>
                      <MeasureBasisSelector value={editMeasureBasis} onChange={setEditMeasureBasis} />
                    </div>
                  )}
                </div>
              ) : importedCategories(data).length > 0 ? (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {importedCategories(data).map(c => (
                    <span key={c} className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-secondary/10 text-secondary">
                      {c}
                    </span>
                  ))}
                </div>
              ) : null}
              <div className="flex gap-2 mt-2">
                {editing ? (
                  <>
                    <Button size="sm" onClick={saveEdit} disabled={saving} className="h-7 text-xs gap-1">
                      {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                      Save changes
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={saving} className="h-7 text-xs">
                      Cancel
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="outline" onClick={startEdit} className="h-7 text-xs gap-1">
                      <Pencil size={12} /> Edit
                    </Button>
                    <Button
                      size="sm" onClick={doShare} disabled={sharing || !!data.shared_community_recipe_id}
                      className="h-7 text-xs gap-1"
                    >
                      {sharing ? <Loader2 size={12} className="animate-spin" /> : <Share2 size={12} />}
                      {data.shared_community_recipe_id ? 'Shared' : 'Share to Community'}
                    </Button>
                  </>
                )}
              </div>
              {detailStaple ? (
                <>
                  <div className="grid grid-cols-3 gap-1 mt-3 text-center">
                    <div><div className="text-[9px] text-muted-foreground">Cal/{detailUnit}</div><div className="text-sm font-bold tabular-nums">{Math.round(perUnit(totalCal))}</div></div>
                    <div><div className="text-[9px] text-muted-foreground">Protein</div><div className="text-sm font-bold tabular-nums">{perUnit(totalProtein).toFixed(1)}g</div></div>
                    <div><div className="text-[9px] text-muted-foreground">Carbs</div><div className="text-sm font-bold tabular-nums">{perUnit(totalCarbs).toFixed(1)}g</div></div>
                    <div><div className="text-[9px] text-muted-foreground">Fat</div><div className="text-sm font-bold tabular-nums">{perUnit(totalFat).toFixed(1)}g</div></div>
                    <div><div className="text-[9px] text-muted-foreground">Fiber</div><div className="text-sm font-bold tabular-nums">{perUnit(totalFiber).toFixed(1)}g</div></div>
                    <div><div className="text-[9px] text-muted-foreground">Sodium</div><div className="text-sm font-bold tabular-nums">{Math.round(perUnit(totalSodium))}mg</div></div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-2">
                    <div className="bg-muted/40 rounded-lg py-1.5 text-center">
                      <div className="text-[9px] text-muted-foreground uppercase tracking-wider">Cal/{detailUnit}</div>
                      <div className="text-sm font-bold tabular-nums">{Math.round(perUnit(totalCal))}</div>
                    </div>
                    <div className="bg-muted/40 rounded-lg py-1.5 text-center">
                      <div className="text-[9px] text-muted-foreground uppercase tracking-wider">Cost/{detailUnit}</div>
                      <div className="text-sm font-bold tabular-nums">{totalCost != null ? `${sym}${toUserCost(perUnit(totalCost)).toFixed(1)}` : '—'}</div>
                    </div>
                    <div className="bg-muted/40 rounded-lg py-1.5 text-center">
                      <div className="text-[9px] text-muted-foreground uppercase tracking-wider">Cost/batch</div>
                      <div className="text-sm font-bold tabular-nums">{totalCost != null ? `${sym}${toUserCost(totalCost).toFixed(0)}` : '—'}</div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-1 mt-3 text-center">
                    <div><div className="text-[9px] text-muted-foreground">Cal/serv</div><div className="text-sm font-bold tabular-nums">{Math.round(totalCal / servings)}</div></div>
                    <div><div className="text-[9px] text-muted-foreground">Protein</div><div className="text-sm font-bold tabular-nums">{(totalProtein / servings).toFixed(0)}g</div></div>
                    <div><div className="text-[9px] text-muted-foreground">Carbs</div><div className="text-sm font-bold tabular-nums">{(totalCarbs / servings).toFixed(0)}g</div></div>
                    <div><div className="text-[9px] text-muted-foreground">Fat</div><div className="text-sm font-bold tabular-nums">{(totalFat / servings).toFixed(0)}g</div></div>
                    <div><div className="text-[9px] text-muted-foreground">Fiber</div><div className="text-sm font-bold tabular-nums">{(totalFiber / servings).toFixed(0)}g</div></div>
                    <div><div className="text-[9px] text-muted-foreground">Sodium</div><div className="text-sm font-bold tabular-nums">{Math.round(totalSodium / servings)}mg</div></div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-2">
                    <div className="bg-muted/40 rounded-lg py-1.5 text-center">
                      <div className="text-[9px] text-muted-foreground uppercase tracking-wider">Cal/100g</div>
                      <div className="text-sm font-bold tabular-nums">{cal100g}</div>
                    </div>
                    <div className="bg-muted/40 rounded-lg py-1.5 text-center">
                      <div className="text-[9px] text-muted-foreground uppercase tracking-wider">Cost/100g</div>
                      <div className="text-sm font-bold tabular-nums">{cost100g != null ? `${sym}${toUserCost(cost100g).toFixed(1)}` : '—'}</div>
                    </div>
                    <div className="bg-muted/40 rounded-lg py-1.5 text-center">
                      <div className="text-[9px] text-muted-foreground uppercase tracking-wider">Total</div>
                      <div className="text-sm font-bold tabular-nums">{totalCost != null ? `${sym}${toUserCost(totalCost).toFixed(0)}` : '—'}</div>
                    </div>
                  </div>
                </>
              )}
            </div>
            <div className="px-5 py-4 space-y-4">
              {(totalCal > 0 || mood) && (
                <HealthScoreCard
                  nutrition={totalCal > 0 ? {
                    cal: totalCal / servings,
                    protein: totalProtein / servings,
                    fiber: totalFiber / servings,
                    sodium: totalSodium / servings,
                    // Per-serving glycemic load. Prefer the accurate persisted GL
                    // (Σ carbs×GI computed server-side); fall back to carbs/2 for
                    // recipes imported before glycemic_load_migration.sql.
                    gl: data?.gl != null
                      ? num(data.gl) / servings
                      : (totalCarbs / servings) / 2,
                  } : null}
                  userProfile={primaryMember}
                  mood={mood ?? null}
                />
              )}
              <button
                onClick={() => setMoodCalcOpen(true)}
                className="w-full bg-[#E6E6FA] rounded-2xl shadow-sm border border-border/40 px-3 py-2.5 flex items-center gap-2 text-left active:scale-[0.98] transition-transform"
              >
                <span className="text-secondary text-base">🧮</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-xs leading-tight">Mood Score calculator</span>
                  <span className="block text-[10px] text-muted-foreground leading-tight">Tweak this recipe's ingredients live</span>
                </span>
                <ChevronRight size={14} className="text-muted-foreground flex-shrink-0" />
              </button>
              <section>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Ingredients</h3>
                  {editing && (
                    <button
                      onClick={() => setEditIngs((p) => [...p, { name: '', display_qty: '', grams: '0', price: '', unit: 'kg', origPrice: '', origUnit: 'kg' }])}
                      className="text-[10px] text-secondary inline-flex items-center gap-0.5"
                    >
                      <Plus size={11} /> Add
                    </button>
                  )}
                </div>
                {editing ? (
                  <div className="space-y-2">
                    <p className="text-[10px] text-muted-foreground">
                      Fix a price below and it's saved to your Price Book — every recipe using that ingredient updates too.
                    </p>
                    {editIngs.map((ing, i) => (
                      <div key={i} className="rounded-lg border border-border p-2 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-xs">
                          <input
                            value={ing.name}
                            onChange={(e) => setEditIngs((p) => p.map((x, k) => k === i ? { ...x, name: e.target.value } : x))}
                            placeholder="Ingredient"
                            className="flex-1 min-w-0 border border-border rounded px-2 py-1 bg-background outline-none focus:border-secondary"
                          />
                          <button
                            onClick={() => setEditIngs((p) => p.filter((_, k) => k !== i))}
                            className="text-muted-foreground hover:text-destructive p-0.5"
                            aria-label="Remove"
                          >
                            <X size={12} />
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs">
                          <input
                            value={ing.display_qty}
                            onChange={(e) => setEditIngs((p) => p.map((x, k) => k === i ? { ...x, display_qty: e.target.value } : x))}
                            placeholder="qty"
                            className="w-14 border border-border rounded px-1.5 py-1 bg-background outline-none focus:border-secondary"
                          />
                          <input
                            type="number" min={0}
                            value={ing.grams}
                            onChange={(e) => setEditIngs((p) => p.map((x, k) => k === i ? { ...x, grams: e.target.value } : x))}
                            placeholder="g"
                            className="w-12 border border-border rounded px-1.5 py-1 bg-background tabular-nums outline-none focus:border-secondary text-right"
                          />
                          <div className="flex items-center gap-1 flex-1 min-w-0">
                            <span className="text-[10px] text-muted-foreground shrink-0">{editCur.symbol.trim()}</span>
                            <input
                              type="number" min={0} step="any"
                              value={ing.price}
                              onChange={(e) => setEditIngs((p) => p.map((x, k) => k === i ? { ...x, price: e.target.value } : x))}
                              placeholder="price"
                              className="w-full min-w-0 border border-border rounded px-1.5 py-1 bg-background tabular-nums outline-none focus:border-secondary text-right"
                            />
                            <span className="text-[10px] text-muted-foreground shrink-0">/</span>
                            <select
                              value={ing.unit}
                              onChange={(e) => setEditIngs((p) => p.map((x, k) => k === i ? { ...x, unit: e.target.value } : x))}
                              className="border border-border rounded px-1 py-1 bg-background outline-none focus:border-secondary shrink-0"
                            >
                              {PRICE_UNIT_OPTIONS.map((u) => (
                                <option key={u} value={u}>{u}</option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    ))}
                    {editIngs.length === 0 && (
                      <p className="text-[11px] text-muted-foreground italic">No ingredients — tap Add to create one.</p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1">
                    {data.ingredients.length === 0 && (
                      <p className="text-xs text-muted-foreground">No ingredient details saved.</p>
                    )}
                    {data.ingredients.map((ing, i) => {
                      const b = sourceBadge(ing.nutrition_source);
                      const cost = ing.cost == null ? null : num(ing.cost);
                      return (
                        <div key={i} className="flex items-center gap-2 text-xs bg-muted/30 rounded-lg px-2 py-1.5">
                          <span className="flex-1 truncate font-medium">{ing.name}</span>
                          <span className="text-muted-foreground tabular-nums">
                            {ing.display_qty || `${num(ing.grams).toFixed(0)}g`}
                          </span>
                          <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full ${b.cls}`}>{b.label}</span>
                          <span className="text-muted-foreground tabular-nums w-12 text-right">
                            {cost != null ? `${sym}${toUserCost(cost).toFixed(0)}` : '—'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
              <section>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Steps</h3>
                  {editing && (
                    <button
                      onClick={() => setEditSteps((p) => [...p, ''])}
                      className="text-[10px] text-secondary inline-flex items-center gap-0.5"
                    >
                      <Plus size={11} /> Add step
                    </button>
                  )}
                </div>
                {editing ? (
                  <ol className="space-y-1.5">
                    {editSteps.map((s, i) => (
                      <li key={i} className="flex gap-1.5 items-start text-xs">
                        <span className="font-bold pt-1.5">{i + 1}.</span>
                        <Textarea
                          value={s}
                          onChange={(e) => setEditSteps((p) => p.map((x, k) => k === i ? e.target.value : x))}
                          rows={2}
                          className="flex-1 min-h-0 text-xs"
                        />
                        <button
                          onClick={() => setEditSteps((p) => p.filter((_, k) => k !== i))}
                          className="text-muted-foreground hover:text-destructive p-0.5 mt-1"
                          aria-label="Remove"
                        >
                          <X size={12} />
                        </button>
                      </li>
                    ))}
                    {editSteps.length === 0 && (
                      <p className="text-[11px] text-muted-foreground italic">No steps — tap Add step.</p>
                    )}
                  </ol>
                ) : data.steps.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No steps saved.</p>
                ) : (
                  <ol className="space-y-1.5">
                    {data.steps.map((s, i) => (
                      <li key={i} className="text-xs flex gap-2">
                        <span className="font-bold shrink-0">{i + 1}.</span>
                        <span>{s.text}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
              {data.source_value && /^https?:\/\//i.test(data.source_value) ? (
                <p className="text-[10px] text-muted-foreground break-all">
                  Source:{' '}
                  <a
                    href={data.source_value}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-secondary underline inline-flex items-center gap-0.5"
                  >
                    {data.source_value}
                    <ExternalLink size={10} />
                  </a>
                </p>
              ) : data.source_value ? (
                <p className="text-[10px] text-muted-foreground break-all">
                  Source: {data.source_value}
                </p>
              ) : null}
            </div>
          </div>
        )}
      </DialogContent>

      <Sheet open={moodCalcOpen} onOpenChange={setMoodCalcOpen}>
        <SheetContent side="bottom" className="h-[100dvh] p-0 gap-0 flex flex-col">
          <SheetHeader className="px-5 pt-5 pb-3 border-b border-border text-left space-y-0.5">
            <SheetTitle className="flex items-center gap-2 text-base">
              <span className="text-secondary">🧮</span> Mood Score calculator
            </SheetTitle>
            <SheetDescription className="text-xs">
              Tweak {data?.name ?? 'this recipe'}'s ingredients live
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-4 py-4">
            <Suspense fallback={<p className="text-sm text-muted-foreground py-6 text-center">Loading calculator…</p>}>
              {moodCalcOpen && (
                <MoodScoreStudio
                  initialIngredients={(data?.ingredients ?? []).map(
                    (ing) => `${ing.name} ${ing.display_qty || `${num(ing.grams).toFixed(0)}g`}`.trim()
                  )}
                  initialServings={Number(data?.servings) || 4}
                />
              )}
            </Suspense>
          </div>
        </SheetContent>
      </Sheet>
    </Dialog>
  );
}

function ImportedRecipeCard({ r, onOpen, onDelete, onUseForPlanner, plannerLabel, onToggleFavorite, userProfile, basis = 'portion' }: { r: ImportedRecipeRow; onOpen: () => void; onDelete: () => void; onUseForPlanner?: () => void; plannerLabel?: string; onToggleFavorite?: () => void; userProfile?: UserProfileInput; basis?: ScoreBasis }) {
  const { data: profile } = useGetProfile();
  // Postgres `numeric` columns arrive as strings via PostgREST — coerce defensively.
  const num = (v: unknown): number => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const cal     = num(r.total_calories);
  const protein = num(r.total_protein);
  const grams   = num(r.total_grams);
  // Stored cost is in the recipe's own currency (INR for AI imports); convert
  // into the viewer's local currency so a UAE user sees AED, not ₹.
  const storedCurrency = r.currency || 'INR';
  const userCur = currencyForCountry(profileCountry(profile));
  const cost    = r.total_cost == null ? null : convertCurrency(num(r.total_cost), storedCurrency, userCur.code);
  const costSym = userCur.symbol;
  const servings = num(r.servings) || 1;
  const cal100g = grams > 0 ? Math.round((cal / grams) * 100) : 0;
  const perServing = Math.round(cal / servings);
  // Kitchen staples are measured by quantity (per 100g / per tbsp), not servings.
  const staple = isStapleCategory(importedCategories(r));
  const basisGrams = r.measure_basis === 'per_tbsp' ? GRAMS_PER_TBSP : 100;
  const unit = r.measure_basis === 'per_tbsp' ? 'tbsp' : '100g';
  const perUnit = (v: number) => (grams > 0 ? (v * basisGrams) / grams : 0);
  const sourceLabel: Record<ImportedRecipeRow['source_type'], string> = {
    photo: 'Photo', dish: 'Dish photo', url: 'Link', text: 'Text', youtube: 'YouTube',
  };
  return (
    <Card className="rounded-2xl overflow-hidden border-secondary/15 cursor-pointer active:scale-[0.98] transition-all duration-150" onClick={onOpen}>
      <CardContent className="p-3">
        <div className="flex items-start gap-2">
          <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0 shadow-sm">
            <img
              src={recipeImage(r.name, importedCategories(r)[0])}
              alt=""
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-sm leading-tight truncate flex items-center gap-1">
              {r.name}
              {!onToggleFavorite && r.is_favorite && <Heart size={11} className="text-rose-400 fill-rose-400 shrink-0" />}
              {r.shared_community_recipe_id && <Share2 size={10} className="text-secondary shrink-0" />}
              {(() => { const m = trustedMoodScore(r, basis); return m != null ? <MoodBadge score={m} basis={basis} /> : null; })()}
              {(() => { const h = healthOverall(nutritionFromTotals(r, 'portion'), userProfile); return h != null ? <HealthBadge score={h} basis="portion" /> : null; })()}
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              AI · {sourceLabel[r.source_type]} · {staple ? 'batch' : `${servings} serv`} · ~{r.time_minutes} min
            </div>
            {importedCategories(r).length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1">
                {importedCategories(r).map(c => (
                  <span key={c} className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-secondary/10 text-secondary">
                    {c}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            {onToggleFavorite && (
              <button
                onClick={(e) => { e.stopPropagation(); onToggleFavorite(); }}
                className="text-rose-400 hover:text-rose-500 p-1"
                aria-label={r.is_favorite ? 'Remove from favourites' : 'Add to favourites'}
              >
                <Heart size={14} className={r.is_favorite ? 'fill-rose-400' : ''} />
              </button>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); onDelete(); }}
              className="text-muted-foreground hover:text-destructive p-1"
              aria-label="Delete"
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
        {staple ? (
          <div className="grid grid-cols-4 gap-1 mt-3 text-center">
            <div><div className="text-[9px] text-muted-foreground">Cal/{unit}</div><div className="text-xs font-bold tabular-nums">{Math.round(perUnit(cal))}</div></div>
            <div><div className="text-[9px] text-muted-foreground">Protein</div><div className="text-xs font-bold tabular-nums">{perUnit(protein).toFixed(1)}g</div></div>
            <div><div className="text-[9px] text-muted-foreground">Cost/{unit}</div><div className="text-xs font-bold tabular-nums">{cost != null ? `${costSym}${perUnit(cost).toFixed(1)}` : '—'}</div></div>
            <div><div className="text-[9px] text-muted-foreground">Cost/batch</div><div className="text-xs font-bold tabular-nums">{cost != null ? `${costSym}${cost.toFixed(0)}` : '—'}</div></div>
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-1 mt-3 text-center">
            <div><div className="text-[9px] text-muted-foreground">Cal/serv</div><div className="text-xs font-bold tabular-nums">{perServing}</div></div>
            <div><div className="text-[9px] text-muted-foreground">Cal/100g</div><div className="text-xs font-bold tabular-nums">{cal100g}</div></div>
            <div><div className="text-[9px] text-muted-foreground">Protein</div><div className="text-xs font-bold tabular-nums">{protein.toFixed(0)}g</div></div>
            <div><div className="text-[9px] text-muted-foreground">Cost</div><div className="text-xs font-bold tabular-nums">{cost != null ? `${costSym}${cost.toFixed(0)}` : '—'}</div></div>
          </div>
        )}
        {onUseForPlanner && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onUseForPlanner(); }}
            className="mt-2 w-full flex items-center justify-center gap-1.5 h-8 rounded-lg bg-secondary text-white text-xs font-semibold hover:bg-secondary/90"
          >
            <CalendarCheck size={13} /> Use for {plannerLabel ?? 'planner'}
          </button>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Category filter bar (Community area only) ───────────────────────────────
// Group chips toggle the whole group (overlap any item in it); the expandable
// panel exposes individual category chips (overlap one). Drives all three tabs.
function CategoryFilterBar({ active, onToggleItem, onToggleGroup, onClear }: {
  active: string[];
  onToggleItem: (c: string) => void;
  onToggleGroup: (items: string[]) => void;
  onClear: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="mt-2">
      <div className="flex items-center gap-2">
        <div className="flex-1 flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {COMMUNITY_CATEGORIES.map(g => {
            const on = g.items.some(i => active.includes(i));
            return (
              <button
                key={g.key}
                type="button"
                onClick={() => onToggleGroup(g.items)}
                className={`shrink-0 pl-1 pr-2.5 py-1 rounded-full text-[11px] font-semibold border inline-flex items-center gap-1.5 transition-colors active:scale-95 ${
                  on
                    ? 'bg-secondary text-white border-secondary'
                    : 'bg-background text-muted-foreground border-input hover:bg-muted'
                }`}
              >
                <img
                  src={communityTagImage(g.label)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="w-5 h-5 rounded-full object-cover"
                />
                {g.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setExpanded(e => !e)}
          className="shrink-0 text-[11px] font-semibold text-secondary px-1"
        >
          {expanded ? 'Less' : 'More'}
        </button>
      </div>
      {active.length > 0 && (
        <div className="flex items-center justify-between mt-1 px-0.5">
          <span className="text-[10px] text-muted-foreground">
            {active.length} filter{active.length > 1 ? 's' : ''} active
          </span>
          <button type="button" onClick={onClear} className="text-[10px] font-semibold text-rose-500">
            Clear
          </button>
        </div>
      )}
      {expanded && (
        <div className="mt-2 space-y-2 border-t border-border pt-2">
          {COMMUNITY_CATEGORIES.map(g => (
            <div key={g.key}>
              <p className="text-[10px] font-semibold text-muted-foreground mb-1 flex items-center gap-1">
                <span>{g.emoji}</span> {g.label}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {g.items.map(item => {
                  const on = active.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => onToggleItem(item)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors ${
                        on
                          ? 'bg-secondary text-white border-secondary'
                          : 'bg-background text-foreground border-input hover:bg-muted'
                      }`}
                    >
                      {on && <Check size={9} className="inline mr-0.5 -mt-0.5" />}{item}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function Community() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const pendingPick = usePendingPlannerPick();
  const upsertMealPlan = useUpsertMealPlan();
  const useForPlanner = useCallback((name: string) => {
    if (!pendingPick) return;
    const key = pendingPick.mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
    upsertMealPlan.mutate(
      { data: { plan_date: pendingPick.date, [key]: name } },
      {
        onSuccess: () => {
          // Refresh planner data so the new slot, plus any kcal/cost
          // chips for community + imported recipes, render immediately on
          // navigation rather than after staleTime expires.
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
  const plannerLabel = pendingPick ? formatPickLabel(pendingPick) : undefined;
  const [userId, setUserId] = useState('');
  const [view, setView] = useState<'community' | 'mine' | 'favourites'>('community');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<'newest' | 'mood' | 'health'>('newest');
  const [scoreBasis, setScoreBasis] = useState<ScoreBasis>('100g');
  const [minMood, setMinMood] = useState(0);
  const [minHealth, setMinHealth] = useState(0);
  const { data: members } = useGetHouseholdMembers();
  const primaryMember = members && members.length > 0 ? members[0] : undefined;
  const [activeCats, setActiveCats] = useState<string[]>([]);
  const toggleFilterItem = (c: string) =>
    setActiveCats(p => (p.includes(c) ? p.filter(x => x !== c) : [...p, c]));
  const toggleFilterGroup = (items: string[]) =>
    setActiveCats(p => {
      const allOn = items.every(i => p.includes(i));
      return allOn ? p.filter(i => !items.includes(i)) : Array.from(new Set([...p, ...items]));
    });
  const clearFilters = () => setActiveCats([]);
  // A recipe matches the active filter when it has no filter, or its category
  // list overlaps any selected category.
  const matchCats = (cats: string[]) =>
    activeCats.length === 0 || cats.some(c => activeCats.includes(c));
  const [selectedRecipe, setSelectedRecipe] = useState<CommunityRecipe | null>(null);
  const [selectedFav, setSelectedFav] = useState<Recipe | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<CommunityRecipe | null>(null);
  const [openImportedId, setOpenImportedId] = useState<string | null>(null);

  // Deep-link: /app/community?recipe=<id> opens the imported recipe
  // dialog directly (used by the Home page's Recipe of the Day card).
  // We also switch to the "mine" tab so the dialog feels in-context,
  // and strip the param from the URL so back/forward navigation
  // doesn't keep re-triggering the dialog.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rid = params.get('recipe');
    if (rid) {
      setOpenImportedId(rid);
      setView('mine');
      params.delete('recipe');
      const qs = params.toString();
      const newUrl = window.location.pathname + (qs ? `?${qs}` : '');
      window.history.replaceState({}, '', newUrl);
    }
  }, []);

  // ── Favourites data ──────────────────────────────────────────────────────
  const { data: savedIds } = useGetSavedRecipes();
  const { data: allRecipes } = useGetRecipes({});
  const savedSet = useMemo(() => new Set(savedIds ?? []), [savedIds]);
  const favouriteRecipes = useMemo(
    () => (allRecipes ?? []).filter(r => savedSet.has(r.id)),
    [allRecipes, savedSet],
  );
  const unsaveRecipe = useUnsaveRecipe();
  // Un-favourite a master (built-in) recipe shown in the Favourites tab.
  const removeMasterFavourite = useCallback((recipeId: string) => {
    unsaveRecipe.mutate(
      { recipeId },
      {
        onSuccess: () => {
          void qc.invalidateQueries({ queryKey: ['/api/saved-recipes'] });
          toast({ title: 'Removed from favourites' });
        },
        onError: (e) => toast({ title: (e as Error).message, variant: 'destructive' }),
      },
    );
  }, [unsaveRecipe, qc, toast]);

  // ── Saved community recipes (favourites for user-shared community recipes) ──
  const { data: savedCommunity } = useQuery<CommunityRecipe[]>({
    queryKey: ['community-saved'],
    queryFn: () => apiFetch<CommunityRecipe[]>('/api/community/saved'),
    refetchOnWindowFocus: false,
  });
  const savedCommunitySet = useMemo(
    () => new Set((savedCommunity ?? []).map(r => r.id)),
    [savedCommunity],
  );
  const toggleCommunitySave = useCallback(async (recipe: CommunityRecipe) => {
    const isSaved = savedCommunitySet.has(recipe.id);
    try {
      await apiFetch(`/api/community/recipes/${recipe.id}/save`, {
        method: isSaved ? 'DELETE' : 'POST',
      });
      await qc.invalidateQueries({ queryKey: ['community-saved'] });
      toast({ title: isSaved ? 'Removed from favourites' : 'Added to favourites ❤️' });
    } catch (e) {
      toast({ title: (e as Error).message, variant: 'destructive' });
    }
  }, [savedCommunitySet, qc, toast]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUserId(session?.user?.id ?? '');
    });
  }, []);

  const { data: recipes, isLoading, error } = useQuery<CommunityRecipe[]>({
    queryKey: ['community-recipes', view, search, sortMode, scoreBasis, minMood],
    queryFn: () => {
      const params = new URLSearchParams();
      // On iOS, Community is hidden from nav but still reachable via the Home
      // "recipe of the day" link. Force own-recipes-only there so no other
      // user's content is ever shown on iOS (Apple Guideline 1.2).
      if (view === 'mine' || isIOS) params.set('mine', 'true');
      if (search) params.set('search', search);
      // Mood sort/filter is applied server-side (stored mood_* columns). Health
      // is personalized and never stored, so it is applied client-side below.
      // `moodBasis` tells the server which stored column to sort/filter on.
      if (sortMode === 'mood') params.set('sort', 'mood');
      if (sortMode === 'mood' || minMood > 0) params.set('moodBasis', scoreBasis);
      if (minMood > 0) params.set('minMood', String(minMood));
      return apiFetch<CommunityRecipe[]>(`/api/community/recipes?${params.toString()}`);
    },
    refetchOnWindowFocus: false,
  });

  // Canonical category list for a community recipe (falls back to legacy course).
  const communityCats = (r: CommunityRecipe): string[] =>
    Array.isArray(r.categories) && r.categories.length > 0
      ? r.categories
      : (r.course ? [r.course] : []);
  const visibleRecipes = useMemo(
    () => {
      // Server already applied mood sort/filter; layer the personalized health
      // sort/filter on top client-side. Recipes with no usable nutrition or no
      // profile get a null score: hidden when a health filter is active, sorted
      // last when sorting by health.
      const health = (r: CommunityRecipe) => healthOverall(nutritionFromTotals(r, 'portion'), primaryMember);
      let out = (recipes ?? []).filter(r => matchCats(communityCats(r)));
      if (minHealth > 0) out = out.filter(r => (health(r) ?? -1) >= minHealth);
      if (sortMode === 'health') {
        out = out.slice().sort((a, b) => {
          const ha = health(a), hb = health(b);
          if (ha == null && hb == null) return (b.created_at ?? '').localeCompare(a.created_at ?? '');
          if (ha == null) return 1;
          if (hb == null) return -1;
          if (hb !== ha) return hb - ha;
          return (b.created_at ?? '').localeCompare(a.created_at ?? '');
        });
      }
      return out;
    },
    [recipes, activeCats, minHealth, sortMode, scoreBasis, primaryMember],
  );

  const { data: detailRecipe, isLoading: loadingDetail } = useQuery<CommunityRecipe>({
    queryKey: ['community-recipe', selectedRecipe?.id],
    queryFn: () => apiFetch<CommunityRecipe>(`/api/community/recipes/${selectedRecipe!.id}`),
    enabled: !!selectedRecipe,
    refetchOnWindowFocus: false,
  });

  const deleteRecipe = useCallback(async (id: string) => {
    try {
      await apiFetch(`/api/community/recipes/${id}`, { method: 'DELETE' });
      toast({ title: 'Recipe deleted' });
      void qc.invalidateQueries({ queryKey: ['community-recipes'] });
      void qc.invalidateQueries({ queryKey: ['community-saved'] });
    } catch (e) {
      toast({ title: (e as Error).message, variant: 'destructive' });
    }
  }, [qc, toast]);

  // ── Imported (AI) recipes — needed by both My Recipes and Favourites tabs ──
  const { data: importedRecipes } = useQuery<ImportedRecipeRow[]>({
    queryKey: ['imported-recipes'],
    queryFn: () => apiFetch<ImportedRecipeRow[]>('/api/imports/recipes'),
    refetchOnWindowFocus: false,
  });
  const importedFavourites = useMemo(
    () => (importedRecipes ?? []).filter(r => r.is_favorite),
    [importedRecipes],
  );
  const searchLower = search.trim().toLowerCase();
  // Match on dish name OR meal type, so e.g. "lunch" surfaces every recipe
  // categorized as Lunch — not just dishes with "lunch" in the title.
  const matchImported = (r: ImportedRecipeRow) =>
    (r.name ?? '').toLowerCase().includes(searchLower) ||
    importedCategories(r).some(c => c.toLowerCase().includes(searchLower));
  const filteredImported = useMemo(
    () => {
      // Imported recipes are filtered/sorted CLIENT-SIDE (they share one query
      // with Favourites + planner). Reads stored mood_* columns, never recomputes.
      // Mirrors the server's trust gate: when mood mode is engaged, hide recipes
      // whose score is present but untrustworthy (matched_ratio < 0.70); null
      // scores stay (they sort last), matching the API's `.or(...is.null,...gte)`.
      const health = (r: ImportedRecipeRow) => healthOverall(nutritionFromTotals(r, 'portion'), primaryMember);
      const mood = (r: ImportedRecipeRow) => trustedMoodScore(r, scoreBasis);
      const moodEngaged = sortMode === 'mood' || minMood > 0;
      const out = (importedRecipes ?? []).filter(r => {
        if (!(!searchLower || matchImported(r)) || !matchCats(importedCategories(r))) return false;
        if (moodEngaged) {
          const raw = scoreBasis === 'portion' ? r.mood_score_serving : r.mood_score_100g;
          const hasScore = typeof raw === 'number' && Number.isFinite(raw);
          // Untrustworthy non-null score → hidden.
          if (hasScore && mood(r) == null) return false;
          if (minMood > 0 && (mood(r) ?? -1) < minMood) return false;
        }
        // Personalized health filter (null score → hidden when active).
        if (minHealth > 0 && (health(r) ?? -1) < minHealth) return false;
        return true;
      });
      if (sortMode === 'mood') {
        out.sort((a, b) => {
          const ma = mood(a), mb = mood(b);
          // Recipes without a trustworthy score sort last; tie-break newest first.
          if (ma == null && mb == null) {
            return (b.created_at ?? '').localeCompare(a.created_at ?? '');
          }
          if (ma == null) return 1;
          if (mb == null) return -1;
          if (mb !== ma) return mb - ma;
          return (b.created_at ?? '').localeCompare(a.created_at ?? '');
        });
      } else if (sortMode === 'health') {
        out.sort((a, b) => {
          const ha = health(a), hb = health(b);
          // Recipes without a usable health score sort last; tie-break newest first.
          if (ha == null && hb == null) {
            return (b.created_at ?? '').localeCompare(a.created_at ?? '');
          }
          if (ha == null) return 1;
          if (hb == null) return -1;
          if (hb !== ha) return hb - ha;
          return (b.created_at ?? '').localeCompare(a.created_at ?? '');
        });
      }
      return out;
    },
    [importedRecipes, searchLower, activeCats, minMood, minHealth, sortMode, scoreBasis, primaryMember],
  );
  // Layer the same mood/health sort + filter the other tabs use onto an already
  // search/category-filtered list. Mirrors `filteredImported`'s trust gate so the
  // global controls behave identically across every tab (incl. Favourites).
  const sortFilterScores = useCallback(
    <T extends { mood_score_100g?: number | null; mood_score_serving?: number | null; mood_matched_ratio?: number | null }>(
      list: T[],
      nutritionOf: (r: T) => NutritionInput | null,
      tieBreak: (a: T, b: T) => number,
    ): T[] => {
      const health = (r: T) => healthOverall(nutritionOf(r), primaryMember);
      const mood = (r: T) => trustedMoodScore(r, scoreBasis);
      const moodEngaged = sortMode === 'mood' || minMood > 0;
      const out = list.filter(r => {
        if (moodEngaged) {
          const raw = scoreBasis === 'portion' ? r.mood_score_serving : r.mood_score_100g;
          const hasScore = typeof raw === 'number' && Number.isFinite(raw);
          if (hasScore && mood(r) == null) return false;
          if (minMood > 0 && (mood(r) ?? -1) < minMood) return false;
        }
        if (minHealth > 0 && (health(r) ?? -1) < minHealth) return false;
        return true;
      });
      if (sortMode === 'mood') {
        out.sort((a, b) => {
          const ma = mood(a), mb = mood(b);
          if (ma == null && mb == null) return tieBreak(a, b);
          if (ma == null) return 1;
          if (mb == null) return -1;
          if (mb !== ma) return mb - ma;
          return tieBreak(a, b);
        });
      } else if (sortMode === 'health') {
        out.sort((a, b) => {
          const ha = health(a), hb = health(b);
          if (ha == null && hb == null) return tieBreak(a, b);
          if (ha == null) return 1;
          if (hb == null) return -1;
          if (hb !== ha) return hb - ha;
          return tieBreak(a, b);
        });
      }
      return out;
    },
    [sortMode, minMood, minHealth, scoreBasis, primaryMember],
  );
  const filteredImportedFavs = useMemo(
    () => sortFilterScores(
      importedFavourites.filter(
        r => (!searchLower || matchImported(r)) && matchCats(importedCategories(r)),
      ),
      r => nutritionFromTotals(r, scoreBasis),
      (a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''),
    ),
    [importedFavourites, searchLower, activeCats, sortFilterScores, scoreBasis],
  );
  const filteredFavRecipes = useMemo(
    () => sortFilterScores(
      (favouriteRecipes as (Recipe & { mood_score_100g?: number | null; mood_score_serving?: number | null; mood_matched_ratio?: number | null })[]).filter(r =>
        (!searchLower
          || (r.name ?? '').toLowerCase().includes(searchLower)
          || (r.course ?? '').toLowerCase().includes(searchLower))
        // Master recipes have no `categories`; fall back to their single `course`.
        && matchCats(r.course ? [r.course] : [])),
      r => nutritionFromServing((r as { nutrition?: ServingNutrition | null }).nutrition, scoreBasis),
      (a, b) => (a.name ?? '').localeCompare(b.name ?? ''),
    ),
    [favouriteRecipes, searchLower, activeCats, sortFilterScores, scoreBasis],
  );
  const filteredSavedCommunity = useMemo(
    () => sortFilterScores(
      (savedCommunity ?? []).filter(r =>
        (!searchLower
          || (r.title ?? '').toLowerCase().includes(searchLower)
          || (r.course ?? '').toLowerCase().includes(searchLower))
        && matchCats(communityCats(r))),
      r => nutritionFromTotals(r, scoreBasis),
      (a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''),
    ),
    [savedCommunity, searchLower, activeCats, sortFilterScores, scoreBasis],
  );

  const deleteImported = useCallback(async (id: string) => {
    try {
      await apiFetch(`/api/imports/recipes/${id}`, { method: 'DELETE' });
      toast({ title: 'Removed' });
      void qc.invalidateQueries({ queryKey: ['imported-recipes'] });
    } catch (e) {
      toast({ title: (e as Error).message, variant: 'destructive' });
    }
  }, [qc, toast]);

  // Toggle the favourite flag on an imported (AI) recipe from a list card.
  const toggleImportedFav = useCallback(async (r: ImportedRecipeRow) => {
    try {
      await apiFetch(`/api/imports/recipes/${r.id}/favorite`, {
        method: 'PATCH',
        body: JSON.stringify({ is_favorite: !r.is_favorite }),
      });
      await qc.invalidateQueries({ queryKey: ['imported-recipes'] });
      await qc.invalidateQueries({ queryKey: ['imported-recipe', r.id] });
      toast({ title: r.is_favorite ? 'Removed from favourites' : 'Added to favourites ❤️' });
    } catch (e) {
      toast({ title: (e as Error).message, variant: 'destructive' });
    }
  }, [qc, toast]);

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
      {/* Header */}
      <div className="bg-card/70 backdrop-blur-xl border-b border-border/40 px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-2 sticky top-0 z-20">
        <div className="flex items-center gap-2 mb-2">
          <Link href="/app/import">
            <a className="flex-1 flex items-center gap-2 rounded-2xl bg-gradient-to-r from-secondary/10 to-purple-50 border border-secondary/20 px-3 py-2 hover:shadow-sm transition-shadow">
              <div className="h-8 w-8 rounded-xl bg-secondary/15 text-secondary flex items-center justify-center flex-shrink-0">
                <Sparkles size={15} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-bold leading-tight">Import with AI</div>
                <div className="text-[10px] text-muted-foreground truncate">Photo, link, text or YouTube</div>
              </div>
              <ChevronLeft size={14} className="rotate-180 text-muted-foreground flex-shrink-0" />
            </a>
          </Link>
          <Button
            onClick={() => setShowCreate(true)}
            className="h-9 px-3 rounded-xl bg-secondary hover:bg-secondary/90 text-white font-semibold gap-1 flex-shrink-0"
          >
            <Plus size={16} /> Create
          </Button>
        </div>

        <div className="relative mb-2">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
          <Input value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search community recipes..."
            className="pl-10 h-10 rounded-full border-border bg-muted/50 focus-visible:ring-secondary text-sm" />
        </div>

        {/* Tab toggle */}
        <div className="flex bg-muted rounded-xl p-1">
          <button
            onClick={() => setView('community')}
            className={`flex-1 flex items-center justify-center gap-1 h-8 rounded-lg text-[11px] font-semibold transition-colors ${view === 'community' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}
          >
            <Users size={11} /> Community
            {(recipes?.length ?? 0) > 0 && (
              <span className={`text-[9px] font-bold px-1 py-0 rounded-full ${view === 'community' ? 'bg-secondary/20 text-secondary' : 'bg-muted-foreground/20 text-muted-foreground'}`}>
                {recipes?.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setView('mine')}
            className={`flex-1 flex items-center justify-center gap-1 h-8 rounded-lg text-[11px] font-semibold transition-colors ${view === 'mine' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}
          >
            <ChefHat size={11} /> My Recipes
            {(importedRecipes?.length ?? 0) > 0 && (
              <span className={`text-[9px] font-bold px-1 py-0 rounded-full ${view === 'mine' ? 'bg-secondary/20 text-secondary' : 'bg-muted-foreground/20 text-muted-foreground'}`}>
                {importedRecipes?.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setView('favourites')}
            className={`flex-1 flex items-center justify-center gap-1 h-8 rounded-lg text-[11px] font-semibold transition-colors ${view === 'favourites' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}
          >
            <Heart size={11} className={view === 'favourites' ? 'fill-rose-400 text-rose-400' : ''} />
            Favourites
            {(favouriteRecipes.length + importedFavourites.length + (savedCommunity?.length ?? 0)) > 0 && (
              <span className={`text-[9px] font-bold px-1 py-0 rounded-full ${view === 'favourites' ? 'bg-rose-100 text-rose-600' : 'bg-muted-foreground/20 text-muted-foreground'}`}>
                {favouriteRecipes.length + importedFavourites.length + (savedCommunity?.length ?? 0)}
              </span>
            )}
          </button>
        </div>

        {/* Category filter — drives all three tabs */}
        <CategoryFilterBar
          active={activeCats}
          onToggleItem={toggleFilterItem}
          onToggleGroup={toggleFilterGroup}
          onClear={clearFilters}
        />

        {/* Mood + health sort and filters */}
        <div className="mt-2 space-y-2">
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
            <Smile size={13} className="text-secondary shrink-0" />
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as 'newest' | 'mood' | 'health')}
              className="flex-1 text-xs rounded-lg border border-border bg-background px-2 py-1.5"
              aria-label="Sort recipes"
            >
              <option value="newest">Newest</option>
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

      {/* Content */}
      <div className="px-5 mt-4 space-y-3">
        {view === 'mine' && (
          <>
            {filteredImported.length > 0 && (
              <>
                <div className="flex items-center gap-2 pt-2">
                  <Sparkles size={12} className="text-secondary" />
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    AI-imported ({filteredImported.length})
                  </p>
                </div>
                {filteredImported.map(r => (
                  <ImportedRecipeCard
                    key={r.id}
                    r={r}
                    userProfile={primaryMember}
                    basis={scoreBasis}
                    onOpen={() => setOpenImportedId(r.id)}
                    onUseForPlanner={pendingPick ? () => useForPlanner(r.name) : undefined}
                    plannerLabel={plannerLabel}
                    onDelete={() => void deleteImported(r.id)}
                  />
                ))}
                <div className="border-t border-border my-2" />
              </>
            )}
          </>
        )}
        {view === 'favourites' ? (
          filteredFavRecipes.length === 0 && filteredImportedFavs.length === 0 && filteredSavedCommunity.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="text-5xl mb-4">❤️</div>
              <h3 className="font-bold text-base mb-2">No favourites yet</h3>
              <p className="text-sm text-muted-foreground mb-4">
                Tap the ❤️ on any recipe to save it here.
              </p>
            </div>
          ) : (
            <>
              {filteredImportedFavs.length > 0 && (
                <>
                  <div className="flex items-center gap-2 pt-1">
                    <Sparkles size={12} className="text-secondary" />
                    <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                      AI-imported ({filteredImportedFavs.length})
                    </p>
                  </div>
                  {filteredImportedFavs.map(r => (
                    <ImportedRecipeCard
                      key={r.id}
                      r={r}
                      userProfile={primaryMember}
                      basis={scoreBasis}
                      onOpen={() => setOpenImportedId(r.id)}
                      onDelete={() => void deleteImported(r.id)}
                      onToggleFavorite={() => void toggleImportedFav(r)}
                      onUseForPlanner={pendingPick ? () => useForPlanner(r.name) : undefined}
                      plannerLabel={plannerLabel}
                    />
                  ))}
                  {(filteredSavedCommunity.length > 0 || filteredFavRecipes.length > 0) && <div className="border-t border-border my-2" />}
                </>
              )}
              {filteredSavedCommunity.length > 0 && (
                <>
                  <div className="flex items-center gap-2 pt-1">
                    <Users size={12} className="text-secondary" />
                    <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                      Community ({filteredSavedCommunity.length})
                    </p>
                  </div>
                  {filteredSavedCommunity.map(recipe => (
                    <RecipeCard
                      key={recipe.id}
                      recipe={recipe}
                      userId={userId}
                      userProfile={primaryMember}
                      basis={scoreBasis}
                      onPress={() => setSelectedRecipe(recipe)}
                      onDelete={recipe.user_id === userId ? () => void deleteRecipe(recipe.id) : undefined}
                      onEdit={recipe.user_id === userId ? () => setEditingRecipe(recipe) : undefined}
                      isSaved={savedCommunitySet.has(recipe.id)}
                      onToggleSave={() => void toggleCommunitySave(recipe)}
                      onUseForPlanner={pendingPick ? () => useForPlanner(recipe.title) : undefined}
                      plannerLabel={plannerLabel}
                    />
                  ))}
                  {filteredFavRecipes.length > 0 && <div className="border-t border-border my-2" />}
                </>
              )}
              {filteredFavRecipes.length > 0 && (
                <>
                  <p className="text-xs text-muted-foreground font-medium px-1">
                    {filteredFavRecipes.length} saved recipe{filteredFavRecipes.length !== 1 ? 's' : ''}
                  </p>
                  {filteredFavRecipes.map(recipe => (
                    <FavouriteRecipeCard
                      key={recipe.id}
                      recipe={recipe}
                      onPress={() => setSelectedFav(recipe)}
                      onRemove={() => removeMasterFavourite(recipe.id)}
                      onUseForPlanner={pendingPick ? () => useForPlanner(recipe.name) : undefined}
                      plannerLabel={plannerLabel}
                    />
                  ))}
                </>
              )}
            </>
          )
        ) : error ? (
          <div className="text-center py-12">
            <p className="text-sm text-muted-foreground">Could not load recipes</p>
            <p className="text-xs text-destructive mt-1">{(error as Error).message}</p>
          </div>
        ) : isLoading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))
        ) : visibleRecipes.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="text-5xl mb-4">{activeCats.length > 0 ? '🔎' : view === 'mine' ? '👨‍🍳' : '🍽️'}</div>
            <h3 className="font-bold text-base mb-2">
              {activeCats.length > 0
                ? 'No recipes in these categories'
                : view === 'mine' ? 'No recipes yet' : 'No community recipes yet'}
            </h3>
            <p className="text-sm text-muted-foreground mb-4">
              {activeCats.length > 0
                ? 'Try clearing or changing the category filter.'
                : view === 'mine' ? 'Be the first to share a family recipe!' : 'Be the first to share a recipe with the community!'}
            </p>
            {activeCats.length > 0 ? (
              <Button onClick={clearFilters} variant="outline" className="rounded-xl font-semibold gap-1.5">
                Clear filters
              </Button>
            ) : (
              <Button onClick={() => setShowCreate(true)} className="rounded-xl bg-secondary hover:bg-secondary/90 text-white font-semibold gap-1.5">
                <Plus size={14} /> Create a Recipe
              </Button>
            )}
          </div>
        ) : (
          <div className="lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:gap-3 space-y-3 lg:space-y-0">
          {visibleRecipes.map(recipe => (
            <RecipeCard
              key={recipe.id}
              recipe={recipe}
              userId={userId}
              userProfile={primaryMember}
              basis={scoreBasis}
              onPress={() => setSelectedRecipe(recipe)}
              onDelete={recipe.user_id === userId ? () => void deleteRecipe(recipe.id) : undefined}
              onEdit={recipe.user_id === userId ? () => setEditingRecipe(recipe) : undefined}
              isSaved={savedCommunitySet.has(recipe.id)}
              onToggleSave={() => void toggleCommunitySave(recipe)}
              onUseForPlanner={pendingPick ? () => useForPlanner(recipe.title) : undefined}
              plannerLabel={plannerLabel}
            />
          ))}
          </div>
        )}
      </div>

      {/* Recipe detail */}
      {selectedRecipe && (
        loadingDetail ? (
          <Dialog open onOpenChange={(o) => !o && setSelectedRecipe(null)}>
            <DialogContent className="max-w-[390px] h-[88vh] flex items-center justify-center rounded-t-[24px]">
              <Loader2 size={32} className="animate-spin text-secondary" />
            </DialogContent>
          </Dialog>
        ) : detailRecipe ? (
          <RecipeDetailSheet
            recipe={detailRecipe}
            userId={userId}
            onClose={() => setSelectedRecipe(null)}
            onRated={() => void qc.invalidateQueries({ queryKey: ['community-recipes'] })}
            isSaved={savedCommunitySet.has(detailRecipe.id)}
            onToggleSave={() => void toggleCommunitySave(detailRecipe)}
          />
        ) : null
      )}

      {/* Favourite recipe detail */}
      {selectedFav && (
        <FavouriteRecipeDetail
          recipe={selectedFav}
          onClose={() => setSelectedFav(null)}
          onRemove={() => { removeMasterFavourite(selectedFav.id); setSelectedFav(null); }}
        />
      )}

      {/* Create form */}
      {showCreate && (
        <CreateRecipeSheet
          onClose={() => setShowCreate(false)}
          onCreated={() => void qc.invalidateQueries({ queryKey: ['community-recipes'] })}
        />
      )}

      {/* Edit form */}
      {editingRecipe && (
        <CreateRecipeSheet
          recipe={editingRecipe}
          onClose={() => setEditingRecipe(null)}
          onCreated={() => {
            void qc.invalidateQueries({ queryKey: ['community-recipes'] });
            void qc.invalidateQueries({ queryKey: ['community-recipe', editingRecipe.id] });
          }}
        />
      )}

      {/* Imported (AI) recipe detail */}
      {openImportedId && (
        <ImportedRecipeDetailDialog
          id={openImportedId}
          onClose={() => setOpenImportedId(null)}
        />
      )}
    </div>
  );
}
