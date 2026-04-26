import React, { useState } from 'react';
import { useGetMealPlans, useUpsertMealPlan, useGenerateProvisionList } from '@workspace/api-client-react';
import { format, addDays } from 'date-fns';
import { Calendar, Plus, Edit2, ShoppingBag } from 'lucide-react';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useToast } from '@/hooks/use-toast';

const CULTURES = ['South Indian', 'North Indian', 'Kerala', 'Bengali', 'Gujarati'];
const DIETS = ['Vegetarian', 'Non-Veg', 'Vegan'];
const ALLERGIES = ['Gluten', 'Dairy', 'Nuts', 'Egg', 'Fish', 'Shellfish', 'Mustard'];

export default function Planner() {
  const [culture, setCulture] = useState('South Indian');
  const [diet, setDiet] = useState('Vegetarian');
  const [allergies, setAllergies] = useState<string[]>([]);
  
  const today = new Date();
  const weekDates = Array.from({ length: 7 }).map((_, i) => addDays(today, i));
  const weekStart = format(today, 'yyyy-MM-dd');
  const weekEnd = format(addDays(today, 6), 'yyyy-MM-dd');

  const { data: plans, isLoading } = useGetMealPlans({ from: weekStart, to: weekEnd });
  const { toast } = useToast();

  const toggleAllergy = (a: string) => {
    setAllergies(prev => prev.includes(a) ? prev.filter(x => x !== a) : [...prev, a]);
  };

  return (
    <div className="flex flex-col min-h-full pb-24 bg-background">
      <div className="bg-white px-6 pt-12 pb-4 shadow-sm sticky top-0 z-20">
        <h1 className="text-2xl font-bold mb-4">Meal Planner</h1>
        
        <div className="space-y-4">
          <ScrollArea className="w-full whitespace-nowrap">
            <div className="flex space-x-2 pb-2">
              {CULTURES.map(c => (
                <Badge 
                  key={c}
                  variant={culture === c ? 'default' : 'secondary'}
                  className={`px-4 py-1.5 rounded-full cursor-pointer text-sm font-medium ${culture === c ? 'bg-secondary text-white hover:bg-secondary/90' : 'bg-muted text-muted-foreground hover:bg-muted/80'}`}
                  onClick={() => setCulture(c)}
                >
                  {c}
                </Badge>
              ))}
            </div>
            <ScrollBar orientation="horizontal" className="hidden" />
          </ScrollArea>

          <ScrollArea className="w-full whitespace-nowrap">
            <div className="flex space-x-2 pb-2">
              {DIETS.map(d => (
                <Badge 
                  key={d}
                  variant={diet === d ? 'default' : 'outline'}
                  className={`px-3 py-1 rounded-full cursor-pointer text-xs ${diet === d ? 'bg-primary text-primary-foreground border-primary' : 'text-muted-foreground'}`}
                  onClick={() => setDiet(d)}
                >
                  {d}
                </Badge>
              ))}
              <div className="w-px h-6 bg-border mx-1 my-auto"></div>
              {ALLERGIES.map(a => (
                <Badge 
                  key={a}
                  variant={allergies.includes(a) ? 'destructive' : 'outline'}
                  className={`px-3 py-1 rounded-full cursor-pointer text-xs ${allergies.includes(a) ? '' : 'text-muted-foreground'}`}
                  onClick={() => toggleAllergy(a)}
                >
                  {a}
                </Badge>
              ))}
            </div>
            <ScrollBar orientation="horizontal" className="hidden" />
          </ScrollArea>
        </div>
      </div>

      <div className="px-6 mt-6 space-y-6">
        <Button className="w-full bg-secondary hover:bg-accent text-white rounded-[14px] h-12 shadow-md gap-2 font-semibold">
          <ShoppingBag size={18} /> Generate Provision List
        </Button>

        {weekDates.map((date, index) => {
          const isToday = index === 0;
          const dayPlan = plans?.find((p) => p.plan_date === format(date, 'yyyy-MM-dd'));
          return (
            <Card key={index} className={`border-none shadow-card overflow-hidden ${isToday ? 'ring-2 ring-primary' : ''}`}>
              <div className="bg-muted/30 px-4 py-3 flex justify-between items-center border-b border-border/50">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-foreground">{format(date, 'EEEE')}</span>
                  <span className="text-xs font-medium text-muted-foreground">{format(date, 'd MMM')}</span>
                  {isToday && <Badge className="bg-primary text-primary-foreground text-[10px] px-1.5 py-0">Today</Badge>}
                </div>
              </div>
              <div className="p-4 space-y-3">
                {(['Breakfast', 'Lunch', 'Snack', 'Dinner'] as const).map(mealType => {
                  const key = mealType.toLowerCase() as 'breakfast' | 'lunch' | 'snack' | 'dinner';
                  const mealName = dayPlan?.[key] || `Select ${mealType}`;
                  return (
                    <div key={mealType} className="flex justify-between items-center group">
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider w-16">{mealType}</span>
                        <span className={`text-sm font-medium truncate ${!dayPlan?.[key] ? 'text-muted-foreground/50' : 'text-foreground'}`}>
                          {mealName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 opacity-100">
                        <button className="p-1.5 text-muted-foreground hover:text-secondary rounded-md hover:bg-secondary/10 transition-colors">
                          <Plus size={16} />
                        </button>
                        <button className="p-1.5 text-muted-foreground hover:text-primary rounded-md hover:bg-primary/20 transition-colors">
                          <Edit2 size={16} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
