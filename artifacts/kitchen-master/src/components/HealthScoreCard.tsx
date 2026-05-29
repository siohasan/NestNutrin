import { Progress } from '@/components/ui/progress';
import { Info, CheckCircle2 } from 'lucide-react';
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

/**
 * Shared Health Score card. Renders the personalized recipe score using the
 * v1 `scoreRecipe` model. Returns null when there is no usable nutrition data
 * (no calories) or no household profile to personalize against.
 */
export function HealthScoreCard({
  nutrition,
  userProfile,
}: {
  nutrition?: ScoreNutrition | null;
  userProfile?: ScoreUserProfile | null;
}) {
  if (!userProfile) return null;
  if (!nutrition || !nutrition.cal) return null;

  const score = scoreRecipe({ nutrition }, userProfile);

  return (
    <div className="space-y-4">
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
    </div>
  );
}
