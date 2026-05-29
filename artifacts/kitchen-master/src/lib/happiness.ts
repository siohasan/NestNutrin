import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { HappinessScore } from '@/components/HealthScoreCard';

export type MoodTarget = 'calming' | 'energizing' | 'balanced';

/**
 * Fetch the HappinessScore (mood scoring) for a recipe. Resolves across the
 * catalog, imported and community recipe tables server-side. Uses the same
 * root-relative `/api/...` convention as the rest of the app so the Capacitor
 * native fetch rewrite and the web dev proxy both forward it correctly.
 */
export async function fetchHappiness(
  recipeId: string,
  mood: MoodTarget = 'balanced',
): Promise<HappinessScore> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token ?? '';
  const res = await fetch(
    `/api/recipes/${recipeId}/happiness?mood=${mood}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) throw new Error(`Happiness request failed (${res.status})`);
  return res.json() as Promise<HappinessScore>;
}

/** React Query hook for a recipe's mood score; disabled until an id is present. */
export function useHappiness(
  recipeId: string | null | undefined,
  mood: MoodTarget = 'balanced',
) {
  return useQuery({
    queryKey: ['happiness', recipeId, mood],
    queryFn: () => fetchHappiness(recipeId!, mood),
    enabled: !!recipeId,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}
