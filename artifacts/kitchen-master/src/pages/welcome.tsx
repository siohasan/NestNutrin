import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { Sparkles, Quote, ArrowRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

const BASE_PATH = import.meta.env.BASE_URL ?? '/';
const API_PREFIX = BASE_PATH.endsWith('/') ? BASE_PATH.slice(0, -1) : BASE_PATH;

type HealthQuote = {
  id: string;
  quote: string;
  author: string | null;
  category: string | null;
};

const CATEGORY_EMOJI: Record<string, string> = {
  food: '🥗',
  wellness: '💚',
  family: '👨‍👩‍👧',
  sustainability: '🌱',
};

export default function Welcome() {
  const [, setLocation] = useLocation();
  const [quote, setQuote] = useState<HealthQuote | null>(null);
  const [loading, setLoading] = useState(true);
  const nextRoute = sessionStorage.getItem('nn_post_welcome') || '/app/home';

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_PREFIX}/api/health-quotes/random`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (!cancelled) { setQuote(d); setLoading(false); } })
      .catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const handleContinue = () => {
    sessionStorage.setItem('nn_welcome_shown', '1');
    sessionStorage.removeItem('nn_post_welcome');
    setLocation(nextRoute);
  };

  const emoji = quote?.category ? CATEGORY_EMOJI[quote.category] || '✨' : '✨';

  return (
    <div className="min-h-[100dvh] w-full bg-gradient-to-br from-primary via-primary to-secondary/20 flex flex-col p-6 relative overflow-hidden">
      <div className="absolute top-[-15%] right-[-15%] w-[280px] h-[280px] bg-secondary/20 rounded-full blur-3xl" />
      <div className="absolute bottom-[-15%] left-[-15%] w-[280px] h-[280px] bg-white/15 rounded-full blur-3xl" />

      <div className="z-10 flex flex-col items-center pt-10 animate-in fade-in duration-500">
        <div className="w-16 h-16 rounded-full overflow-hidden shadow-lg bg-white mb-3">
          <img src="/logo.png" alt="NestNutrin" className="w-full h-full object-contain" />
        </div>
        <div className="flex items-center gap-1.5 text-foreground/70 text-xs font-medium uppercase tracking-wider">
          <Sparkles size={14} className="text-secondary" />
          Today's Inspiration
        </div>
      </div>

      <div className="z-10 flex-1 flex items-center justify-center">
        {loading ? (
          <Loader2 className="w-8 h-8 text-secondary animate-spin" />
        ) : quote ? (
          <div className="bg-white/95 backdrop-blur rounded-3xl p-7 shadow-2xl max-w-sm w-full animate-in slide-in-from-bottom-6 fade-in duration-700">
            <div className="text-5xl mb-3 text-center">{emoji}</div>
            <Quote className="w-7 h-7 text-secondary mb-3 mx-auto" strokeWidth={2.5} />
            <p className="text-foreground text-lg leading-relaxed font-medium text-center mb-5 italic">
              "{quote.quote}"
            </p>
            {quote.author && (
              <p className="text-muted-foreground text-sm text-center font-semibold">
                — {quote.author}
              </p>
            )}
            {quote.category && (
              <div className="flex justify-center mt-4">
                <span className="text-xs px-3 py-1 rounded-full bg-secondary/10 text-secondary font-semibold uppercase tracking-wide">
                  {quote.category}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white/95 rounded-3xl p-7 shadow-xl text-center max-w-sm">
            <p className="text-foreground font-medium">Welcome to NestNutrin!</p>
            <p className="text-muted-foreground text-sm mt-2">Smart meals for a healthier family.</p>
          </div>
        )}
      </div>

      <div className="z-10 pb-4">
        <Button
          onClick={handleContinue}
          className="w-full h-14 rounded-2xl text-base font-bold bg-secondary hover:bg-secondary/90 text-white shadow-lg flex items-center justify-center gap-2"
        >
          Continue <ArrowRight size={20} />
        </Button>
        <p className="text-center text-foreground/60 text-xs mt-3">
          Eat well • Plan smart • Waste less
        </p>
      </div>
    </div>
  );
}
