import { Progress } from '@/components/ui/progress';
import { Info, CheckCircle2, Sparkles } from 'lucide-react';
import { scoreRecipe } from '@/lib/nutrition';

export interface ScoreNutrition {
  cal?: number;
  protein?: number;
  fiber?: number;
  sodium?: number;
  gl?: number;
}

export interface ScoreUserProfile {
  weight_kg?: number | null;
  height_cm?: number | null;
  age?: number | null;
  gender?: string | null;
  health_goal?: string | null;
  health_conditions?: string[] | null;
}

/** Mood score returned by GET /api/recipes/:id/mood (mood-scoring engine). */
export interface MoodScore {
  /** 1-10 headline (per-100g, portion-fair). */
  score: number;
  /** Percentile vs the food database. */
  percentile: number;
  subScores: {
    antidepressant: number; // 0-100
    serotonin: number;      // 0-100
    dopamine: number;       // 0-100
  };
  /** Share of ingredients matched to the food database (0-1). */
  matchedRatio: number;
  /** True when enough ingredients matched for a confident score. */
  trusted: boolean;
  /** Top nutrients driving the per-100g score ("what's driving this score"). */
  contributors?: {
    key: string;
    label: string;
    amount: number;
    pctRDA: number;
  }[];
  disclaimer: string;
}

const MOOD_BARS: { key: keyof MoodScore['subScores']; label: string }[] = [
  { key: 'antidepressant', label: 'Antidepressant' },
  { key: 'serotonin', label: 'Serotonin' },
  { key: 'dopamine', label: 'Dopamine' },
];

/**
 * Shared Health Score card. Renders the personalized recipe score using the
 * v1 `scoreRecipe` model, and — when a `mood` result is supplied — a separate
 * Mood Score section. The two scores are kept independent: mood never folds into
 * the health overall. Returns null when neither section has data to show.
 */
export function HealthScoreCard({
  nutrition,
  userProfile,
  mood,
}: {
  nutrition?: ScoreNutrition | null;
  userProfile?: ScoreUserProfile | null;
  mood?: MoodScore | null;
}) {
  const showHealth = Boolean(userProfile && nutrition && nutrition.cal);
  const score = showHealth ? scoreRecipe({ nutrition: nutrition! }, userProfile!) : null;

  if (!score && !mood) return null;

  return (
    <div className="space-y-4">
      {score && (
        <>
          <div className="flex justify-between items-center bg-primary/20 p-4 rounded-xl">
            <div>
              <h4 className="font-bold text-lg">Health Score</h4>
              <p className="text-xs text-muted-foreground">Based on your profile</p>
            </div>
            <div className="w-16 h-16 rounded-full bg-white flex items-center justify-center shadow-sm border-4 border-secondary">
              <span className="text-xl font-bold text-secondary">{score.overall}/10</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <div className="flex justify-between mb-1"><span>GL</span> <span>{score.glScore}/10</span></div>
              <Progress value={score.glScore * 10} className="h-2" />
            </div>
            <div>
              <div className="flex justify-between mb-1"><span>Protein</span> <span>{score.proteinScore}/10</span></div>
              <Progress value={score.proteinScore * 10} className="h-2" />
            </div>
            <div>
              <div className="flex justify-between mb-1"><span>Fiber</span> <span>{score.fiberScore}/10</span></div>
              <Progress value={score.fiberScore * 10} className="h-2" />
            </div>
            <div>
              <div className="flex justify-between mb-1"><span>Satiety</span> <span>{score.satietyScore}/10</span></div>
              <Progress value={score.satietyScore * 10} className="h-2" />
            </div>
            <div>
              <div className="flex justify-between mb-1"><span>Calories</span> <span>{score.calScore}/10</span></div>
              <Progress value={score.calScore * 10} className="h-2" />
            </div>
            <div>
              <div className="flex justify-between mb-1"><span>Sodium</span> <span>{score.sodiumScore}/10</span></div>
              <Progress value={score.sodiumScore * 10} className="h-2" />
            </div>
          </div>

          {score.warnings.length > 0 && (
            <div className="bg-destructive/10 p-3 rounded-lg border border-destructive/20">
              <p className="font-semibold text-destructive text-sm mb-1 flex items-center gap-1"><Info size={14} /> Warnings</p>
              <ul className="text-xs space-y-1">
                {score.warnings.map((w, i) => <li key={i}>• {w}</li>)}
              </ul>
            </div>
          )}

          {score.swaps.length > 0 && (
            <div className="bg-primary/20 p-3 rounded-lg border border-primary/30">
              <p className="font-semibold text-secondary text-sm mb-1 flex items-center gap-1"><CheckCircle2 size={14} /> Smart Swaps</p>
              <ul className="text-xs space-y-1">
                {score.swaps.map((s, i) => <li key={i}>• {s}</li>)}
              </ul>
            </div>
          )}
        </>
      )}

      {mood && (
        <div className="space-y-3">
          <div className="flex justify-between items-center bg-accent/30 p-4 rounded-xl">
            <div>
              <h4 className="font-bold text-lg flex items-center gap-1.5">
                <Sparkles size={18} className="text-secondary" /> Mood Score
              </h4>
              <p className="text-[11px] text-muted-foreground">
                {mood.trusted
                  ? `Higher than ${mood.percentile}% of foods for mood support`
                  : 'Limited ingredient match — estimate only'}
              </p>
            </div>
            <div className="w-16 h-16 rounded-full bg-white flex items-center justify-center shadow-sm border-4 border-accent">
              <span className="text-xl font-bold text-secondary">{mood.score}/10</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm">
            {MOOD_BARS.map(({ key, label }) => (
              <div key={key}>
                <div className="flex justify-between mb-1"><span>{label}</span> <span>{mood.subScores[key]}/100</span></div>
                <Progress value={mood.subScores[key]} className="h-2" />
              </div>
            ))}
          </div>

          {mood.contributors && mood.contributors.length > 0 && (
            <div className="bg-accent/20 p-3 rounded-lg border border-accent/30">
              <p className="font-semibold text-secondary text-sm mb-2">What's driving this score?</p>
              <ul className="space-y-1.5">
                {mood.contributors.map((c) => (
                  <li key={c.key} className="flex items-center gap-2 text-xs">
                    <span className="w-20 shrink-0">{c.label}</span>
                    <Progress value={Math.min(100, c.pctRDA)} className="h-1.5 flex-1" />
                    <span className="w-20 shrink-0 text-right text-muted-foreground tabular-nums">
                      {c.amount} · {c.pctRDA}% RDA
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-[11px] leading-relaxed text-muted-foreground italic">{mood.disclaimer}</p>
        </div>
      )}
    </div>
  );
}
