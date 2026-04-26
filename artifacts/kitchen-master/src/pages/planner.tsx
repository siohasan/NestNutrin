import React, { useState } from 'react';
import { useGetMealPlans, useUpsertMealPlan, useGenerateProvisionList } from '@workspace/api-client-react';
import { format, addDays } from 'date-fns';
import { ShoppingBag, Plus } from 'lucide-react';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useToast } from '@/hooks/use-toast';
import { MEAL_DB, SNACK_DB } from '@/lib/mealDB';

const CULTURES = ['South Indian', 'North Indian', 'Kerala', 'Bengali', 'Gujarati'];
const DIETS = ['Veg', 'Vegan', 'Non-Veg'];
const MEAL_TYPES = ['Breakfast', 'Lunch', 'Snack', 'Dinner'] as const;
type MealType = typeof MEAL_TYPES[number];

export default function Planner() {
  const [culture, setCulture] = useState('South Indian');
  const [diet, setDiet] = useState('Veg');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<{ date: string; mealType: MealType } | null>(null);

  const today = new Date();
  const weekDates = Array.from({ length: 7 }).map((_, i) => addDays(today, i));
  const weekStart = format(today, 'yyyy-MM-dd');
  const weekEnd = format(addDays(today, 6), 'yyyy-MM-dd');

  const { data: plans, refetch } = useGetMealPlans({ from: weekStart, to: weekEnd });
  const upsertMealPlan = useUpsertMealPlan();
  const generateProvisionList = useGenerateProvisionList();
  const { toast } = useToast();

  function getMealOptions(mealType: MealType): string[] {
    if (mealType === 'Snack') {
      return (SNACK_DB[culture] ?? []).map(s => s.name);
    }
    return MEAL_DB
      .filter(m => {
        if (m.culture !== culture || m.course !== mealType) return false;
        if (diet === 'Non-Veg') return true;
        if (diet === 'Vegan') return m.diet === 'Vegan';
        return m.diet !== 'Non-Veg';
      })
      .map(m => m.name);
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

        <div className="flex gap-2">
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
              </div>
              <div className="p-4 space-y-3">
                {MEAL_TYPES.map(mealType => {
                  const key = mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
                  const mealName = dayPlan?.[key];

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
                        <span className={`text-sm font-medium truncate ${!mealName ? 'text-muted-foreground/50' : 'text-foreground'}`}>
                          {mealName ?? `Tap to select ${mealType.toLowerCase()}`}
                        </span>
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
                  <p className="text-sm mt-1">Try changing culture or diet.</p>
                </div>
              ) : (
                mealOptions.map(meal => (
                  <button
                    key={meal}
                    onClick={() => selectMeal(meal)}
                    className="w-full text-left px-4 py-3 rounded-xl border border-border hover:bg-primary/10 hover:border-primary transition-colors font-medium text-sm"
                  >
                    {meal}
                  </button>
                ))
              )}
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>
    </div>
  );
}
