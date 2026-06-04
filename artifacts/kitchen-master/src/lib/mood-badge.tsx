import { Smile, HeartPulse } from 'lucide-react';

// Reads the STORED mood_* columns — never recomputes. A score is only shown when
// it is trustworthy (matched_ratio >= 0.70); otherwise no badge is rendered.
export const MOOD_TRUST = 0.70;

export interface MoodRow {
  mood_score_100g?: number | null;
  mood_matched_ratio?: number | null;
}

export function trustedMoodScore(r: MoodRow): number | null {
  const s = r.mood_score_100g;
  if (typeof s !== 'number' || !Number.isFinite(s)) return null;
  const ratio = r.mood_matched_ratio;
  if (typeof ratio !== 'number' || ratio < MOOD_TRUST) return null;
  return s;
}

// Same thresholds as MoodScoreStudio for visual consistency.
export function scoreColor(v: number): string {
  return v >= 6.5 ? '#7fae6b' : v >= 4 ? '#e8b53c' : '#d8694a';
}

// Back-compat alias — mood and health share the same 0-10 colour scale.
export const moodColor = scoreColor;

export function MoodBadge({ score }: { score: number }) {
  return (
    <span
      className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0"
      style={{ backgroundColor: moodColor(score) }}
      title="Mood score (per 100g, out of 10)"
    >
      <Smile size={9} /> {score.toFixed(1)}
    </span>
  );
}

export function HealthBadge({ score }: { score: number }) {
  return (
    <span
      className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0"
      style={{ backgroundColor: scoreColor(score) }}
      title="Health score (personalized, out of 10)"
    >
      <HeartPulse size={9} /> {score.toFixed(1)}
    </span>
  );
}
