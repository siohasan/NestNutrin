import type { Ingredient } from '@/lib/ingredientApi';

// Lightweight hand-off used when the Home barcode sheet sends a resolved
// ingredient to the Kitchen or Price Book add form. Stored in sessionStorage
// so a wouter navigation can pick it up on the destination page's mount.

export interface IngredientPrefill {
  name: string;
  brand: string | null;
  category: string | null;
  defaultUnit: string | null;
  source: string;
}

const KITCHEN_KEY = 'nn.prefill.kitchen';
const PRICEBOOK_KEY = 'nn.prefill.pricebook';

export function ingredientToPrefill(ing: Ingredient): IngredientPrefill {
  return {
    name: ing.name,
    brand: ing.aliases?.[0] ?? null,
    category: ing.category,
    defaultUnit: ing.default_unit,
    source: ing.source,
  };
}

function write(key: string, value: IngredientPrefill): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage failures */
  }
}

function read(key: string): IngredientPrefill | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    sessionStorage.removeItem(key);
    return JSON.parse(raw) as IngredientPrefill;
  } catch {
    return null;
  }
}

export const setKitchenPrefill = (v: IngredientPrefill) => write(KITCHEN_KEY, v);
export const takeKitchenPrefill = () => read(KITCHEN_KEY);
export const setPricebookPrefill = (v: IngredientPrefill) =>
  write(PRICEBOOK_KEY, v);
export const takePricebookPrefill = () => read(PRICEBOOK_KEY);
