import { Check } from 'lucide-react';
import {
  COMMUNITY_CATEGORIES,
  STAPLE_ITEMS,
  MEASURE_BASIS_OPTIONS,
  MEASURE_BASIS_LABEL,
  type MeasureBasis,
} from '@/lib/communityCategories';

/**
 * Multi-select category picker for the Community area (Create + AI Import).
 * A dish can belong to MANY categories, so every chip is an independent toggle
 * that accumulates into the `selected` array. Groups come straight from the
 * single source of truth in lib/communityCategories.ts.
 */
export function CategoryPicker({
  selected,
  onToggle,
}: {
  selected: string[];
  onToggle: (category: string) => void;
}) {
  return (
    <div className="space-y-3">
      {COMMUNITY_CATEGORIES.map(group => (
        <div key={group.key}>
          <p className="text-[11px] font-semibold text-muted-foreground mb-1.5 flex items-center gap-1">
            <span>{group.emoji}</span> {group.label}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {group.items.map(item => {
              const on = selected.includes(item);
              const staple = STAPLE_ITEMS.includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => onToggle(item)}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                    on
                      ? 'bg-secondary text-white border-secondary'
                      : staple
                        ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                        : 'bg-background text-foreground border-input hover:bg-muted'
                  }`}
                >
                  {on && <Check size={10} className="inline mr-0.5 -mt-0.5" />}
                  {item}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Selector for how a staple recipe is measured (per 100g / per tbsp). Only shown
 * when a kitchen-staple category is selected — regular dishes stay per-serving.
 */
export function MeasureBasisSelector({
  value,
  onChange,
}: {
  value: MeasureBasis;
  onChange: (basis: MeasureBasis) => void;
}) {
  // Staples aren't eaten "per serving", so offer the two batch-based bases.
  const options = MEASURE_BASIS_OPTIONS.filter(o => o !== 'per_serving');
  return (
    <div className="flex gap-1.5">
      {options.map(o => (
        <button
          key={o}
          type="button"
          onClick={() => onChange(o)}
          className={`flex-1 px-2 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
            value === o
              ? 'bg-secondary text-white border-secondary'
              : 'bg-background text-foreground border-input hover:bg-muted'
          }`}
        >
          {MEASURE_BASIS_LABEL[o]}
        </button>
      ))}
    </div>
  );
}
