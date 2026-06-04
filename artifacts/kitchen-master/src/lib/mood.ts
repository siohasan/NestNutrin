import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { MoodScore } from '@/components/HealthScoreCard';

/**
 * Fetch the MoodScore for a recipe from the mood-scoring engine. Resolves across
 * the catalog, imported and community recipe tables server-side. Uses the same
 * root-relative `/api/...` convention as the rest of the app so the Capacitor
 * native fetch rewrite and the web dev proxy both forward it correctly.
 */
export async function fetchMoodScore(recipeId: string): Promise<MoodScore> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token ?? '';
  const res = await fetch(`/api/recipes/${recipeId}/mood`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Mood score request failed (${res.status})`);
  return res.json() as Promise<MoodScore>;
}

/** React Query hook for a recipe's mood score; disabled until an id is present. */
export function useMoodScore(recipeId: string | null | undefined) {
  return useQuery({
    queryKey: ['mood-score', recipeId],
    queryFn: () => fetchMoodScore(recipeId!),
    enabled: !!recipeId,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}
