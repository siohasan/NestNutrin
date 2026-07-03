import { useState, useRef } from 'react';
import { Link, useLocation } from 'wouter';
import { useToast } from '@/hooks/use-toast';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { splitDataUrl } from '@/lib/image-upload';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  isStapleCategory, sanitizeCategories, MEASURE_BASIS_LABEL, GRAMS_PER_TBSP,
  type MeasureBasis,
} from '@/lib/communityCategories';
import { CategoryPicker, MeasureBasisSelector } from '@/components/CategoryPicker';
import { Camera, Soup, Link2, Type, Youtube, Loader2, Check, ChevronLeft, Sparkles, Save, Settings2, Plus, X } from 'lucide-react';

type Tab = 'photo' | 'dish' | 'url' | 'text' | 'youtube';

interface EnrichedIngredient {
  name: string;
  display_qty: string;
  grams: number;
  cal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  nutrition_source: 'openfoodfacts' | 'fallback_db' | 'ai_estimate' | 'unknown';
  cost: number | null;
  cost_unmatched: boolean;
}

interface EnrichedRecipe {
  name: string;
  servings: number;
  time_minutes: number;
  ingredients: EnrichedIngredient[];
  steps: string[];
  totals: {
    total_grams: number;
    total_calories: number;
    cal_per_100g: number;
    total_protein: number;
    total_carbs: number;
    total_fat: number;
    total_cost: number | null;
    cost_per_100g: number | null;
    currency: string;
  };
  suggested_categories?: string[];
}

const TABS: { id: Tab; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: 'photo',   label: 'Photo',   icon: Camera },
  { id: 'dish',    label: 'Dish',    icon: Soup },
  { id: 'url',     label: 'URL',     icon: Link2 },
  { id: 'text',    label: 'Text',    icon: Type },
  { id: 'youtube', label: 'YouTube', icon: Youtube },
];

async function getToken(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? '';
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Read failed'));
    r.readAsDataURL(file);
  });
}

function symbolFor(code: string): string {
  if (code === 'INR') return '₹';
  if (code === 'AED') return 'AED ';
  if (code === 'USD') return '$';
  if (code === 'EUR') return '€';
  if (code === 'GBP') return '£';
  return code + ' ';
}

function sourceBadge(s: EnrichedIngredient['nutrition_source']): { label: string; cls: string } {
  switch (s) {
    case 'openfoodfacts': return { label: 'OFF',      cls: 'bg-emerald-50 text-emerald-700' };
    case 'fallback_db':   return { label: 'Fallback', cls: 'bg-blue-50 text-blue-700' };
    case 'ai_estimate':   return { label: 'AI',       cls: 'bg-purple-50 text-purple-700' };
    default:              return { label: '—',        cls: 'bg-muted text-muted-foreground' };
  }
}

export default function ImportRecipe() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<Tab>('photo');
  const [loading, setLoading] = useState(false);
  const [recipe, setRecipe] = useState<EnrichedRecipe | null>(null);
  const [sourceValue, setSourceValue] = useState<string>('');
  const [scaledServings, setScaledServings] = useState<number>(2);
  const [savedRecipeId, setSavedRecipeId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showCategorize, setShowCategorize] = useState(false);
  const [categories, setCategories] = useState<string[]>([]);
  const [measureBasis, setMeasureBasis] = useState<MeasureBasis>('per_100g');

  const toggleCategory = (c: string) =>
    setCategories(prev => (prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]));
  const isStaple = isStapleCategory(categories);

  // Per-tab inputs
  const [urlInput, setUrlInput] = useState('');
  const [textInput, setTextInput] = useState('');
  const [ytInput, setYtInput] = useState('');
  const photoRef = useRef<HTMLInputElement>(null);
  const dishRef  = useRef<HTMLInputElement>(null);

  // `attempt` starts at 0. Retryable failures (notably YouTube video reads,
  // which time out or get refused ~40% of the time on a single pass) are
  // automatically retried up to 2 more times before we surface an error.
  const MAX_ATTEMPTS = 3;
  const callImport = async (
    path: string,
    body: Record<string, unknown>,
    attempt = 0,
  ): Promise<void> => {
    if (attempt === 0) {
      setLoading(true);
      setRecipe(null);
      setSavedRecipeId(null);
      setCategories([]);
    }
    try {
      const token = await getToken();
      const res = await fetch(`/api/imports/${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json: unknown = await res.json();
      if (!res.ok) {
        const obj = (json && typeof json === 'object' ? json : {}) as { error?: unknown; retryable?: boolean };
        const msg = obj.error ? String(obj.error) : 'Import failed';
        if (obj.retryable && attempt < MAX_ATTEMPTS - 1) {
          toast({ title: 'Still reading the video…', description: `Attempt ${attempt + 2} of ${MAX_ATTEMPTS}` });
          await callImport(path, body, attempt + 1);
          return;
        }
        toast({ title: msg, variant: 'destructive' });
        return;
      }
      const r = json as EnrichedRecipe;
      setRecipe(r);
      setScaledServings(r.servings);
      // Pre-fill (not lock) the picker with the AI's best-guess categories.
      setCategories(sanitizeCategories(r.suggested_categories));
    } catch (e) {
      // Network error / aborted — retry a couple of times too (long video
      // reads can drop the connection).
      if (attempt < MAX_ATTEMPTS - 1) {
        await callImport(path, body, attempt + 1);
        return;
      }
      toast({ title: (e as Error).message, variant: 'destructive' });
    } finally {
      if (attempt === 0) setLoading(false);
    }
  };

  const handleImagePick = async (file: File | undefined, kind: 'photo' | 'dish') => {
    if (!file) return;
    const dataUrl = await fileToDataUrl(file);
    setSourceValue('');
    await callImport(kind, { ...splitDataUrl(dataUrl) });
  };

  const handleUrl = async () => {
    if (!urlInput.trim()) return;
    setSourceValue(urlInput.trim());
    await callImport('url', { url: urlInput.trim() });
  };
  const handleText = async () => {
    if (!textInput.trim()) return;
    setSourceValue('');
    await callImport('text', { text: textInput.trim() });
  };
  const handleYoutube = async () => {
    if (!ytInput.trim()) return;
    setSourceValue(ytInput.trim());
    await callImport('youtube', { url: ytInput.trim() });
  };

  const save = async () => {
    if (!recipe || saving || savedRecipeId) return;
    if (categories.length === 0) {
      toast({ title: 'Pick at least one category', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/imports/save', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_type: tab,
          source_value: sourceValue || null,
          recipe,
          categories,
          measure_basis: isStaple ? measureBasis : 'per_serving',
        }),
      });
      const json: unknown = await res.json();
      if (!res.ok) {
        const msg = json && typeof json === 'object' && 'error' in json ? String((json as { error: unknown }).error) : 'Save failed';
        toast({ title: msg, variant: 'destructive' });
        return;
      }
      const id = (json as { id: string }).id;
      setSavedRecipeId(id);
      setShowCategorize(false);
      toast({ title: 'Saved to My Recipes' });
      void qc.invalidateQueries({ queryKey: ['imported-recipes'] });
    } catch (e) {
      toast({ title: (e as Error).message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const scale = recipe ? scaledServings / Math.max(1, recipe.servings) : 1;
  const symbol = symbolFor(recipe?.totals.currency ?? 'INR');
  // For kitchen staples we measure by quantity, not servings: this factor
  // converts a whole-batch total into a per-100g (or per-tbsp) amount.
  const basisGrams = measureBasis === 'per_tbsp' ? GRAMS_PER_TBSP : 100;

  // Recompute totals live from the current ingredient list so add/edit/delete
  // immediately reflect in the displayed cal/100g, cost, and macros (the
  // server's `recipe.totals` only refresh on Save).
  const liveTotals = (() => {
    if (!recipe) return null;
    let g = 0, kcal = 0, p = 0, c = 0, f = 0;
    let costSum = 0;
    let anyCost = false;
    for (const i of recipe.ingredients) {
      const grams = Math.max(0, Number(i.grams) || 0);
      g += grams;
      kcal += (grams * i.cal_per_100g) / 100;
      p    += (grams * i.protein_per_100g) / 100;
      c    += (grams * i.carbs_per_100g) / 100;
      f    += (grams * i.fat_per_100g) / 100;
      if (i.cost != null) { costSum += i.cost; anyCost = true; }
    }
    return {
      total_grams: g,
      total_calories: kcal,
      cal_per_100g: g > 0 ? (kcal * 100) / g : 0,
      total_protein: p,
      total_carbs: c,
      total_fat: f,
      total_cost: anyCost ? costSum : null,
    };
  })();

  return (
    <div className="px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-4 space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={() => navigate('/app/home')} className="p-1.5 rounded-lg hover:bg-muted">
          <ChevronLeft size={18} />
        </button>
        <h1 className="text-lg font-bold flex-1">Import a Recipe</h1>
        <Link href="/app/pricebook" className="text-xs font-semibold text-secondary flex items-center gap-1">
          <Settings2 size={13} /> Price Book
        </Link>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-5 gap-1 glass p-1 rounded-2xl">
        {TABS.map(t => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => { setTab(t.id); setRecipe(null); }}
              className={`flex flex-col items-center gap-0.5 py-2 rounded-xl transition-all ${
                active ? 'bg-card text-secondary shadow-sm' : 'text-muted-foreground'
              }`}
            >
              <Icon size={16} />
              <span className="text-[10px] font-semibold">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Per-tab input */}
      {!loading && !recipe && (
        <Card className="rounded-3xl bg-card/90 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-4 space-y-3">
          {tab === 'photo' && (
            <>
              <p className="text-sm text-muted-foreground">Snap or upload a photo of a written / printed recipe.</p>
              <input ref={photoRef} type="file" accept="image/*" hidden
                onChange={e => void handleImagePick(e.target.files?.[0], 'photo')} />
              <Button onClick={() => photoRef.current?.click()} className="w-full active:scale-[0.97] transition-transform">
                <Camera size={16} className="mr-2" /> Choose photo
              </Button>
            </>
          )}
          {tab === 'dish' && (
            <>
              <p className="text-sm text-muted-foreground">Snap a photo of a cooked dish — Gemini will identify it and generate a recipe.</p>
              <input ref={dishRef} type="file" accept="image/*" hidden
                onChange={e => void handleImagePick(e.target.files?.[0], 'dish')} />
              <Button onClick={() => dishRef.current?.click()} className="w-full active:scale-[0.97] transition-transform">
                <Soup size={16} className="mr-2" /> Choose dish photo
              </Button>
            </>
          )}
          {tab === 'url' && (
            <>
              <Label className="text-xs">Recipe URL</Label>
              <Input value={urlInput} onChange={e => setUrlInput(e.target.value)} placeholder="https://..." />
              <Button onClick={() => void handleUrl()} disabled={!urlInput.trim()} className="w-full active:scale-[0.97] transition-transform">
                <Link2 size={16} className="mr-2" /> Import URL
              </Button>
            </>
          )}
          {tab === 'text' && (
            <>
              <Label className="text-xs">Paste recipe text</Label>
              <Textarea value={textInput} onChange={e => setTextInput(e.target.value)} rows={6} placeholder="Paste ingredients and steps..." />
              <Button onClick={() => void handleText()} disabled={!textInput.trim()} className="w-full active:scale-[0.97] transition-transform">
                <Type size={16} className="mr-2" /> Extract
              </Button>
            </>
          )}
          {tab === 'youtube' && (
            <>
              <Label className="text-xs">YouTube link</Label>
              <Input value={ytInput} onChange={e => setYtInput(e.target.value)} placeholder="https://youtube.com/watch?v=..." />
              <Button onClick={() => void handleYoutube()} disabled={!ytInput.trim()} className="w-full active:scale-[0.97] transition-transform">
                <Youtube size={16} className="mr-2" /> Import from video
              </Button>
            </>
          )}
        </Card>
      )}

      {/* Loading */}
      {loading && (
        <Card className="rounded-3xl bg-card/90 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-8 flex flex-col items-center gap-3">
          <Loader2 size={28} className="animate-spin text-secondary" />
          <p className="text-sm font-semibold">Reading with Gemini AI...</p>
          <p className="text-[11px] text-muted-foreground">This usually takes 5–15 seconds.</p>
        </Card>
      )}

      {/* Result */}
      {recipe && !loading && (
        <Card className="rounded-3xl bg-card/90 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] p-4 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-bold text-base flex items-center gap-1.5">
                <Sparkles size={14} className="text-secondary" /> {recipe.name}
              </h2>
              <p className="text-[11px] text-muted-foreground">~{recipe.time_minutes} min · {recipe.ingredients.length} ingredients</p>
            </div>
            <Button
              onClick={() => setShowCategorize(true)}
              size="sm"
              className="shrink-0"
              disabled={saving || !!savedRecipeId}
            >
              {savedRecipeId ? (
                <><Check size={14} className="mr-1" /> Saved</>
              ) : saving ? (
                <><Loader2 size={14} className="mr-1 animate-spin" /> Saving…</>
              ) : (
                <><Save size={14} className="mr-1" /> Save</>
              )}
            </Button>
          </div>

          {isStaple ? (
            <>
              {/* Kitchen staple — measured by quantity, not servings */}
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 space-y-2">
                <p className="text-[11px] font-semibold text-amber-800">
                  Kitchen staple — measured by quantity, not servings
                </p>
                <MeasureBasisSelector value={measureBasis} onChange={setMeasureBasis} />
              </div>

              {/* Stat boxes — per chosen unit + per-batch cost */}
              <div className="grid grid-cols-3 gap-2">
                <StatBox label={`Cal/${basisGrams}g`} value={(() => {
                  const tg = liveTotals?.total_grams ?? 0;
                  return tg > 0 ? ((liveTotals!.total_calories * basisGrams) / tg).toFixed(0) : '0';
                })()} />
                <StatBox label={`Cost/${MEASURE_BASIS_LABEL[measureBasis].toLowerCase()}`} value={(() => {
                  const tg = liveTotals?.total_grams ?? 0;
                  return liveTotals?.total_cost != null && tg > 0
                    ? `${symbol}${((liveTotals.total_cost * basisGrams) / tg).toFixed(1)}`
                    : '—';
                })()} />
                <StatBox label="Cost/batch" value={liveTotals?.total_cost != null
                  ? `${symbol}${liveTotals.total_cost.toFixed(0)}`
                  : '—'} />
              </div>

              {/* Macros per chosen unit */}
              <div className="grid grid-cols-4 gap-2 text-center">
                {(() => {
                  const tg = liveTotals?.total_grams ?? 0;
                  const per = (v: number) => (tg > 0 ? (v * basisGrams) / tg : 0);
                  return (
                    <>
                      <Macro label="Cal"     value={per(liveTotals?.total_calories ?? 0).toFixed(0)} unit="kcal" />
                      <Macro label="Protein" value={per(liveTotals?.total_protein  ?? 0).toFixed(1)} unit="g" />
                      <Macro label="Carbs"   value={per(liveTotals?.total_carbs    ?? 0).toFixed(1)} unit="g" />
                      <Macro label="Fat"     value={per(liveTotals?.total_fat      ?? 0).toFixed(1)} unit="g" />
                    </>
                  );
                })()}
              </div>
            </>
          ) : (
            <>
              {/* Servings slider */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Servings</Label>
                  <span className="text-sm font-bold tabular-nums">{scaledServings}</span>
                </div>
                <Slider min={1} max={12} step={1} value={[scaledServings]} onValueChange={v => setScaledServings(v[0] ?? 2)} />
              </div>

              {/* 3 stat boxes */}
              <div className="grid grid-cols-3 gap-2">
                <StatBox label="Cal/100g"     value={(liveTotals?.cal_per_100g ?? 0).toFixed(0)} />
                <StatBox label="Cost/serving" value={liveTotals?.total_cost != null
                  ? `${symbol}${(liveTotals.total_cost * scale / scaledServings).toFixed(1)}`
                  : '—'} />
                <StatBox label="Total cost"   value={liveTotals?.total_cost != null
                  ? `${symbol}${(liveTotals.total_cost * scale).toFixed(0)}`
                  : '—'} />
              </div>

              {/* Macros per serving */}
              <div className="grid grid-cols-4 gap-2 text-center">
                <Macro label="Cal"     value={((liveTotals?.total_calories ?? 0) * scale / scaledServings).toFixed(0)} unit="kcal" />
                <Macro label="Protein" value={((liveTotals?.total_protein  ?? 0) * scale / scaledServings).toFixed(1)} unit="g" />
                <Macro label="Carbs"   value={((liveTotals?.total_carbs    ?? 0) * scale / scaledServings).toFixed(1)} unit="g" />
                <Macro label="Fat"     value={((liveTotals?.total_fat      ?? 0) * scale / scaledServings).toFixed(1)} unit="g" />
              </div>
            </>
          )}

          {/* Ingredient table — editable */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Ingredients</h3>
              <button
                onClick={() => setRecipe({
                  ...recipe,
                  ingredients: [...recipe.ingredients, {
                    name: '', display_qty: '', grams: 0,
                    cal_per_100g: 0, protein_per_100g: 0, carbs_per_100g: 0, fat_per_100g: 0,
                    nutrition_source: 'unknown', cost: null, cost_unmatched: false,
                  }],
                })}
                className="text-[10px] text-secondary inline-flex items-center gap-0.5 font-semibold"
              >
                <Plus size={11} /> Add ingredient
              </button>
            </div>
            <div className="space-y-1.5">
              {recipe.ingredients.map((ing, i) => {
                const b = sourceBadge(ing.nutrition_source);
                const updateIng = (patch: Partial<EnrichedIngredient>) => {
                  const next = [...recipe.ingredients];
                  next[i] = { ...ing, ...patch };
                  setRecipe({ ...recipe, ingredients: next });
                };
                return (
                  <div key={i} className="bg-muted/30 rounded-lg px-2 py-1.5 space-y-1">
                    <div className="flex items-start gap-1.5">
                      <Input
                        value={ing.name}
                        onChange={(e) => updateIng({ name: e.target.value })}
                        placeholder="Ingredient name"
                        className="flex-1 h-7 text-xs px-2"
                      />
                      <button
                        onClick={() => setRecipe({
                          ...recipe,
                          ingredients: recipe.ingredients.filter((_, k) => k !== i),
                        })}
                        className="text-muted-foreground hover:text-destructive p-1 mt-0.5"
                        aria-label="Remove ingredient"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <Input
                        value={ing.display_qty}
                        onChange={(e) => updateIng({ display_qty: e.target.value })}
                        placeholder="qty"
                        className="h-6 text-[11px] px-1.5 w-16"
                      />
                      <Input
                        type="number"
                        min={0}
                        value={ing.grams || ''}
                        onChange={(e) => updateIng({ grams: Math.max(0, Number(e.target.value) || 0) })}
                        placeholder="g"
                        className="h-6 text-[11px] px-1.5 w-14 tabular-nums"
                      />
                      <span className="text-[10px] text-muted-foreground">g</span>
                      <span className="text-muted-foreground tabular-nums ml-auto">{(ing.cal_per_100g).toFixed(0)} cal/100g</span>
                      <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full ${b.cls}`}>{b.label}</span>
                      <span className="text-muted-foreground tabular-nums w-12 text-right">
                        {ing.cost != null ? `${symbol}${(ing.cost * scale).toFixed(1)}` : '—'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
            {recipe.ingredients.some(i => i.cost_unmatched) && (
              <p className="text-[10px] text-amber-700 mt-2">
                Some ingredients have no price-book entry. Set them in the <Link href="/app/pricebook" className="underline">Price Book</Link>.
              </p>
            )}
            {recipe.ingredients.some(i => i.nutrition_source === 'unknown' || i.cal_per_100g === 0) && (
              <p className="text-[10px] text-muted-foreground mt-2">
                Tip: Nutrition and cost for new or edited ingredients are recalculated automatically when you tap <span className="font-semibold">Save</span>.
              </p>
            )}
          </div>

          {/* Steps — editable */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Steps</h3>
              <button
                onClick={() => setRecipe({ ...recipe, steps: [...recipe.steps, ''] })}
                className="text-[10px] text-secondary inline-flex items-center gap-0.5"
              >
                <Plus size={11} /> Add step
              </button>
            </div>
            <ol className="space-y-1.5">
              {recipe.steps.map((s, i) => (
                <li key={i} className="flex gap-1.5 items-start text-xs">
                  <span className="font-bold pt-1.5 w-5 shrink-0">{i + 1}.</span>
                  <Textarea
                    value={s}
                    onChange={(e) => {
                      const next = [...recipe.steps]; next[i] = e.target.value;
                      setRecipe({ ...recipe, steps: next });
                    }}
                    rows={2}
                    className="flex-1 min-h-0 text-xs"
                  />
                  <button
                    onClick={() => setRecipe({ ...recipe, steps: recipe.steps.filter((_, k) => k !== i) })}
                    className="text-muted-foreground hover:text-destructive p-0.5 mt-1"
                    aria-label="Remove step"
                  >
                    <X size={12} />
                  </button>
                </li>
              ))}
            </ol>
          </div>

          {savedRecipeId && (
            <Badge variant="secondary" className="gap-1">
              <Check size={12} /> Saved to My Recipes
            </Badge>
          )}
        </Card>
      )}

      {/* Categorize before saving — pick one or more meal types so the recipe
          lands in the right areas (a dish can be both Breakfast and Dinner). */}
      <Dialog open={showCategorize} onOpenChange={(o) => { if (!saving) setShowCategorize(o); }}>
        <DialogContent className="max-w-[340px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base">Categorize this recipe</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground -mt-1">
            Pick all that apply — a dish can sit in many categories (e.g. idli can be Breakfast and a Main).
          </p>
          <div className="max-h-[50vh] overflow-y-auto py-1">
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
          <Button
            onClick={() => void save()}
            disabled={saving || categories.length === 0}
            className="w-full mt-1 active:scale-[0.97] transition-transform"
          >
            {saving
              ? <><Loader2 size={15} className="mr-1.5 animate-spin" /> Saving…</>
              : <><Save size={15} className="mr-1.5" /> Save to My Recipes</>}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-muted/40 rounded-xl px-2 py-2 text-center">
      <div className="text-[9px] font-semibold text-muted-foreground uppercase tracking-wider">{label}</div>
      <div className="text-base font-bold tabular-nums">{value}</div>
    </div>
  );
}
function Macro({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div>
      <div className="text-[9px] text-muted-foreground">{label}</div>
      <div className="text-sm font-bold tabular-nums">{value}<span className="text-[9px] font-normal text-muted-foreground ml-0.5">{unit}</span></div>
    </div>
  );
}
