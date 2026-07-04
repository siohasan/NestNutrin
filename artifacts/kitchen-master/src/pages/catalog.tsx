import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import {
  ChevronLeft,
  Search,
  Heart,
  Leaf,
  Drumstick,
  Flame,
  Sparkles,
  Utensils,
  IndianRupee,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { recipeImage } from '@/lib/foodImages';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useToast } from '@/hooks/use-toast';

// ── Types mirror the /api/catalog responses ─────────────────────────────────
interface CatalogMeal {
  id: number;
  category: string;
  grp: string | null;
  name: string;
  type: 'Veg' | 'Non-veg';
  region: string | null;
  meal_type: string | null;
  serving_g: number | null;
  kcal_serv: number | null;
  protein_serv: number | null;
  cost_per_serving: number | null;
  health_score: number | null;
  mood_score: number | null;
  mood_profile: string | null;
  gi: number | null;
  gl: number | null;
  diet_goal: string[];
}

interface CatalogIngredient {
  name: string;
  grams: number | null;
  cost: number | null;
  position: number;
}

interface CatalogMealDetail extends CatalogMeal {
  health_reason: string | null;
  mood_reason: string | null;
  calming: number | null;
  energizing: number | null;
  balanced: number | null;
  kcal_100: number | null;
  protein_100: number | null;
  carbs_100: number | null;
  fat_100: number | null;
  fibre_100: number | null;
  iron_100: number | null;
  calcium_100: number | null;
  carbs_serv: number | null;
  fat_serv: number | null;
  fibre_serv: number | null;
  iron_serv: number | null;
  calcium_serv: number | null;
  tip: string | null;
  method: string[];
  allergens: string[];
  goal_fit: number | null;
  ingredients: CatalogIngredient[];
}

interface CategoryInfo {
  name: string;
  count: number;
}
interface CategoriesResponse {
  total: number;
  categories: CategoryInfo[];
}

type DietFilter = 'All' | 'V' | 'N';
type SortKey = 'featured' | 'hs' | 'ms' | 'clo' | 'chi';

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'featured', label: 'Featured' },
  { value: 'hs', label: 'Health ↓' },
  { value: 'ms', label: 'Mood ↓' },
  { value: 'clo', label: 'Cost ↑' },
  { value: 'chi', label: 'Cost ↓' },
];

async function authedFetch(path: string, init?: RequestInit) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? '';
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res;
}

// 0–100 scores. Colours follow the Meal Explorer thresholds.
function scoreColor(v: number | null): string {
  if (v == null) return '#9ca3af';
  if (v >= 85) return '#2f855a';
  if (v >= 70) return '#7fae6b';
  if (v >= 55) return '#e8b53c';
  return '#d8694a';
}
function scoreLabel(v: number | null): string {
  if (v == null) return '—';
  if (v >= 85) return 'Excellent';
  if (v >= 70) return 'Good';
  if (v >= 55) return 'Fair';
  return 'Go easy';
}

function ScorePill({
  icon,
  value,
  title,
}: {
  icon: React.ReactNode;
  value: number | null;
  title: string;
}) {
  return (
    <span
      className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0"
      style={{ backgroundColor: scoreColor(value) }}
      title={title}
    >
      {icon}
      {value ?? '—'}
    </span>
  );
}

function money(v: number | null): string {
  if (v == null) return '—';
  return `₹${v.toFixed(v >= 100 ? 0 : 1)}`;
}

export default function Catalog() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [diet, setDiet] = useState<DietFilter>('All');
  const [sort, setSort] = useState<SortKey>('featured');
  const [openId, setOpenId] = useState<number | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ['catalog', 'categories'],
    queryFn: async () => {
      const res = await authedFetch('/api/catalog/categories');
      return (await res.json()) as CategoriesResponse;
    },
  });

  const mealsQuery = useQuery({
    queryKey: ['catalog', 'meals', category, diet, sort, search],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (category !== 'All') params.set('category', category);
      if (diet !== 'All') params.set('type', diet);
      if (sort !== 'featured') params.set('sort', sort);
      if (search.trim()) params.set('q', search.trim());
      const res = await authedFetch(`/api/catalog/meals?${params.toString()}`);
      return (await res.json()) as CatalogMeal[];
    },
  });

  const favouritesQuery = useQuery({
    queryKey: ['catalog', 'favourites'],
    queryFn: async () => {
      const res = await authedFetch('/api/catalog/favourites');
      return (await res.json()) as number[];
    },
  });

  const detailQuery = useQuery({
    queryKey: ['catalog', 'meal', openId],
    enabled: openId != null,
    queryFn: async () => {
      const res = await authedFetch(`/api/catalog/meals/${openId}`);
      return (await res.json()) as CatalogMealDetail;
    },
  });

  const favSet = useMemo(
    () => new Set(favouritesQuery.data ?? []),
    [favouritesQuery.data],
  );

  const toggleFavourite = useMutation({
    mutationFn: async ({ id, on }: { id: number; on: boolean }) => {
      await authedFetch(`/api/catalog/favourites/${id}`, {
        method: on ? 'POST' : 'DELETE',
      });
    },
    onMutate: async ({ id, on }) => {
      await qc.cancelQueries({ queryKey: ['catalog', 'favourites'] });
      const prev = qc.getQueryData<number[]>(['catalog', 'favourites']) ?? [];
      qc.setQueryData<number[]>(
        ['catalog', 'favourites'],
        on ? [...prev, id] : prev.filter((x) => x !== id),
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['catalog', 'favourites'], ctx.prev);
      toast({ title: 'Could not update favourite', variant: 'destructive' });
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['catalog', 'favourites'] });
    },
  });

  const meals = mealsQuery.data ?? [];
  const categories = categoriesQuery.data?.categories ?? [];
  const total = categoriesQuery.data?.total ?? 0;

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Header */}
      <div className="shrink-0 px-4 pt-4 pb-3 glass glass-bar border-x-0 border-t-0">
        <div className="flex items-center gap-2 mb-3">
          <Link href="/app/recipes">
            <Button variant="ghost" size="icon" className="h-8 w-8 -ml-2">
              <ChevronLeft className="h-5 w-5" />
            </Button>
          </Link>
          <div>
            <h1 className="text-lg font-bold leading-tight">Meal Explorer</h1>
            <p className="text-[11px] text-muted-foreground">
              {total ? `${total} meals` : 'Loading catalog…'}
            </p>
          </div>
        </div>

        {/* Search */}
        <div className="relative mb-2">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search meals or region…"
            className="pl-9 h-9"
          />
        </div>

        {/* Diet + Sort */}
        <div className="flex items-center gap-2">
          <div className="flex gap-1.5">
            {(
              [
                { k: 'All', label: 'All', icon: <Sparkles className="h-3 w-3" /> },
                { k: 'V', label: 'Veg', icon: <Leaf className="h-3 w-3" /> },
                { k: 'N', label: 'Non-veg', icon: <Drumstick className="h-3 w-3" /> },
              ] as const
            ).map((d) => (
              <button
                key={d.k}
                onClick={() => setDiet(d.k)}
                className={`flex items-center gap-1 chip-glass px-2.5! py-1! text-[11px]! ${
                  diet === d.k
                    ? 'chip-glass-active'
                    : 'glass text-muted-foreground'
                }`}
              >
                {d.icon}
                {d.label}
              </button>
            ))}
          </div>
          <div className="ml-auto">
            <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
              <SelectTrigger className="h-8 w-[120px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value} className="text-xs">
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {/* Category chips */}
      <div className="shrink-0 glass glass-bar border-x-0 border-t-0">
        <div className="chip-row py-2">
          <CategoryChip
            label="All"
            count={total}
            active={category === 'All'}
            onClick={() => setCategory('All')}
          />
          {categories.map((c) => (
            <CategoryChip
              key={c.name}
              label={c.name}
              count={c.count}
              active={category === c.name}
              onClick={() => setCategory(c.name)}
            />
          ))}
        </div>
      </div>

      {/* Grid */}
      <div className="flex-1 overflow-y-auto px-4 py-3">
        {mealsQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-32 rounded-xl" />
            ))}
          </div>
        ) : mealsQuery.isError ? (
          <div className="text-center py-16 text-sm text-muted-foreground">
            <Utensils className="h-8 w-8 mx-auto mb-2 opacity-40" />
            <p className="mb-3">Couldn’t load meals. Check your connection.</p>
            <button
              onClick={() => mealsQuery.refetch()}
              className="px-4 py-2 rounded-full bg-[#E65100] text-white text-xs font-semibold active:scale-95"
            >
              Try again
            </button>
          </div>
        ) : meals.length === 0 ? (
          <div className="text-center py-16 text-sm text-muted-foreground">
            <Utensils className="h-8 w-8 mx-auto mb-2 opacity-40" />
            No meals match your filters.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 pb-4">
            {meals.map((m) => (
              <MealCard
                key={m.id}
                meal={m}
                fav={favSet.has(m.id)}
                onOpen={() => setOpenId(m.id)}
                onToggleFav={(on) => toggleFavourite.mutate({ id: m.id, on })}
              />
            ))}
          </div>
        )}
      </div>

      {/* Detail sheet */}
      <Sheet open={openId != null} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent
          side="bottom"
          className="glass h-[88vh] rounded-t-[28px] p-0 flex flex-col"
        >
          <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20 shrink-0" />
          {detailQuery.isLoading || !detailQuery.data ? (
            <div className="p-5 space-y-3">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : (
            <MealDetail
              meal={detailQuery.data}
              fav={favSet.has(detailQuery.data.id)}
              onToggleFav={(on) =>
                toggleFavourite.mutate({ id: detailQuery.data!.id, on })
              }
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function CategoryChip({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`shrink-0 inline-flex items-center gap-1.5 chip-glass py-1! text-[11px]! ${
        label === 'All' ? 'px-3!' : 'pl-1! pr-2.5!'
      } ${
        active
          ? 'chip-glass-active'
          : 'glass text-muted-foreground'
      }`}
    >
      {label !== 'All' && (
        <img
          src={recipeImage(label)}
          alt=""
          loading="lazy"
          decoding="async"
          className="w-5 h-5 rounded-full object-cover"
        />
      )}
      {label}
      <span className={`${active ? 'opacity-80' : 'opacity-50'}`}>
        {count}
      </span>
    </button>
  );
}

function MealCard({
  meal,
  fav,
  onOpen,
  onToggleFav,
}: {
  meal: CatalogMeal;
  fav: boolean;
  onOpen: () => void;
  onToggleFav: (on: boolean) => void;
}) {
  return (
    <div
      onClick={onOpen}
      className="relative rounded-3xl border border-border/40 bg-card/90 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-3 flex flex-col gap-2 cursor-pointer active:scale-[0.98] transition-all duration-150"
    >
      <div className="-mx-3 -mt-3 mb-0.5 h-24 overflow-hidden rounded-t-3xl">
        <img
          src={recipeImage(meal.name, meal.meal_type ?? meal.category)}
          alt=""
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover"
        />
      </div>
      <button
        onClick={(e) => {
          e.stopPropagation();
          onToggleFav(!fav);
        }}
        className="absolute top-2 right-2 p-1.5 rounded-full bg-card/85 backdrop-blur shadow-sm"
        aria-label={fav ? 'Remove favourite' : 'Add favourite'}
      >
        <Heart
          className={`h-4 w-4 ${
            fav ? 'fill-rose-500 text-rose-500' : 'text-muted-foreground'
          }`}
        />
      </button>

      <div className="flex items-center gap-1.5">
        {meal.type === 'Veg' ? (
          <Leaf className="h-3 w-3 text-green-600 shrink-0" />
        ) : (
          <Drumstick className="h-3 w-3 text-rose-600 shrink-0" />
        )}
        {meal.meal_type && (
          <span className="text-[9px] uppercase tracking-wide text-muted-foreground">
            {meal.meal_type}
          </span>
        )}
      </div>

      <h3 className="text-[13px] font-semibold leading-snug line-clamp-2 pr-4">
        {meal.name}
      </h3>

      <div className="flex flex-wrap gap-1 mt-auto">
        <ScorePill
          icon={<Flame className="h-2.5 w-2.5" />}
          value={meal.health_score}
          title={`Health: ${scoreLabel(meal.health_score)}`}
        />
        <ScorePill
          icon={<Sparkles className="h-2.5 w-2.5" />}
          value={meal.mood_score}
          title={`Mood: ${scoreLabel(meal.mood_score)}`}
        />
      </div>

      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
        <span>{meal.kcal_serv != null ? `${Math.round(meal.kcal_serv)} kcal` : '—'}</span>
        <span className="inline-flex items-center gap-0.5">
          <IndianRupee className="h-2.5 w-2.5" />
          {meal.cost_per_serving != null ? meal.cost_per_serving.toFixed(0) : '—'}
        </span>
      </div>
    </div>
  );
}

function MealDetail({
  meal,
  fav,
  onToggleFav,
}: {
  meal: CatalogMealDetail;
  fav: boolean;
  onToggleFav: (on: boolean) => void;
}) {
  const ingredientsTotal = meal.ingredients.reduce(
    (s, i) => s + (i.cost ?? 0),
    0,
  );

  return (
    <>
      <SheetHeader className="px-5 pt-5 pb-3 border-b text-left">
        <div className="flex items-start gap-2">
          <div className="flex-1">
            <div className="flex items-center gap-1.5 mb-1">
              {meal.type === 'Veg' ? (
                <Leaf className="h-3.5 w-3.5 text-green-600" />
              ) : (
                <Drumstick className="h-3.5 w-3.5 text-rose-600" />
              )}
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                {[meal.category, meal.meal_type].filter(Boolean).join(' · ')}
              </span>
            </div>
            <SheetTitle className="text-base leading-snug">{meal.name}</SheetTitle>
            {meal.region && (
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {meal.region}
              </p>
            )}
          </div>
          <button
            onClick={() => onToggleFav(!fav)}
            className="p-1.5 rounded-full border"
            aria-label={fav ? 'Remove favourite' : 'Add favourite'}
          >
            <Heart
              className={`h-5 w-5 ${
                fav ? 'fill-rose-500 text-rose-500' : 'text-muted-foreground'
              }`}
            />
          </button>
        </div>
      </SheetHeader>

      <div className="flex-1 overflow-y-auto px-5 pt-4 pb-[calc(var(--sab,env(safe-area-inset-bottom))+24px)] space-y-5">
        {/* Scores */}
        <div className="grid grid-cols-2 gap-3">
          <ScoreCard
            label="Health"
            value={meal.health_score}
            reason={meal.health_reason}
          />
          <ScoreCard
            label="Mood"
            value={meal.mood_score}
            reason={meal.mood_reason}
            sub={meal.mood_profile}
          />
        </div>

        {meal.diet_goal.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {meal.diet_goal.map((g) => (
              <Badge key={g} variant="secondary" className="text-[10px]">
                {g}
              </Badge>
            ))}
          </div>
        )}

        {/* Nutrition per serving */}
        <section>
          <h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2">
            Per serving {meal.serving_g ? `(${meal.serving_g} g)` : ''}
          </h4>
          <div className="grid grid-cols-4 gap-2">
            <Macro label="kcal" value={meal.kcal_serv} />
            <Macro label="Protein" value={meal.protein_serv} unit="g" />
            <Macro label="Carbs" value={meal.carbs_serv} unit="g" />
            <Macro label="Fat" value={meal.fat_serv} unit="g" />
            <Macro label="Fibre" value={meal.fibre_serv} unit="g" />
            <Macro label="Iron" value={meal.iron_serv} unit="mg" />
            <Macro label="Calcium" value={meal.calcium_serv} unit="mg" />
            <Macro label="GI" value={meal.gi} />
          </div>
        </section>

        {/* Ingredients */}
        {meal.ingredients.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Ingredients
              </h4>
              <span className="text-xs font-semibold">
                {money(ingredientsTotal || meal.cost_per_serving)}
              </span>
            </div>
            <div className="rounded-lg border divide-y">
              {meal.ingredients.map((ing, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between px-3 py-2 text-xs"
                >
                  <span className="flex-1">{ing.name}</span>
                  <span className="text-muted-foreground w-16 text-right">
                    {ing.grams != null ? `${ing.grams} g` : ''}
                  </span>
                  <span className="w-14 text-right font-medium">
                    {money(ing.cost)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Method */}
        {meal.method.length > 0 && (
          <section>
            <h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2">
              How to make
            </h4>
            <ol className="space-y-2">
              {meal.method.map((step, i) => (
                <li key={i} className="flex gap-2 text-xs">
                  <span className="shrink-0 h-5 w-5 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center text-[10px]">
                    {i + 1}
                  </span>
                  <span className="pt-0.5">{step}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        {/* Allergens */}
        {meal.allergens.length > 0 && (
          <section>
            <h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2">
              Allergens
            </h4>
            <div className="flex flex-wrap gap-1.5">
              {meal.allergens.map((a) => (
                <Badge
                  key={a}
                  variant="outline"
                  className="text-[10px] border-amber-300 text-amber-700"
                >
                  {a}
                </Badge>
              ))}
            </div>
          </section>
        )}

        {/* Tip */}
        {meal.tip && (
          <div className="rounded-lg bg-primary/5 border border-primary/15 px-3 py-2.5 text-xs">
            <span className="font-semibold">Tip · </span>
            {meal.tip}
          </div>
        )}
      </div>
    </>
  );
}

function ScoreCard({
  label,
  value,
  reason,
  sub,
}: {
  label: string;
  value: number | null;
  reason: string | null;
  sub?: string | null;
}) {
  return (
    <div className="rounded-2xl border border-border/40 bg-card/90 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-3">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] font-semibold text-muted-foreground">
          {label}
        </span>
        <span
          className="text-sm font-bold px-2 py-0.5 rounded-full text-white"
          style={{ backgroundColor: scoreColor(value) }}
        >
          {value ?? '—'}
        </span>
      </div>
      <p className="text-[10px] font-medium" style={{ color: scoreColor(value) }}>
        {scoreLabel(value)}
        {sub ? ` · ${sub}` : ''}
      </p>
      {reason && (
        <p className="text-[10px] text-muted-foreground mt-1 leading-snug line-clamp-3">
          {reason}
        </p>
      )}
    </div>
  );
}

function Macro({
  label,
  value,
  unit,
}: {
  label: string;
  value: number | null;
  unit?: string;
}) {
  return (
    <div className="rounded-lg bg-muted/40 px-2 py-1.5 text-center">
      <div className="text-[13px] font-bold leading-none">
        {value != null ? Math.round(value * 10) / 10 : '—'}
        {value != null && unit ? (
          <span className="text-[9px] font-medium ml-0.5">{unit}</span>
        ) : null}
      </div>
      <div className="text-[9px] text-muted-foreground mt-0.5">{label}</div>
    </div>
  );
}
