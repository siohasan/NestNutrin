import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, Sparkles, ShoppingBasket, Wallet, PackagePlus } from 'lucide-react';
import {
  isEstimated,
  sourceLabel,
  resolveIngredientByName,
  type BarcodeResult,
} from '@/lib/ingredientApi';
import {
  ingredientToPrefill,
  setKitchenPrefill,
  setPricebookPrefill,
  type IngredientPrefill,
} from '@/lib/ingredientPrefill';

interface Props {
  open: boolean;
  onClose: () => void;
  loading: boolean;
  result: BarcodeResult | null;
  error: string | null;
  scannedCode: string | null;
}

/**
 * Shows the outcome of a Home barcode scan: the resolved shared ingredient
 * with its per-100g nutrition, plus actions to send it to the Kitchen or
 * Price Book add form. When the product can't be resolved, offers manual
 * entry with the scanned barcode pre-filled.
 */
export default function BarcodeResultSheet({
  open,
  onClose,
  loading,
  result,
  error,
  scannedCode,
}: Props) {
  const [, navigate] = useLocation();

  // When the barcode isn't in any database, the user can type the product name
  // to estimate its nutrition. The resolved result is held locally and takes
  // precedence over the (not-found) prop result.
  const [manualName, setManualName] = useState('');
  const [resolving, setResolving] = useState(false);
  const [resolveErr, setResolveErr] = useState<string | null>(null);
  const [localResult, setLocalResult] = useState<BarcodeResult | null>(null);

  useEffect(() => {
    setLocalResult(null);
    setResolveErr(null);
    setManualName(result?.name ?? '');
  }, [scannedCode, result?.name]);

  const effective = localResult ?? result;
  const ing = effective?.ingredient;

  const handleResolve = async () => {
    const name = manualName.trim();
    if (name.length < 2) return;
    // A purely-numeric "name" is almost always the barcode pasted into the
    // wrong field — estimating nutrition for "7613035196155" yields a
    // meaningless number. Ask for the real product name instead.
    if (/^\d[\d\s-]*$/.test(name)) {
      setResolveErr(
        'Please type the product name (e.g. "Nescafé Gold"), not the barcode number.',
      );
      return;
    }
    setResolving(true);
    setResolveErr(null);
    try {
      const r = await resolveIngredientByName(name, scannedCode ?? undefined);
      if (r.found && r.ingredient) {
        setLocalResult(r);
      } else {
        setResolveErr(
          'Could not estimate nutrition for that name. Try a more specific product name, or add it manually below.',
        );
      }
    } catch (e) {
      setResolveErr(e instanceof Error ? e.message : 'Lookup failed');
    } finally {
      setResolving(false);
    }
  };

  const goKitchen = (prefill: IngredientPrefill) => {
    setKitchenPrefill(prefill);
    onClose();
    navigate('/app/kitchen');
  };
  const goPricebook = (prefill: IngredientPrefill) => {
    setPricebookPrefill(prefill);
    onClose();
    navigate('/app/pricebook');
  };

  // Manual-entry handoff when the product wasn't found: pre-fill the name (if
  // OFF returned one) so the user can finish adding it by hand.
  const manualPrefill = (): IngredientPrefill => ({
    name: manualName.trim() || result?.name || '',
    brand: null,
    category: null,
    defaultUnit: null,
    source: 'manual',
  });

  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[88vh] overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Scanned product</SheetTitle>
          <SheetDescription>
            {scannedCode ? `Barcode ${scannedCode}` : 'Resolving barcode…'}
          </SheetDescription>
        </SheetHeader>

        <div className="py-4 space-y-4">
          {loading && (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <Loader2 className="animate-spin text-emerald-600" size={28} />
              <p className="text-xs text-muted-foreground">
                Looking up nutrition…
              </p>
            </div>
          )}

          {!loading && error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-center">
              <p className="text-xs font-semibold text-rose-800">
                Lookup failed
              </p>
              <p className="text-[11px] text-rose-700">{error}</p>
            </div>
          )}

          {!loading && !error && effective && !effective.found && !ing && (
            <div className="space-y-3">
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-center">
                <p className="text-xs font-semibold text-amber-800">
                  Not in any database yet
                </p>
                <p className="text-[11px] text-amber-700">
                  {result?.name
                    ? `We found "${result.name}" but no nutrition.`
                    : 'This barcode isn’t recognised.'}{' '}
                  Enter the product name and we’ll estimate its nutrition and
                  save it to the shared library.
                </p>
              </div>

              <div className="space-y-2">
                <Input
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="e.g. Tomato Ketchup"
                  className="h-11 rounded-xl"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleResolve();
                  }}
                />
                <Button
                  className="w-full h-11 bg-emerald-600 hover:bg-emerald-700"
                  disabled={resolving || manualName.trim().length < 2}
                  onClick={() => void handleResolve()}
                >
                  {resolving ? (
                    <Loader2 className="animate-spin" size={16} />
                  ) : (
                    <>
                      <Sparkles size={15} className="mr-1.5" /> Look up nutrition
                    </>
                  )}
                </Button>
                {resolveErr && (
                  <p className="text-[11px] text-rose-700 px-1">{resolveErr}</p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="h-px flex-1 bg-border/60" />
                <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  or add by hand
                </span>
                <div className="h-px flex-1 bg-border/60" />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  className="h-11"
                  onClick={() => goKitchen(manualPrefill())}
                >
                  <ShoppingBasket size={15} className="mr-1.5" /> Add to Kitchen
                </Button>
                <Button
                  variant="outline"
                  className="h-11"
                  onClick={() => goPricebook(manualPrefill())}
                >
                  <Wallet size={15} className="mr-1.5" /> Add to Price Book
                </Button>
              </div>
            </div>
          )}

          {!loading && !error && ing && (
            <div className="space-y-4">
              <div className="flex gap-3 items-center">
                {ing.image_url ? (
                  <img
                    src={ing.image_url}
                    alt=""
                    className="w-16 h-16 rounded-xl object-cover flex-shrink-0 border border-border/40"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-muted flex items-center justify-center flex-shrink-0 text-2xl">
                    🥫
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold leading-tight">{ing.name}</p>
                  {ing.aliases?.[0] && (
                    <p className="text-[11px] text-muted-foreground truncate">
                      {ing.aliases[0]}
                    </p>
                  )}
                  <span className="inline-flex items-center gap-1 mt-1 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {isEstimated(ing.source) && (
                      <Sparkles size={9} className="text-amber-500" />
                    )}
                    {sourceLabel(ing.source)}
                  </span>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Per 100g
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { l: 'kcal', v: Math.round(ing.nutrition_per_100g?.kcal ?? 0) },
                    { l: 'Protein', v: `${Math.round(ing.nutrition_per_100g?.protein ?? 0)}g` },
                    { l: 'Carbs', v: `${Math.round(ing.nutrition_per_100g?.carbs ?? 0)}g` },
                    { l: 'Fat', v: `${Math.round(ing.nutrition_per_100g?.fat ?? 0)}g` },
                  ].map((m) => (
                    <div
                      key={m.l}
                      className="rounded-lg bg-muted/40 border border-border/40 px-1 py-1.5 text-center"
                    >
                      <p className="text-[13px] font-black leading-none tabular-nums">
                        {m.v}
                      </p>
                      <p className="text-[8px] uppercase tracking-wide text-muted-foreground mt-0.5">
                        {m.l}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <Button
                  className="h-11 bg-emerald-600 hover:bg-emerald-700"
                  onClick={() => goKitchen(ingredientToPrefill(ing))}
                >
                  <PackagePlus size={15} className="mr-1.5" /> Add to Kitchen
                </Button>
                <Button
                  variant="outline"
                  className="h-11"
                  onClick={() => goPricebook(ingredientToPrefill(ing))}
                >
                  <Wallet size={15} className="mr-1.5" /> Add to Price Book
                </Button>
              </div>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
