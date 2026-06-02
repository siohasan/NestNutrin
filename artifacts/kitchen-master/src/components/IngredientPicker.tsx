import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Search, Loader2, Sparkles } from 'lucide-react';
import {
  searchIngredients,
  isEstimated,
  type Ingredient,
} from '@/lib/ingredientApi';

interface Props {
  onSelect: (ing: Ingredient) => void;
  placeholder?: string;
  autoFocus?: boolean;
}

/**
 * Debounced search box over the shared ingredient library. Picking a result
 * calls onSelect with the full ingredient (nutrition included). Results sourced
 * from the AI estimator are tagged "estimated".
 */
export default function IngredientPicker({
  onSelect,
  placeholder = 'Search ingredients…',
  autoFocus,
}: Props) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Ingredient[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    const myId = ++reqId.current;
    const handle = setTimeout(() => {
      void (async () => {
        try {
          const rows = await searchIngredients(term);
          if (myId === reqId.current) setResults(rows);
        } catch (e) {
          if (myId === reqId.current)
            setError(e instanceof Error ? e.message : 'Search failed');
        } finally {
          if (myId === reqId.current) setLoading(false);
        }
      })();
    }, 300);
    return () => clearTimeout(handle);
  }, [q]);

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          autoFocus={autoFocus}
          className="pl-9 h-10 rounded-xl text-sm"
        />
        {loading && (
          <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-muted-foreground h-4 w-4" />
        )}
      </div>

      {error && <p className="text-[11px] text-destructive px-1">{error}</p>}

      {results.length > 0 && (
        <div className="max-h-64 overflow-y-auto rounded-xl border border-border/60 divide-y divide-border/40">
          {results.map((ing) => (
            <button
              key={ing.id}
              type="button"
              onClick={() => onSelect(ing)}
              className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-muted/40 active:bg-muted/60"
            >
              {ing.image_url ? (
                <img
                  src={ing.image_url}
                  alt=""
                  className="w-8 h-8 rounded-lg object-cover flex-shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center flex-shrink-0 text-[12px]">
                  🥫
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium truncate flex items-center gap-1.5">
                  {ing.name}
                  {isEstimated(ing.source) && (
                    <span className="inline-flex items-center gap-0.5 text-[8px] font-bold uppercase tracking-wide bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full flex-shrink-0">
                      <Sparkles size={8} /> estimated
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  {Math.round(ing.nutrition_per_100g?.kcal ?? 0)} kcal ·{' '}
                  {Math.round(ing.nutrition_per_100g?.protein ?? 0)}g protein /
                  100g
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {!loading && q.trim().length >= 2 && results.length === 0 && !error && (
        <p className="text-[11px] text-muted-foreground px-1">
          No matches. Try scanning a barcode to add it.
        </p>
      )}
    </div>
  );
}
