import React from 'react';

export type MealSlot = 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner';

export interface PendingPlannerPick {
  date: string;
  mealType: MealSlot;
  label?: string;
}

const KEY = 'nestnutrin:planner:pending-pick';
const EVENT = 'nestnutrin:planner-pending-pick-changed';

export function getPendingPlannerPick(): PendingPlannerPick | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingPlannerPick;
    if (!parsed?.date || !parsed?.mealType) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setPendingPlannerPick(pick: PendingPlannerPick): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(pick));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* ignore */
  }
}

export function clearPendingPlannerPick(): void {
  try {
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* ignore */
  }
}

export function usePendingPlannerPick(): PendingPlannerPick | null {
  const [pick, setPick] = React.useState<PendingPlannerPick | null>(() => getPendingPlannerPick());
  React.useEffect(() => {
    const sync = () => setPick(getPendingPlannerPick());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return pick;
}

export function formatPickLabel(pick: PendingPlannerPick): string {
  try {
    const d = new Date(pick.date + 'T00:00:00');
    const fmt = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    return `${fmt} · ${pick.mealType}`;
  } catch {
    return `${pick.date} · ${pick.mealType}`;
  }
}
