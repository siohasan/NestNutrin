import { supabase } from '@/lib/supabase';

// Per-100g nutrition stored on every shared ingredient. sodium is in mg,
// everything else in grams (kcal is energy).
export interface IngredientNutrition {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  sodium: number;
}

export type IngredientSource =
  | 'openfoodfacts'
  | 'fallback'
  | 'gemini-estimate'
  | string;

export interface Ingredient {
  id: string;
  name: string;
  aliases: string[];
  category: string | null;
  default_unit: string | null;
  serving_size: string | null;
  nutrition_per_100g: IngredientNutrition;
  barcodes: string[];
  image_url: string | null;
  source: IngredientSource;
  created_by: string | null;
  created_at: string;
}

export interface BarcodeResult {
  found: boolean;
  source?: IngredientSource;
  ingredient?: Ingredient;
  code?: string;
  name?: string;
}

async function getToken(): Promise<string> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token ?? '';
}

async function apiGet<T>(path: string): Promise<T> {
  const token = await getToken();
  const res = await fetch(path, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((err as { error?: string }).error ?? res.statusText);
  }
  return res.json() as Promise<T>;
}

/** Fuzzy search the shared ingredient library (trigram + alias match). */
export function searchIngredients(q: string): Promise<Ingredient[]> {
  return apiGet<Ingredient[]>(
    `/api/ingredients/search?q=${encodeURIComponent(q)}`,
  );
}

/** Resolve a scanned/typed barcode to a shared ingredient. */
export function lookupBarcode(code: string): Promise<BarcodeResult> {
  return apiGet<BarcodeResult>(`/api/barcode/${encodeURIComponent(code)}`);
}

/** True when nutrition was AI-estimated rather than sourced from a database. */
export function isEstimated(src: IngredientSource | undefined): boolean {
  return src === 'gemini-estimate';
}

/** Human label for an ingredient's data source. */
export function sourceLabel(src: IngredientSource | undefined): string {
  switch (src) {
    case 'openfoodfacts':
      return 'Open Food Facts';
    case 'fallback':
      return 'Nutrition database';
    case 'gemini-estimate':
      return 'AI estimate';
    default:
      return 'Library';
  }
}
