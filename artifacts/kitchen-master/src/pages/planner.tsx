import React, { useState } from 'react';
import { useGetMealPlans, useUpsertMealPlan, useGenerateProvisionList } from '@workspace/api-client-react';
import { format, addDays } from 'date-fns';
import { ShoppingBag, Plus, Flame } from 'lucide-react';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useToast } from '@/hooks/use-toast';
import { MEAL_DB, SNACK_DB } from '@/lib/mealDB';

const CULTURES = ['South Indian', 'North Indian', 'Kerala', 'Bengali', 'Gujarati'];
const DIETS = ['Veg', 'Vegan', 'Non-Veg'];
const ALLERGY_OPTS = ['Gluten', 'Dairy', 'Nuts', 'Soy', 'Egg'];
const MEAL_TYPES = ['Breakfast', 'Lunch', 'Snack', 'Dinner'] as const;
type MealType = typeof MEAL_TYPES[number];

export default function Planner() {
  const [culture, setCulture] = useState('South Indian');
  const [diet, setDiet] = useState('Veg');
  const [excludeAllergens, setExcludeAllergens] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<{ date: string; mealType: MealType } | null>(null);
  const [showAllergySheet, setShowAllergySheet] = useState(false);

  const today = new Date();
  const weekDates = Array.from({ length: 7 }).map((_, i) => addDays(today, i));
  const weekStart = format(today, 'yyyy-MM-dd');
  const weekEnd = format(addDays(today, 6), 'yyyy-MM-dd');

  const { data: plans, refetch } = useGetMealPlans({ from: weekStart, to: weekEnd });
  const upsertMealPlan = useUpsertMealPlan();
  const generateProvisionList = useGenerateProvisionList();
  const { toast } = useToast();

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
          // Veg: exclude Non-Veg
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

  function selectMeal(mealName: string) {
    if (!pickerTarget) return;
    const key = pickerTarget.mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
    upsertMealPlan.mutate(
      {
        data: {
          plan_date: pickerTarget.date,
          [key]: mealName,
        }
      },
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

  function handleGenerateProvisionList() {
    generateProvisionList.mutate(
      { data: { week_start: weekStart } },
      {
        onSuccess: () => {
          toast({ title: 'Grocery list generated!', description: 'Check your provision list.' });
        },
        onError: () => {
          toast({ title: 'Failed to generate list', variant: 'destructive' });
        },
      }
    );
  }

  function getDayCalories(dayPlan: { breakfast?: string | null; lunch?: string | null; snack?: string | null; dinner?: string | null } | undefined): number {
    let total = 0;
    for (const mType of MEAL_TYPES) {
      const key = mType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
      const mealName = dayPlan?.[key];
      if (!mealName) continue;
      const found = MEAL_DB.find(m => m.name === mealName);
      if (found) total += found.kcal;
      else {
        const snack = Object.values(SNACK_DB).flat().find(s => s.name === mealName);
        if (snack) total += snack.kcal;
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
          onClick={handleGenerateProvisionList}
          disabled={generateProvisionList.isPending}
        >
          <ShoppingBag size={18} />
          {generateProvisionList.isPending ? 'Generating...' : 'Generate Grocery List'}
        </Button>

        {weekDates.map((date, index) => {
          const isToday = index === 0;
          const dateStr = format(date, 'yyyy-MM-dd');
          const dayPlan = plans?.find(p => p.plan_date === dateStr);
          const dayKcal = dayPlan ? getDayCalories(dayPlan) : 0;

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

                  return (
                    <div
                      key={mealType}
                      className="flex justify-between items-center group cursor-pointer hover:bg-muted/30 rounded-lg p-1 -mx-1 transition-colors"
                      onClick={() => openPicker(dateStr, mealType)}
                    >
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider w-16 flex-shrink-0">
                          {mealType}
                        </span>
                        <div className="flex-1 min-w-0">
                          <span className={`text-sm font-medium truncate block ${!mealName ? 'text-muted-foreground/50' : 'text-foreground'}`}>
                            {mealName ?? `Tap to select ${mealType.toLowerCase()}`}
                          </span>
                          {kcal && (
                            <span className="text-[10px] text-muted-foreground">{kcal} kcal</span>
                          )}
                        </div>
                      </div>
                      <Plus size={16} className="text-muted-foreground flex-shrink-0 ml-2" />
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
            <button
              onClick={() => setExcludeAllergens([])}
              className="text-sm text-muted-foreground underline underline-offset-2"
            >
              Clear all
            </button>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
