import { Smile, HeartPulse } from 'lucide-react';
import type { ScoreBasis } from '@/lib/nutrition';

// Reads the STORED mood_* columns — never recomputes. A score is only shown when
// it is trustworthy (matched_ratio >= 0.70); otherwise no badge is rendered.
export const MOOD_TRUST = 0.70;

export interface MoodRow {
  mood_score_100g?: number | null;
  mood_score_serving?: number | null;
  mood_matched_ratio?: number | null;
}

/**
 * Trustworthy stored mood score for the requested basis ('100g' or 'portion').
 * '100g' reads mood_score_100g; 'portion' reads mood_score_serving. Returns null
 * when the value is missing or the match ratio is below the trust threshold.
 */
export function trustedMoodScore(r: MoodRow, basis: ScoreBasis = '100g'): number | null {
  const s = basis === 'portion' ? r.mood_score_serving : r.mood_score_100g;
  if (typeof s !== 'number' || !Number.isFinite(s)) return null;
  const ratio = r.mood_matched_ratio;
  if (typeof ratio !== 'number' || ratio < MOOD_TRUST) return null;
  return s;
}

export function basisLabel(basis: ScoreBasis): string {
  return basis === 'portion' ? 'per portion' : 'per 100g';
}

// Same thresholds as MoodScoreStudio for visual consistency.
export function scoreColor(v: number): string {
  return v >= 6.5 ? '#7fae6b' : v >= 4 ? '#e8b53c' : '#d8694a';
}

// Back-compat alias — mood and health share the same 0-10 colour scale.
export const moodColor = scoreColor;

export function MoodBadge({ score, basis = '100g' }: { score: number; basis?: ScoreBasis }) {
  return (
    <span
      className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0"
      style={{ backgroundColor: moodColor(score) }}
      title={`Mood score (${basisLabel(basis)}, out of 10)`}
    >
      <Smile size={9} /> {score.toFixed(1)}
    </span>
  );
}

export function HealthBadge({ score, basis = 'portion' }: { score: number; basis?: ScoreBasis }) {
  return (
    <span
      className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0"
      style={{ backgroundColor: scoreColor(score) }}
      title={`Health score (personalized, ${basisLabel(basis)}, out of 10)`}
    >
      <HeartPulse size={9} /> {score.toFixed(1)}
    </span>
  );
}
