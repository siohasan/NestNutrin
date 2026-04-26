import React, { useState } from 'react';
import { useGetMealPlans, useUpsertMealPlan, useGenerateProvisionList } from '@workspace/api-client-react';
import type { MealPlan } from '@workspace/api-client-react';
import { format, addDays } from 'date-fns';
import { ShoppingBag, Plus, Flame, ChevronRight } from 'lucide-react';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useToast } from '@/hooks/use-toast';
import { MEAL_DB, SNACK_DB } from '@/lib/mealDB';

const CULTURES = ['South Indian', 'North Indian', 'Kerala', 'Bengali', 'Gujarati'];
const DIETS = ['Veg', 'Vegan', 'Non-Veg'];
const ALLERGY_OPTS = ['Gluten', 'Dairy', 'Nuts', 'Soy', 'Egg'];
const MEAL_TYPES = ['Breakfast', 'Lunch', 'Snack', 'Dinner'] as const;
type MealType = typeof MEAL_TYPES[number];

const QUICK_ADDONS = [
  { name: 'Chai (1 cup)', kcal: 60 },
  { name: 'Coffee (1 cup)', kcal: 40 },
  { name: 'Banana', kcal: 90 },
  { name: 'Apple', kcal: 80 },
  { name: 'Biscuits (2)', kcal: 70 },
  { name: 'Buttermilk (1 glass)', kcal: 35 },
  { name: 'Lassi (1 glass)', kcal: 120 },
  { name: 'Coconut Water', kcal: 45 },
];

type AddonMap = Record<string, number>;

function getAddonsFromPlan(plan: MealPlan | undefined, mealType: MealType): AddonMap {
  const key = `${mealType.toLowerCase()}_addons` as keyof MealPlan;
  const raw = plan?.[key];
  if (!raw || typeof raw !== 'object') return {};
  const result: AddonMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number') result[k] = v;
  }
  return result;
}

function addonKcalTotal(addons: AddonMap): number {
  return Object.values(addons).reduce((s, v) => s + v, 0);
}

export default function Planner() {
  const [culture, setCulture] = useState('South Indian');
  const [diet, setDiet] = useState('Veg');
  const [excludeAllergens, setExcludeAllergens] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<{ date: string; mealType: MealType } | null>(null);
  const [showAllergySheet, setShowAllergySheet] = useState(false);
  const [addonTarget, setAddonTarget] = useState<{ date: string; mealType: MealType } | null>(null);
  const [customAddonName, setCustomAddonName] = useState('');
  const [customAddonKcal, setCustomAddonKcal] = useState('');

  const today = new Date();
  const weekDates = Array.from({ length: 7 }).map((_, i) => addDays(today, i));
  const weekStart = format(today, 'yyyy-MM-dd');
  const weekEnd = format(addDays(today, 6), 'yyyy-MM-dd');

  const { data: plans, refetch } = useGetMealPlans({ from: weekStart, to: weekEnd });
  const upsertMealPlan = useUpsertMealPlan();
  const generateProvisionList = useGenerateProvisionList();
  const { toast } = useToast();

  const addonPlan = addonTarget ? plans?.find(p => p.plan_date === addonTarget.date) : undefined;
  const currentAddons = addonTarget ? getAddonsFromPlan(addonPlan, addonTarget.mealType) : {};

  function getMealOptions(mealType: MealType): Array<{ name: string; kcal: number; allergens: string[] }> {
    if (mealType === 'Snack') {
      return (SNACK_DB[culture] ?? [])
        .filter(s => !excludeAllergens.some(a => (s as { allergens?: string[] }).allergens?.includes(a)))
        .map(s => ({ name: s.name, kcal: s.kcal, allergens: [] }));
    }
    return MEAL_DB
      .filter(m => {
        if (m.culture !== culture || m.course !== mealType) return false;
        if (diet === 'Non-Veg') {
          // show all
        } else if (diet === 'Vegan') {
          if (m.diet !== 'Vegan') return false;
        } else {
          if (m.diet === 'Non-Veg') return false;
        }
        if (excludeAllergens.some(a => m.allergens.includes(a))) return false;
        return true;
      })
      .map(m => ({ name: m.name, kcal: m.kcal, allergens: m.allergens }));
  }

  function toggleAllergen(a: string) {
    setExcludeAllergens(prev =>
      prev.includes(a) ? prev.filter(x => x !== a) : [...prev, a]
    );
  }

  function openPicker(date: string, mealType: MealType) {
    setPickerTarget({ date, mealType });
    setPickerOpen(true);
  }

  function openAddonPanel(date: string, mealType: MealType, e: React.MouseEvent) {
    e.stopPropagation();
    setAddonTarget({ date, mealType });
    setCustomAddonName('');
    setCustomAddonKcal('');
  }

  function selectMeal(mealName: string) {
    if (!pickerTarget) return;
    const key = pickerTarget.mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
    upsertMealPlan.mutate(
      { data: { plan_date: pickerTarget.date, [key]: mealName } },
      {
        onSuccess: () => {
          void refetch();
          setPickerOpen(false);
          toast({ title: `${pickerTarget.mealType} set to ${mealName}` });
        },
        onError: () => {
          toast({ title: 'Failed to save meal', variant: 'destructive' });
        },
      }
    );
  }

  function saveAddons(newAddons: AddonMap) {
    if (!addonTarget) return;
    const addonKey = `${addonTarget.mealType.toLowerCase()}_addons` as 'breakfast_addons' | 'lunch_addons' | 'snack_addons' | 'dinner_addons';
    upsertMealPlan.mutate(
      { data: { plan_date: addonTarget.date, [addonKey]: newAddons } },
      {
        onSuccess: () => { void refetch(); },
        onError: () => { toast({ title: 'Failed to save add-on', variant: 'destructive' }); },
      }
    );
  }

  function addQuickAddon(name: string, kcal: number) {
    const updated = { ...currentAddons, [name]: kcal };
    saveAddons(updated);
  }

  function removeAddon(name: string) {
    const updated = { ...currentAddons };
    delete updated[name];
    saveAddons(updated);
  }

  function addCustomAddon() {
    if (!customAddonName.trim() || !customAddonKcal) return;
    const kcal = parseInt(customAddonKcal);
    if (isNaN(kcal) || kcal <= 0) return;
    const updated = { ...currentAddons, [customAddonName.trim()]: kcal };
    saveAddons(updated);
    setCustomAddonName('');
    setCustomAddonKcal('');
  }

  function getDayCalories(dayPlan: { breakfast?: string | null; lunch?: string | null; snack?: string | null; dinner?: string | null } | undefined, fullPlan?: MealPlan): number {
    let total = 0;
    for (const mType of MEAL_TYPES) {
      const key = mType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
      const mealName = dayPlan?.[key];
      if (mealName) {
        const found = MEAL_DB.find(m => m.name === mealName);
        if (found) total += found.kcal;
        else {
          const snack = Object.values(SNACK_DB).flat().find(s => s.name === mealName);
          if (snack) total += snack.kcal;
        }
      }
      if (fullPlan) {
        total += addonKcalTotal(getAddonsFromPlan(fullPlan, mType));
      }
    }
    return total;
  }

  const mealOptions = pickerTarget ? getMealOptions(pickerTarget.mealType) : [];

  return (
    <div className="flex flex-col min-h-full pb-24 bg-background">
      <div className="bg-white px-6 pt-12 pb-4 shadow-sm sticky top-0 z-20">
        <h1 className="text-2xl font-bold mb-4">Meal Planner</h1>

        <ScrollArea className="w-full whitespace-nowrap mb-3">
          <div className="flex space-x-2 pb-2">
            {CULTURES.map(c => (
              <Badge
                key={c}
                variant={culture === c ? 'default' : 'secondary'}
                className={`px-4 py-1.5 rounded-full cursor-pointer text-sm font-medium flex-shrink-0 ${culture === c ? 'bg-secondary text-white hover:bg-secondary/90' : 'bg-muted text-muted-foreground hover:bg-muted/80'}`}
                onClick={() => setCulture(c)}
              >
                {c}
              </Badge>
            ))}
          </div>
          <ScrollBar orientation="horizontal" className="hidden" />
        </ScrollArea>

        <div className="flex gap-2 flex-wrap">
          {DIETS.map(d => (
            <Badge
              key={d}
              variant={diet === d ? 'default' : 'outline'}
              className={`px-4 py-1.5 rounded-full cursor-pointer text-sm flex-shrink-0 ${diet === d ? 'bg-primary text-primary-foreground border-primary' : 'text-muted-foreground'}`}
              onClick={() => setDiet(d)}
            >
              {d}
            </Badge>
          ))}
          <Badge
            variant="outline"
            className={`px-4 py-1.5 rounded-full cursor-pointer text-sm flex-shrink-0 ${excludeAllergens.length > 0 ? 'bg-orange-100 text-orange-700 border-orange-300' : 'text-muted-foreground'}`}
            onClick={() => setShowAllergySheet(true)}
          >
            Allergies {excludeAllergens.length > 0 ? `(${excludeAllergens.length})` : ''}
          </Badge>
        </div>
      </div>

      <div className="px-6 mt-4 space-y-4">
        <Button
          className="w-full bg-secondary hover:bg-accent text-white rounded-[14px] h-12 shadow-md gap-2 font-semibold"
          onClick={() => generateProvisionList.mutate(
            { data: { week_start: weekStart } },
            {
              onSuccess: () => toast({ title: 'Grocery list generated!', description: 'Check your provision list.' }),
              onError: () => toast({ title: 'Failed to generate list', variant: 'destructive' }),
            }
          )}
          disabled={generateProvisionList.isPending}
        >
          <ShoppingBag size={18} />
          {generateProvisionList.isPending ? 'Generating...' : 'Generate Grocery List'}
        </Button>

        {weekDates.map((date, index) => {
          const isToday = index === 0;
          const dateStr = format(date, 'yyyy-MM-dd');
          const dayPlan = plans?.find(p => p.plan_date === dateStr);
          const dayKcal = getDayCalories(dayPlan, dayPlan);

          return (
            <Card key={index} className={`border-none shadow-sm overflow-hidden ${isToday ? 'ring-2 ring-primary' : ''}`}>
              <div className="bg-muted/30 px-4 py-3 flex justify-between items-center border-b border-border/50">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-foreground">{format(date, 'EEEE')}</span>
                  <span className="text-xs font-medium text-muted-foreground">{format(date, 'd MMM')}</span>
                  {isToday && (
                    <Badge className="bg-primary text-primary-foreground text-[10px] px-1.5 py-0">Today</Badge>
                  )}
                </div>
                {dayKcal > 0 && (
                  <div className="flex items-center gap-1 text-xs font-semibold text-orange-500">
                    <Flame size={13} />
                    {dayKcal} kcal
                  </div>
                )}
              </div>
              <div className="p-4 space-y-3">
                {MEAL_TYPES.map(mealType => {
                  const key = mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
                  const mealName = dayPlan?.[key];
                  const mealEntry = mealName ? MEAL_DB.find(m => m.name === mealName) : undefined;
                  const snackEntry = mealName && !mealEntry ? Object.values(SNACK_DB).flat().find(s => s.name === mealName) : undefined;
                  const kcal = mealEntry?.kcal ?? snackEntry?.kcal;
                  const addons = getAddonsFromPlan(dayPlan, mealType);
                  const addonTotal = addonKcalTotal(addons);
                  const addonCount = Object.keys(addons).length;

                  return (
                    <div key={mealType} className="flex justify-between items-center group">
                      <div
                        className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer hover:bg-muted/30 rounded-lg p-1 -mx-1 transition-colors"
                        onClick={() => openPicker(dateStr, mealType)}
                      >
                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider w-16 flex-shrink-0">
                          {mealType}
                        </span>
                        <div className="flex-1 min-w-0">
                          <span className={`text-sm font-medium truncate block ${!mealName ? 'text-muted-foreground/50' : 'text-foreground'}`}>
                            {mealName ?? `Tap to select ${mealType.toLowerCase()}`}
                          </span>
                          {(kcal || addonTotal > 0) && (
                            <span className="text-[10px] text-muted-foreground">
                              {kcal ? `${kcal}` : '0'}{addonTotal > 0 ? ` + ${addonTotal} add-ons` : ''} kcal
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={(e) => openAddonPanel(dateStr, mealType, e)}
                        className={`ml-2 flex items-center gap-0.5 rounded-full px-2 py-1 text-[10px] font-semibold transition-colors flex-shrink-0 ${addonCount > 0 ? 'bg-orange-100 text-orange-600' : 'text-muted-foreground/50 hover:text-muted-foreground hover:bg-muted/40'}`}
                        title="Add extras"
                      >
                        <Plus size={10} />
                        {addonCount > 0 ? `${addonCount}` : 'extras'}
                        <ChevronRight size={10} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div>

      <Sheet open={pickerOpen} onOpenChange={setPickerOpen}>
        <SheetContent side="bottom" className="rounded-t-[24px] max-h-[75vh]">
          <SheetHeader className="mb-4">
            <SheetTitle className="text-xl font-bold">
              {pickerTarget && `Select ${pickerTarget.mealType}`}
            </SheetTitle>
            {pickerTarget && (
              <p className="text-sm text-muted-foreground">
                {format(new Date(pickerTarget.date + 'T00:00:00'), 'EEEE, d MMMM')} · {culture} · {diet}
              </p>
            )}
          </SheetHeader>

          <ScrollArea className="h-[calc(75vh-140px)]">
            <div className="space-y-2 pr-2 pb-4">
              {mealOptions.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <p>No options for selected filters.</p>
                  <p className="text-sm mt-1">Try changing culture, diet, or allergy filters.</p>
                </div>
              ) : (
                mealOptions.map(meal => (
                  <button
                    key={meal.name}
                    onClick={() => selectMeal(meal.name)}
                    className="w-full text-left px-4 py-3 rounded-xl border border-border hover:bg-primary/10 hover:border-primary transition-colors"
                  >
                    <div className="flex justify-between items-center">
                      <span className="font-medium text-sm">{meal.name}</span>
                      <span className="text-xs text-muted-foreground font-semibold">{meal.kcal} kcal</span>
                    </div>
                    {meal.allergens.length > 0 && (
                      <div className="flex gap-1 mt-1 flex-wrap">
                        {meal.allergens.map(a => (
                          <span key={a} className="text-[10px] bg-orange-50 text-orange-600 border border-orange-200 px-1.5 py-0 rounded-full">{a}</span>
                        ))}
                      </div>
                    )}
                  </button>
                ))
              )}
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>

      <Sheet open={!!addonTarget} onOpenChange={open => { if (!open) setAddonTarget(null); }}>
        <SheetContent side="bottom" className="rounded-t-[24px] max-h-[85vh]">
          <SheetHeader className="mb-4">
            <SheetTitle className="text-xl font-bold">
              {addonTarget && `${addonTarget.mealType} Extras`}
            </SheetTitle>
            <p className="text-sm text-muted-foreground">Track additional food items and their calories.</p>
          </SheetHeader>

          <ScrollArea className="h-[calc(85vh-160px)]">
            <div className="space-y-4 pr-2 pb-6">
              {Object.keys(currentAddons).length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Added</p>
                  <div className="space-y-1.5">
                    {Object.entries(currentAddons).map(([name, kcal]) => (
                      <div key={name} className="flex items-center justify-between px-3 py-2 bg-orange-50 rounded-xl border border-orange-100">
                        <span className="text-sm font-medium">{name}</span>
                        <div className="flex items-center gap-3">
                          <span className="text-xs font-bold text-orange-600">{kcal} kcal</span>
                          <button onClick={() => removeAddon(name)} className="text-muted-foreground hover:text-destructive text-xs">✕</button>
                        </div>
                      </div>
                    ))}
                    <div className="text-xs text-right text-muted-foreground pt-1 font-semibold">
                      Total add-ons: {addonKcalTotal(currentAddons)} kcal
                    </div>
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Quick Add</p>
                <div className="grid grid-cols-2 gap-2">
                  {QUICK_ADDONS.filter(a => !currentAddons[a.name]).map(a => (
                    <button
                      key={a.name}
                      onClick={() => addQuickAddon(a.name, a.kcal)}
                      className="flex justify-between items-center px-3 py-2.5 rounded-xl border border-border bg-white hover:bg-primary/5 hover:border-primary transition-colors text-left"
                    >
                      <span className="text-sm font-medium">{a.name}</span>
                      <span className="text-xs text-muted-foreground ml-1 flex-shrink-0">{a.kcal} kcal</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Custom</p>
                <div className="flex gap-2">
                  <div className="flex-1">
                    <Label htmlFor="addon-name" className="sr-only">Item name</Label>
                    <Input id="addon-name" placeholder="Item name" value={customAddonName} onChange={e => setCustomAddonName(e.target.value)} className="rounded-[10px]" />
                  </div>
                  <div className="w-24">
                    <Label htmlFor="addon-kcal" className="sr-only">kcal</Label>
                    <Input id="addon-kcal" type="number" placeholder="kcal" value={customAddonKcal} onChange={e => setCustomAddonKcal(e.target.value)} className="rounded-[10px]" />
                  </div>
                  <Button
                    className="bg-secondary text-white rounded-[10px] px-3 h-10"
                    disabled={!customAddonName.trim() || !customAddonKcal}
                    onClick={addCustomAddon}
                  >
                    Add
                  </Button>
                </div>
              </div>
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>

      <Sheet open={showAllergySheet} onOpenChange={setShowAllergySheet}>
        <SheetContent side="bottom" className="rounded-t-[24px]">
          <SheetHeader className="mb-4">
            <SheetTitle className="text-xl font-bold">Allergy Filters</SheetTitle>
            <p className="text-sm text-muted-foreground">Select allergens to exclude from meal options.</p>
          </SheetHeader>
          <div className="flex flex-wrap gap-3 pb-6">
            {ALLERGY_OPTS.map(a => (
              <button
                key={a}
                onClick={() => toggleAllergen(a)}
                className={`px-5 py-2 rounded-full border text-sm font-semibold transition-colors ${excludeAllergens.includes(a) ? 'bg-orange-100 text-orange-700 border-orange-400' : 'bg-white text-foreground border-border'}`}
              >
                {a}
              </button>
            ))}
          </div>
          {excludeAllergens.length > 0 && (
            <button onClick={() => setExcludeAllergens([])} className="text-sm text-muted-foreground underline underline-offset-2">
              Clear all
            </button>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
