// Activation onboarding. Our real usage data showed the retention cliff is
// right after signup: most people add family members, land on a blank home,
// and never come back. This card gives new users an obvious next step and a
// sense of progress, and disappears once they've reached first value.
import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { Check, ChevronRight, Sparkles, Users, CalendarCheck, ShoppingCart, Bell } from 'lucide-react';
import { track } from '@/lib/analytics';
import { isNativePlatform, enableMealReminders, mealRemindersEnabled } from '@/lib/native';

interface GetStartedProps {
  hasMembers: boolean;
  hasTodayPlan: boolean;
  hasShoppingList: boolean;
  loading: boolean;
}

type Step = {
  key: string;
  label: string;
  hint: string;
  icon: typeof Users;
  done: boolean;
  onGo: () => void | Promise<void>;
  cta: string;
};

export default function GetStarted({ hasMembers, hasTodayPlan, hasShoppingList, loading }: GetStartedProps) {
  const [, setLocation] = useLocation();
  const native = isNativePlatform();
  const [remindersOn, setRemindersOn] = useState(false);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try { return localStorage.getItem('nn-getstarted-dismissed') === '1'; } catch { return false; }
  });

  useEffect(() => {
    if (native) mealRemindersEnabled().then(setRemindersOn).catch(() => {});
  }, [native]);

  const steps: Step[] = [
    {
      key: 'members', label: 'Add your family', hint: 'So plans & portions fit everyone',
      icon: Users, done: hasMembers, cta: 'Add',
      onGo: () => { track('onboarding_step', { step: 'members' }); setLocation('/app/profile'); },
    },
    {
      key: 'plan', label: 'Plan today’s meals', hint: 'Auto-generate a balanced day',
      icon: CalendarCheck, done: hasTodayPlan, cta: 'Plan',
      onGo: () => { track('onboarding_step', { step: 'plan' }); setLocation('/app/planner'); },
    },
    {
      key: 'shop', label: 'Build a smart shopping list', hint: 'Turn your plan into a grocery list',
      icon: ShoppingCart, done: hasShoppingList, cta: 'Open',
      onGo: () => { track('onboarding_step', { step: 'shop' }); setLocation('/app/shop'); },
    },
    // Native-only: the daily return hook. Opt-in reminders bring people back.
    ...(native ? [{
      key: 'reminders', label: 'Turn on meal reminders', hint: 'A daily nudge to plan & cook',
      icon: Bell, done: remindersOn, cta: 'Enable',
      onGo: async () => {
        track('onboarding_step', { step: 'reminders' });
        const ok = await enableMealReminders();
        setRemindersOn(ok);
      },
    } as Step] : []),
  ];

  const doneCount = steps.filter(s => s.done).length;
  const allDone = doneCount === steps.length;

  // Hide when finished (or user dismissed) — engaged users never see it.
  if (loading || allDone || dismissed) return null;

  const pct = Math.round((doneCount / steps.length) * 100);
  const next = steps.find(s => !s.done);

  return (
    <div className="mx-5 mt-3 mb-1 rounded-3xl overflow-hidden bg-gradient-to-br from-[#2f5d20] to-[#E65100] shadow-lg relative">
      <div className="pointer-events-none absolute -top-10 -right-8 w-40 h-40 rounded-full bg-white/10 blur-2xl" />
      <div className="relative p-4">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-white" />
            <p className="font-bold text-white text-sm">Get started</p>
          </div>
          <button
            onClick={() => { setDismissed(true); try { localStorage.setItem('nn-getstarted-dismissed', '1'); } catch { /* ignore */ } track('onboarding_dismiss'); }}
            className="text-white/70 text-[11px] font-semibold px-2 py-0.5 rounded-full hover:bg-white/10"
          >
            Hide
          </button>
        </div>

        {/* progress bar */}
        <div className="h-1.5 rounded-full bg-white/20 overflow-hidden mb-3">
          <div className="h-full bg-white transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>

        <div className="space-y-1.5">
          {steps.map((s) => {
            const Icon = s.icon;
            const isNext = s.key === next?.key;
            return (
              <button
                key={s.key}
                onClick={s.onGo}
                disabled={s.done}
                className={`w-full flex items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-all ${
                  s.done ? 'bg-white/10' : isNext ? 'bg-white/20 active:scale-[0.98]' : 'bg-white/10 active:scale-[0.98]'
                }`}
              >
                <span className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${s.done ? 'bg-white text-[#2f5d20]' : 'bg-white/20 text-white'}`}>
                  {s.done ? <Check size={15} strokeWidth={3} /> : <Icon size={15} />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className={`block text-[13px] font-bold leading-tight ${s.done ? 'text-white/70 line-through' : 'text-white'}`}>{s.label}</span>
                  {!s.done && <span className="block text-[10px] text-white/70 leading-tight">{s.hint}</span>}
                </span>
                {!s.done && (
                  <span className="flex items-center gap-0.5 text-[11px] font-bold text-white bg-white/20 rounded-full pl-2.5 pr-1.5 py-1 flex-shrink-0">
                    {s.cta} <ChevronRight size={13} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
