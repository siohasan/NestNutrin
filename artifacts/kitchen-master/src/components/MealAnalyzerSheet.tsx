import React, { useState, useRef, useCallback } from 'react';
import { Camera, Upload, X, Flame, Loader2, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';
import { splitDataUrl } from '@/lib/image-upload';

interface NutritionItem {
  name: string;
  portion: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

interface MealAnalysis {
  dish_name: string;
  emoji: string;
  description: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sugar_g: number;
  sodium_mg: number;
  items: NutritionItem[];
  health_note: string;
}

async function compressImage(dataUrl: string, maxEdge = 2000, quality = 0.72): Promise<string> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = dataUrl;
    });
    const longest = Math.max(img.width, img.height);
    const scale = Math.min(1, maxEdge / longest);
    // Already small in both dimensions and bytes — leave it untouched.
    if (scale >= 1 && dataUrl.length < 1_200_000) return dataUrl;
    const w = Math.round(img.width * scale);
    const h = Math.round(img.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return dataUrl;
  }
}

function MacroBar({ label, value, max, color, unit = 'g' }: {
  label: string; value: number; max: number; color: string; unit?: string;
}) {
  const pct = Math.min(100, Math.round((value / max) * 100));
  return (
    <div className="space-y-1">
      <div className="flex justify-between items-center">
        <span className="text-xs font-semibold text-muted-foreground">{label}</span>
        <span className="text-xs font-bold">{value}{unit}</span>
      </div>
      <div className="h-2.5 bg-muted rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-700 ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function NutritionCard({ result, onReset }: { result: MealAnalysis; onReset: () => void }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="flex flex-col h-full">
      {/* Hero */}
      <div className="bg-gradient-to-br from-[#1B5E20] to-[#2E7D32] px-5 pt-6 pb-5 flex-shrink-0 relative overflow-hidden">
        <div className="absolute right-[-16px] top-[-16px] text-[120px] opacity-10 leading-none select-none">
          {result.emoji}
        </div>
        <div className="relative z-10">
          <div className="text-5xl mb-2">{result.emoji}</div>
          <h2 className="text-xl font-bold text-white leading-tight">{result.dish_name}</h2>
          <p className="text-sm text-white/70 mt-1 leading-relaxed">{result.description}</p>

          <div className="mt-4 flex items-center gap-3">
            <div className="bg-white/20 rounded-2xl px-4 py-2.5 flex items-center gap-2">
              <Flame size={20} className="text-orange-300" />
              <div>
                <p className="text-2xl font-black text-white leading-none">{result.calories}</p>
                <p className="text-[10px] text-white/60 font-semibold uppercase tracking-wide">kcal</p>
              </div>
            </div>
            <div className="text-white/60 text-xs leading-relaxed flex-1">
              {result.health_note}
            </div>
          </div>
        </div>
      </div>

      {/* Macros */}
      <div className="px-5 py-5 flex-shrink-0 space-y-3 border-b border-border">
        <h3 className="font-bold text-sm">Nutrition Breakdown</h3>
        <MacroBar label="Protein" value={Math.round(result.protein_g)} max={60} color="bg-blue-500" />
        <MacroBar label="Carbs" value={Math.round(result.carbs_g)} max={300} color="bg-[#E65100]" />
        <MacroBar label="Fat" value={Math.round(result.fat_g)} max={80} color="bg-amber-400" />
        <MacroBar label="Fiber" value={Math.round(result.fiber_g)} max={30} color="bg-emerald-500" />

        <div className="grid grid-cols-3 gap-2 pt-1">
          {[
            { label: 'Sugar', val: `${Math.round(result.sugar_g)}g` },
            { label: 'Sodium', val: `${result.sodium_mg}mg` },
            { label: 'Cal/100g', val: `~${Math.round(result.calories * 0.4)}` },
          ].map(({ label, val }) => (
            <div key={label} className="bg-muted/50 rounded-xl p-2.5 text-center">
              <p className="text-xs font-bold">{val}</p>
              <p className="text-[9px] text-muted-foreground font-medium uppercase tracking-wider">{label}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Item breakdown toggle */}
      {result.items?.length > 0 && (
        <div className="px-5 py-4 flex-shrink-0">
          <button
            onClick={() => setExpanded(e => !e)}
            className="w-full flex items-center justify-between text-sm font-bold text-foreground"
          >
            <span>Item Breakdown ({result.items.length})</span>
            {expanded ? <ChevronUp size={16} className="text-muted-foreground" /> : <ChevronDown size={16} className="text-muted-foreground" />}
          </button>
          {expanded && (
            <div className="mt-3 space-y-2">
              {result.items.map((item, i) => (
                <div key={i} className="bg-muted/40 rounded-xl px-3 py-2.5 flex items-center justify-between">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">{item.name}</p>
                    <p className="text-[10px] text-muted-foreground">{item.portion}</p>
                  </div>
                  <div className="text-right flex-shrink-0 ml-3">
                    <p className="text-sm font-bold text-[#E65100]">{item.calories} kcal</p>
                    <p className="text-[10px] text-muted-foreground">P:{Math.round(item.protein_g)}g C:{Math.round(item.carbs_g)}g F:{Math.round(item.fat_g)}g</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex-1" />

      {/* Reset */}
      <div className="px-5 pb-6 pt-3 flex-shrink-0">
        <Button
          onClick={onReset}
          variant="outline"
          className="w-full h-11 rounded-2xl border-secondary/40 text-secondary font-semibold gap-2"
        >
          <RefreshCw size={15} /> Analyze Another Meal
        </Button>
      </div>
    </div>
  );
}

interface Props { open: boolean; onClose: () => void; }

export default function MealAnalyzerSheet({ open, onClose }: Props) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<MealAnalysis | null>(null);

  const reset = useCallback(() => {
    setPreview(null);
    setResult(null);
    setLoading(false);
  }, []);

  const handleClose = useCallback(() => {
    reset();
    onClose();
  }, [reset, onClose]);

  const analyze = useCallback(async (dataUrl: string) => {
    setPreview(dataUrl);
    setLoading(true);
    setResult(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token ?? '';
      const res = await fetch('/api/meal/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(splitDataUrl(dataUrl)),
      });
      const json = await res.json() as MealAnalysis & { error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Analysis failed');
      setResult(json);
    } catch (e) {
      toast({ title: (e as Error).message, variant: 'destructive' });
      setPreview(null);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const handleFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      void (async () => {
        const compressed = await compressImage(dataUrl);
        void analyze(compressed);
      })();
    };
    reader.readAsDataURL(file);
  }, [analyze]);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = '';
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && handleClose()}>
      <DialogContent className="max-w-[390px] h-[88vh] p-0 overflow-hidden flex flex-col rounded-t-[24px]">
        <DialogTitle className="sr-only">Meal Nutrition Analyzer</DialogTitle>

        {/* Header bar */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-border flex-shrink-0">
          <div>
            <p className="font-bold text-base">📸 Snap & Analyze</p>
            <p className="text-[11px] text-muted-foreground">AI-powered nutrition from your meal photo</p>
          </div>
          <button onClick={handleClose} className="text-muted-foreground hover:text-foreground p-1">
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain">
          {result ? (
            <NutritionCard result={result} onReset={reset} />
          ) : loading ? (
            <div className="flex flex-col items-center justify-center h-full gap-6 px-8 text-center">
              {preview && (
                <div className="w-32 h-32 rounded-2xl overflow-hidden shadow-lg ring-4 ring-secondary/20">
                  <img src={preview} alt="meal" className="w-full h-full object-cover" />
                </div>
              )}
              <div className="flex flex-col items-center gap-3">
                <div className="relative">
                  <div className="w-16 h-16 rounded-full bg-secondary/10 flex items-center justify-center">
                    <Loader2 size={32} className="animate-spin text-secondary" />
                  </div>
                  <div className="absolute -top-1 -right-1 text-2xl animate-bounce">🍽️</div>
                </div>
                <div>
                  <p className="font-bold text-base">Analyzing your meal…</p>
                  <p className="text-sm text-muted-foreground mt-1">Calculating calories & macros</p>
                </div>
              </div>
            </div>
          ) : (
            /* Upload prompt */
            <div className="flex flex-col items-center justify-center h-full gap-6 px-8 text-center">
              <div className="text-7xl mb-2">🥘</div>
              <div>
                <h3 className="font-bold text-lg mb-1">Photo se Nutrition Jaano</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Take or upload a photo of any meal to instantly see calories, protein, carbs, fat, and more.
                </p>
              </div>

              <div className="w-full space-y-3">
                {/* Camera */}
                <Button
                  onClick={() => cameraRef.current?.click()}
                  className="w-full h-14 rounded-2xl bg-secondary hover:bg-secondary/90 text-white font-bold text-base gap-3 shadow-md"
                >
                  <Camera size={22} /> Take a Photo
                </Button>
                <input
                  ref={cameraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={onFileChange}
                />

                {/* Gallery */}
                <Button
                  onClick={() => fileRef.current?.click()}
                  variant="outline"
                  className="w-full h-12 rounded-2xl border-secondary/30 text-secondary font-semibold gap-2 hover:bg-secondary/5"
                >
                  <Upload size={18} /> Choose from Gallery
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={onFileChange}
                />
              </div>

              <div className="bg-primary/10 rounded-2xl px-4 py-3 w-full text-left">
                <p className="text-[11px] font-semibold text-foreground mb-1">Works great for:</p>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Dal, sabzi, roti, rice, thali, salads, snacks, restaurant meals, home-cooked food, and more.
                </p>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
