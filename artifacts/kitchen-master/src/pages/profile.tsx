import React, { useState, useEffect, useCallback } from 'react';
import {
  useGetProfile,
  useGetHouseholdMembers,
  useCreateHouseholdMember,
  useDeleteHouseholdMember,
  useUpdateProfile,
} from '@workspace/api-client-react';
import { COUNTRIES, statesForCountry, availableStores } from '@/lib/region';
import { STORE_LABEL, type Store } from '@/pages/shopping';
import { MapPin, ShoppingCart, Check, Bell, Navigation } from 'lucide-react';
import { isIOS } from '@/lib/apiBase';
import {
  isNativePlatform,
  enableMealReminders,
  disableMealReminders,
  mealRemindersEnabled,
  getCurrentLocation,
} from '@/lib/native';
import { UAE_PROVIDERS, usePreferredProviders } from '@/lib/uaeProviders';
import { INDIA_PROVIDERS, usePreferredIndiaProviders } from '@/lib/indiaProviders';
import { LANKA_PROVIDERS, usePreferredLankaProviders } from '@/lib/lankaProviders';
import { PAKISTAN_PROVIDERS, usePreferredPakistanProviders } from '@/lib/pakistanProviders';
import { CHINA_PROVIDERS, usePreferredChinaProviders } from '@/lib/chinaProviders';
import { KSA_PROVIDERS, usePreferredKsaProviders } from '@/lib/ksaProviders';
import { QATAR_PROVIDERS, usePreferredQatarProviders } from '@/lib/qatarProviders';
import { OMAN_PROVIDERS, usePreferredOmanProviders } from '@/lib/omanProviders';
import { USA_PROVIDERS, usePreferredUsaProviders } from '@/lib/usaProviders';
import { CANADA_PROVIDERS, usePreferredCanadaProviders } from '@/lib/canadaProviders';
import type { HouseholdMember } from '@workspace/api-client-react';
import { supabase } from '@/lib/supabase';
import { API_PREFIX } from '@/lib/apiBase';
import { useLocation } from 'wouter';
import { LogOut, User as UserIcon, Activity, Plus, Trash2, Fingerprint, ShieldCheck, Loader2, ExternalLink, MessageSquare, Send, Moon, Sun } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { getStoredTheme, setTheme, type ThemeMode } from '@/lib/theme';
import { Textarea } from '@/components/ui/textarea';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog';
import { calculateTDEE, getBMICategory, calcBMI } from '@/lib/nutrition';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';

const BASE_PATH = import.meta.env.BASE_URL ?? '/';

function isInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

const HEALTH_GOALS = ['Weight Loss', 'Muscle Gain', 'Maintenance', 'Heart Health', 'Diabetes Management'];
const MEAL_GOALS = ['General', 'Diabetic-friendly', 'Fat-loss', 'Muscle-gain', 'Pregnancy', 'Toddler', 'Infant'];

interface PasskeyInfo {
  id: string;
  createdAt: string;
  deviceType: string;
  backedUp: boolean;
}

export default function Profile() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { data: profile, isLoading: profileLoading, refetch: refetchProfile } = useGetProfile();
  const { data: members, isLoading: membersLoading, refetch: refetchMembers } = useGetHouseholdMembers();
  const updateProfile = useUpdateProfile();

  // Local working copy of country/state so the user can edit and save in one
  // gesture. Sync from the server response whenever it (re)loads.
  const [country, setCountry] = useState<string>('India');
  const [stateName, setStateName] = useState<string>('');
  const [theme, setThemeState] = useState<ThemeMode>(() => getStoredTheme());

  const handleThemeToggle = (dark: boolean) => {
    const mode: ThemeMode = dark ? 'dark' : 'light';
    setThemeState(mode);
    setTheme(mode);
  };

  // Native on-device meal/grocery reminders (@capacitor/local-notifications).
  const native = isNativePlatform();
  const [remindersOn, setRemindersOn] = useState(false);
  const [remindersBusy, setRemindersBusy] = useState(false);
  useEffect(() => {
    if (native) mealRemindersEnabled().then(setRemindersOn);
  }, [native]);
  const handleRemindersToggle = async (on: boolean) => {
    setRemindersBusy(true);
    try {
      if (on) {
        const ok = await enableMealReminders();
        setRemindersOn(ok);
        if (!ok) {
          toast({
            title: 'Notifications are off',
            description: 'Enable notifications for NestNutrin in your device Settings to get meal reminders.',
            variant: 'destructive',
          });
        }
      } else {
        await disableMealReminders();
        setRemindersOn(false);
      }
    } finally {
      setRemindersBusy(false);
    }
  };

  // Core Location: use the device GPS to open a map of grocery stores near the
  // user. Opens Apple/Google Maps centred on the current position.
  const [locBusy, setLocBusy] = useState(false);
  const handleFindNearby = async () => {
    setLocBusy(true);
    try {
      const here = await getCurrentLocation();
      if (!here) {
        toast({
          title: 'Location unavailable',
          description: 'Allow location access for NestNutrin to find grocery stores near you.',
          variant: 'destructive',
        });
        return;
      }
      const { latitude: lat, longitude: lng } = here;
      // Apple Maps on iOS, Google Maps elsewhere — both do a "grocery" search
      // centred on the device location.
      const url = isIOS
        ? `https://maps.apple.com/?q=grocery%20store&sll=${lat},${lng}&z=14`
        : `https://www.google.com/maps/search/grocery+store/@${lat},${lng},14z`;
      window.open(url, '_blank');
    } finally {
      setLocBusy(false);
    }
  };
  useEffect(() => {
    if (profile?.country) setCountry(profile.country);
    setStateName(profile?.state ?? '');
  }, [profile?.country, profile?.state]);

  const stateOptions = statesForCountry(country);
  const visibleStores = availableStores(country);
  const dirty = (profile?.country ?? 'India') !== country
    || (profile?.state ?? '') !== stateName;

  // Preferred UAE grocery providers — the two partners whose "Find on X"
  // buttons appear next to every item on the Grocery List. Only surfaced
  // when the profile country is UAE since the providers themselves only
  // ship to the Emirates.
  const isUAE = country === 'United Arab Emirates' || country === 'UAE';
  const isIndia = country === 'India';
  const isLanka = country === 'Sri Lanka';
  const isPakistan = country === 'Pakistan';
  const isChina = country === 'China';
  const isKsa = country === 'Saudi Arabia' || country === 'KSA';
  const isQatar = country === 'Qatar';
  const isOman = country === 'Oman';
  const isUsa =
    country === 'United States' ||
    country === 'United States of America' ||
    country === 'USA' ||
    country === 'US';
  const isCanada = country === 'Canada';
  const { picks: preferredProviders, toggle: toggleProvider } = usePreferredProviders();
  const { picks: preferredIndiaProviders, toggle: toggleIndiaProvider } =
    usePreferredIndiaProviders();
  const { picks: preferredLankaProviders, toggle: toggleLankaProvider } =
    usePreferredLankaProviders();
  const { picks: preferredPakistanProviders, toggle: togglePakistanProvider } =
    usePreferredPakistanProviders();
  const { picks: preferredChinaProviders, toggle: toggleChinaProvider } =
    usePreferredChinaProviders();
  const { picks: preferredKsaProviders, toggle: toggleKsaProvider } =
    usePreferredKsaProviders();
  const { picks: preferredQatarProviders, toggle: toggleQatarProvider } =
    usePreferredQatarProviders();
  const { picks: preferredOmanProviders, toggle: toggleOmanProvider } =
    usePreferredOmanProviders();
  const { picks: preferredUsaProviders, toggle: toggleUsaProvider } =
    usePreferredUsaProviders();
  const { picks: preferredCanadaProviders, toggle: toggleCanadaProvider } =
    usePreferredCanadaProviders();

  const handleSaveLocation = () => {
    updateProfile.mutate(
      { data: { country, state: stateName } },
      {
        onSuccess: () => {
          void refetchProfile();
          toast({ title: 'Location updated', description: 'Delivery partners updated to match your region.' });
        },
        onError: () => {
          toast({ variant: 'destructive', title: 'Could not save location' });
        },
      },
    );
  };

  const [addOpen, setAddOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackType, setFeedbackType] = useState<string>('Suggestion');
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [form, setForm] = useState({
    name: '',
    age: '',
    gender: 'male',
    weight_kg: '',
    height_cm: '',
    health_goal: 'Maintenance',
    meal_goal: 'General',
    health_conditions: '',
  });

  const [passkeys, setPasskeys] = useState<PasskeyInfo[]>([]);
  const [passkeysLoading, setPasskeysLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const createMember = useCreateHouseholdMember();
  const deleteMember = useDeleteHouseholdMember();

  const fetchPasskeys = useCallback(async () => {
    setPasskeysLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const res = await fetch(`${API_PREFIX}/api/auth/passkey/credentials`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as PasskeyInfo[];
        setPasskeys(data);
      }
    } catch {
      // silently ignore
    } finally {
      setPasskeysLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPasskeys();
  }, [fetchPasskeys]);

  const handleEnrollPasskey = async () => {
    if (isInIframe()) {
      toast({
        title: 'Open the app directly',
        description: 'Passkeys require the full browser window. Tap the button below to open the app.',
      });
      return;
    }
    setEnrolling(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Not signed in');

      const optionsRes = await fetch(`${API_PREFIX}/api/auth/passkey/register-options`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
      });
      if (!optionsRes.ok) throw new Error('Failed to get registration options');

      const options = (await optionsRes.json()) as PublicKeyCredentialCreationOptionsJSON;
      const credential = await startRegistration({ optionsJSON: options });

      const verifyRes = await fetch(`${API_PREFIX}/api/auth/passkey/register-verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify(credential),
      });

      const verifyData = (await verifyRes.json()) as { success?: boolean; error?: string };
      if (!verifyRes.ok || !verifyData.success) {
        throw new Error(verifyData.error ?? 'Enrollment failed');
      }

      toast({ title: 'Passkey enrolled', description: 'You can now sign in with your passkey.' });
      await fetchPasskeys();
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Enrollment failed';
      if (msg.includes('cancelled') || msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('not allowed')) {
        toast({ title: 'Cancelled', description: 'Passkey enrollment was cancelled.' });
      } else {
        toast({ variant: 'destructive', title: 'Enrollment failed', description: msg });
      }
    } finally {
      setEnrolling(false);
    }
  };

  const handleDeletePasskey = async (id: string) => {
    setDeletingId(id);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Not signed in');

      const res = await fetch(`${API_PREFIX}/api/auth/passkey/credentials/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) throw new Error('Failed to remove passkey');

      toast({ title: 'Passkey removed' });
      setPasskeys((prev) => prev.filter((p) => p.id !== id));
    } catch {
      toast({ variant: 'destructive', title: 'Failed to remove passkey' });
    } finally {
      setDeletingId(null);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setLocation('/login');
  };

  const [deletingAccount, setDeletingAccount] = useState(false);

  const handleDeleteAccount = async () => {
    setDeletingAccount(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Not signed in');
      const res = await fetch(`${API_PREFIX}/api/profile`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Failed to delete account');
      }
      // Account is gone — clear the local session and return to login.
      await supabase.auth.signOut();
      toast({ title: 'Account deleted', description: 'Your account and data have been permanently removed.' });
      setLocation('/login');
    } catch (error) {
      setDeletingAccount(false);
      toast({
        variant: 'destructive',
        title: 'Could not delete account',
        description: error instanceof Error ? error.message : 'Please try again.',
      });
    }
  };

  const getBMIColor = (cat: string) => {
    switch (cat) {
      case 'Underweight': return 'text-blue-500 bg-blue-50 border-blue-200';
      case 'Normal': return 'text-green-600 bg-green-50 border-green-200';
      case 'Overweight': return 'text-orange-500 bg-orange-50 border-orange-200';
      case 'Obese': return 'text-red-500 bg-red-50 border-red-200';
      default: return 'text-muted-foreground bg-muted border-border';
    }
  };

  const totalTDEE = members?.reduce((sum, m) => sum + calculateTDEE(m), 0) || 0;

  const handleAddMember = () => {
    if (!form.name.trim()) return;
    const conditions = form.health_conditions
      ? form.health_conditions.split(',').map(s => s.trim()).filter(Boolean)
      : [];

    createMember.mutate(
      {
        data: {
          name: form.name,
          age: form.age ? parseInt(form.age) : undefined,
          gender: form.gender,
          weight_kg: form.weight_kg ? parseFloat(form.weight_kg) : undefined,
          height_cm: form.height_cm ? parseFloat(form.height_cm) : undefined,
          health_goal: form.health_goal,
          meal_goal: form.meal_goal,
          health_conditions: conditions,
        }
      },
      {
        onSuccess: () => {
          void refetchMembers();
          setAddOpen(false);
          setForm({ name: '', age: '', gender: 'male', weight_kg: '', height_cm: '', health_goal: 'Maintenance', meal_goal: 'General', health_conditions: '' });
          toast({ title: `${form.name} added to household` });
        },
        onError: () => {
          toast({ title: 'Failed to add member', variant: 'destructive' });
        },
      }
    );
  };

  const handleDeleteMember = (id: string, name: string) => {
    deleteMember.mutate(
      { id },
      {
        onSuccess: () => {
          void refetchMembers();
          toast({ title: `${name} removed` });
        },
        onError: () => {
          toast({ title: 'Failed to remove member', variant: 'destructive' });
        },
      }
    );
  };

  return (
    <div className="flex flex-col min-h-full pb-24 bg-background">
      <div className="bg-primary/30 px-6 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-8 rounded-b-[32px] shadow-sm text-center relative">
        <Avatar className="h-24 w-24 border-4 border-white shadow-md mx-auto mb-4">
          <AvatarFallback className="bg-secondary text-white font-bold text-3xl">
            {profile?.name?.charAt(0) || 'K'}
          </AvatarFallback>
        </Avatar>
        <h1 className="large-title text-foreground">
          {profileLoading ? <Skeleton className="h-8 w-32 mx-auto" /> : profile?.name}
        </h1>
        <div className="text-sm text-muted-foreground font-medium mt-1">
          {profileLoading ? <Skeleton className="h-4 w-48 mx-auto mt-2" /> : profile?.email}
        </div>
      </div>

      <div className="px-6 mt-8 space-y-8 lg:grid lg:grid-cols-2 lg:gap-8 lg:space-y-0 lg:items-start">
        <section>
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-bold">Household Members</h2>
            <Button
              variant="outline"
              size="sm"
              className="rounded-full text-xs font-semibold h-8 border-primary text-primary-foreground bg-primary/10 hover:bg-primary/20 gap-1"
              onClick={() => setAddOpen(true)}
            >
              <Plus size={14} /> Add Member
            </Button>
          </div>

          <div className="space-y-3">
            {membersLoading ? (
              <Skeleton className="h-24 w-full rounded-2xl" />
            ) : members?.length === 0 ? (
              <div className="bg-card/90 rounded-3xl p-6 text-center border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)]">
                <p className="text-muted-foreground mb-4">Add your family members to personalize meal plans and health scores.</p>
                <Button className="bg-secondary text-white rounded-full gap-1 active:scale-[0.97] transition-transform" onClick={() => setAddOpen(true)}>
                  <Plus size={16} /> Add First Member
                </Button>
              </div>
            ) : (
              members?.map((m: HouseholdMember) => {
                const bmi = calcBMI(m.weight_kg ?? 0, m.height_cm ?? 0);
                const bmiCat = getBMICategory(bmi);
                const tdee = calculateTDEE(m);

                return (
                  <div key={m.id} className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] flex flex-col gap-3 relative overflow-hidden">
                    <div className="flex justify-between items-start">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                          <UserIcon size={20} />
                        </div>
                        <div>
                          <h3 className="font-bold text-base leading-tight">{m.name}</h3>
                          <p className="text-xs text-muted-foreground">{m.age} yrs • {m.gender}</p>
                        </div>
                      </div>
                      <div className="flex items-start gap-2">
                        <div className="text-right">
                          <p className="text-xs font-bold text-secondary mb-1">{tdee} kcal</p>
                          <p className="text-[10px] text-muted-foreground uppercase">Daily Target</p>
                        </div>
                        <button
                          onClick={() => handleDeleteMember(m.id, m.name)}
                          className="text-muted-foreground hover:text-destructive p-1 rounded"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    <div className="flex gap-2 items-center pt-2 border-t border-border/50 flex-wrap">
                      <Badge variant="outline" className={`text-[10px] py-0 h-5 font-semibold ${getBMIColor(bmiCat)}`}>
                        BMI {bmi} ({bmiCat})
                      </Badge>
                      {m.health_goal && (
                        <Badge variant="outline" className="text-[10px] py-0 h-5 font-semibold text-foreground bg-muted">
                          {m.health_goal}
                        </Badge>
                      )}
                      {(m.health_conditions ?? []).map(c => (
                        <Badge key={c} variant="outline" className="text-[10px] py-0 h-5 text-orange-600 bg-orange-50 border-orange-200">
                          {c}
                        </Badge>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section>
          <div className="bg-card/90 rounded-3xl p-5 shadow-[0_8px_24px_rgba(0,0,0,0.06)] flex items-center justify-between border-l-4 border-secondary">
            <div>
              <p className="text-xs text-muted-foreground font-semibold uppercase tracking-wider mb-1">Household TDEE</p>
              <h3 className="text-2xl font-bold text-foreground">{totalTDEE} <span className="text-sm font-medium text-muted-foreground normal-case">kcal/day</span></h3>
            </div>
            <Activity className="text-secondary/20 h-12 w-12" />
          </div>
        </section>

        <section>
          <h2 className="text-lg font-bold mb-4">Preferences</h2>
          <div className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-4">
            <div>
              <p className="text-sm font-medium text-muted-foreground mb-2">Food Culture</p>
              <Badge className="bg-primary/20 text-foreground border-primary/30 hover:bg-primary/30 text-sm py-1">
                {profile?.food_culture || 'Not set'}
              </Badge>
            </div>
          </div>
        </section>

        <section>
          <div className="flex items-center gap-2 mb-4">
            <MapPin size={20} className="text-secondary" />
            <h2 className="text-lg font-bold">Location &amp; Delivery</h2>
          </div>
          <div className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-4">
            <div>
              <Label htmlFor="p-country">Country</Label>
              <Select
                value={country}
                onValueChange={(v) => {
                  setCountry(v);
                  // Reset state when country changes — the previous state no
                  // longer makes sense in the new country.
                  setStateName('');
                }}
              >
                <SelectTrigger id="p-country" className="mt-1 rounded-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COUNTRIES.map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="p-state">
                {country === 'India' ? 'State' : country === 'United Arab Emirates' ? 'Emirate' : 'State / Province'}
              </Label>
              {stateOptions.length > 0 ? (
                <Select value={stateName || undefined} onValueChange={setStateName}>
                  <SelectTrigger id="p-state" className="mt-1 rounded-[10px]">
                    <SelectValue placeholder="Select your state" />
                  </SelectTrigger>
                  <SelectContent>
                    {stateOptions.map((s) => (
                      <SelectItem key={s} value={s}>{s}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id="p-state"
                  placeholder="e.g. California, London, Bavaria"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  className="mt-1 rounded-[10px]"
                />
              )}
            </div>

            <Button
              onClick={handleSaveLocation}
              disabled={!dirty || updateProfile.isPending}
              className="w-full bg-secondary hover:bg-accent text-white rounded-[14px] h-11 font-semibold active:scale-[0.97] transition-transform"
            >
              {updateProfile.isPending ? 'Saving…' : dirty ? 'Save location' : 'Saved'}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={handleFindNearby}
              disabled={locBusy}
              className="w-full rounded-[14px] h-11 font-semibold gap-2 border-secondary/40 text-secondary hover:bg-secondary/10"
            >
              {locBusy ? <Loader2 size={16} className="animate-spin" /> : <Navigation size={16} />}
              {locBusy ? 'Locating…' : 'Find grocery stores near me'}
            </Button>
          </div>
        </section>

        {isCanada && (
          <section>
            <div className="flex items-center gap-2 mb-4">
              <ShoppingCart size={20} className="text-secondary" />
              <h2 className="text-lg font-bold">Grocery Providers</h2>
            </div>
            <div className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Pick the <span className="font-semibold text-foreground">two</span> Canadian
                grocery / delivery apps you use most. Every item on your Grocery List will get
                a quick "Find on" button for each so you can jump straight to that ingredient.
                Tap a different provider to swap one of your picks. All 10 providers work in
                any browser and hand off to the native app on mobile when installed.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {CANADA_PROVIDERS.map((p) => {
                  const selected = preferredCanadaProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-selected={selected}
                      onClick={() => toggleCanadaProvider(p.id)}
                      className={`relative flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-sm font-semibold transition-colors ${p.buttonClass}`}
                    >
                      <span className="truncate">{p.label}</span>
                      {selected && (
                        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-card/30">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-medium ${
                  preferredCanadaProviders.length === 2
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {preferredCanadaProviders.length === 2 ? (
                  <>
                    Saved · <span className="font-bold">{preferredCanadaProviders.length}/2</span>{' '}
                    providers chosen. Picks update live across the app.
                  </>
                ) : (
                  <>
                    Select <span className="font-bold">{2 - preferredCanadaProviders.length}</span>{' '}
                    more provider{preferredCanadaProviders.length === 1 ? '' : 's'} — we show two
                    buttons per item on your Grocery List.
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {isUsa && (
          <section>
            <div className="flex items-center gap-2 mb-4">
              <ShoppingCart size={20} className="text-secondary" />
              <h2 className="text-lg font-bold">Grocery Providers</h2>
            </div>
            <div className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Pick the <span className="font-semibold text-foreground">two</span> US
                grocery / delivery apps you use most. Every item on your Grocery List will get
                a quick "Find on" button for each so you can jump straight to that ingredient.
                Tap a different provider to swap one of your picks. All 10 providers work in
                any browser and hand off to the native app on mobile when installed.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {USA_PROVIDERS.map((p) => {
                  const selected = preferredUsaProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-selected={selected}
                      onClick={() => toggleUsaProvider(p.id)}
                      className={`relative flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-sm font-semibold transition-colors ${p.buttonClass}`}
                    >
                      <span className="truncate">{p.label}</span>
                      {selected && (
                        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-card/30">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-medium ${
                  preferredUsaProviders.length === 2
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {preferredUsaProviders.length === 2 ? (
                  <>
                    Saved · <span className="font-bold">{preferredUsaProviders.length}/2</span>{' '}
                    providers chosen. Picks update live across the app.
                  </>
                ) : (
                  <>
                    Select <span className="font-bold">{2 - preferredUsaProviders.length}</span>{' '}
                    more provider{preferredUsaProviders.length === 1 ? '' : 's'} — we show two
                    buttons per item on your Grocery List.
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {isOman && (
          <section>
            <div className="flex items-center gap-2 mb-4">
              <ShoppingCart size={20} className="text-secondary" />
              <h2 className="text-lg font-bold">Grocery Providers</h2>
            </div>
            <div className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Pick the <span className="font-semibold text-foreground">two</span> Omani
                grocery / delivery apps you use most. Every item on your Grocery List will get
                a quick "Find on" button for each so you can jump straight to that ingredient.
                Tap a different provider to swap one of your picks. TM Done and Al Meera open
                through their native app (you'll need it installed). Careem doesn't expose a
                grocery search URL, so its button opens the Careem homepage.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {OMAN_PROVIDERS.map((p) => {
                  const selected = preferredOmanProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-selected={selected}
                      onClick={() => toggleOmanProvider(p.id)}
                      className={`relative flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-sm font-semibold transition-colors ${p.buttonClass}`}
                    >
                      <span className="truncate">{p.label}</span>
                      {selected && (
                        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-card/30">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-medium ${
                  preferredOmanProviders.length === 2
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {preferredOmanProviders.length === 2 ? (
                  <>
                    Saved · <span className="font-bold">{preferredOmanProviders.length}/2</span>{' '}
                    providers chosen. Picks update live across the app.
                  </>
                ) : (
                  <>
                    Select <span className="font-bold">{2 - preferredOmanProviders.length}</span>{' '}
                    more provider{preferredOmanProviders.length === 1 ? '' : 's'} — we show two
                    buttons per item on your Grocery List.
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {isQatar && (
          <section>
            <div className="flex items-center gap-2 mb-4">
              <ShoppingCart size={20} className="text-secondary" />
              <h2 className="text-lg font-bold">Grocery Providers</h2>
            </div>
            <div className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Pick the <span className="font-semibold text-foreground">two</span> Qatari
                grocery / delivery apps you use most. Every item on your Grocery List will get
                a quick "Find on" button for each so you can jump straight to that ingredient.
                Tap a different provider to swap one of your picks. Snoonu, Rafeeq, Baqaala,
                and Fingertips open through their native app — you'll need it installed on
                your phone.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {QATAR_PROVIDERS.map((p) => {
                  const selected = preferredQatarProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-selected={selected}
                      onClick={() => toggleQatarProvider(p.id)}
                      className={`relative flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-sm font-semibold transition-colors ${p.buttonClass}`}
                    >
                      <span className="truncate">{p.label}</span>
                      {selected && (
                        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-card/30">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-medium ${
                  preferredQatarProviders.length === 2
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {preferredQatarProviders.length === 2 ? (
                  <>
                    Saved · <span className="font-bold">{preferredQatarProviders.length}/2</span>{' '}
                    providers chosen. Picks update live across the app.
                  </>
                ) : (
                  <>
                    Select <span className="font-bold">{2 - preferredQatarProviders.length}</span>{' '}
                    more provider{preferredQatarProviders.length === 1 ? '' : 's'} — we show two
                    buttons per item on your Grocery List.
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {isKsa && (
          <section>
            <div className="flex items-center gap-2 mb-4">
              <ShoppingCart size={20} className="text-secondary" />
              <h2 className="text-lg font-bold">Grocery Providers</h2>
            </div>
            <div className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Pick the <span className="font-semibold text-foreground">two</span> Saudi
                grocery / delivery apps you use most. Every item on your Grocery List will get
                a quick "Find on" button for each so you can jump straight to that ingredient.
                Tap a different provider to swap one of your picks. ToYou and Doos open through
                their native app — you'll need it installed on your phone.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {KSA_PROVIDERS.map((p) => {
                  const selected = preferredKsaProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-selected={selected}
                      onClick={() => toggleKsaProvider(p.id)}
                      className={`relative flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-sm font-semibold transition-colors ${p.buttonClass}`}
                    >
                      <span className="truncate">{p.label}</span>
                      {selected && (
                        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-card/30">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-medium ${
                  preferredKsaProviders.length === 2
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {preferredKsaProviders.length === 2 ? (
                  <>
                    Saved · <span className="font-bold">{preferredKsaProviders.length}/2</span>{' '}
                    providers chosen. Picks update live across the app.
                  </>
                ) : (
                  <>
                    Select <span className="font-bold">{2 - preferredKsaProviders.length}</span>{' '}
                    more provider{preferredKsaProviders.length === 1 ? '' : 's'} — we show two
                    buttons per item on your Grocery List.
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {isChina && (
          <section>
            <div className="flex items-center gap-2 mb-4">
              <ShoppingCart size={20} className="text-secondary" />
              <h2 className="text-lg font-bold">Grocery Providers</h2>
            </div>
            <div className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Pick the <span className="font-semibold text-foreground">two</span> Chinese
                grocery / delivery apps you use most. Every item on your Grocery List will get
                a quick "Find on" button for each so you can jump straight to that ingredient.
                Tap a different provider to swap one of your picks. Some apps (Hema, Pinduoduo,
                Dingdong, Yonghui, Sam's Club, RT-Mart) open through their native app — you'll
                need it installed on your phone.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {CHINA_PROVIDERS.map((p) => {
                  const selected = preferredChinaProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-selected={selected}
                      onClick={() => toggleChinaProvider(p.id)}
                      className={`relative flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-sm font-semibold transition-colors ${p.buttonClass}`}
                    >
                      <span className="truncate">{p.label}</span>
                      {selected && (
                        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-card/30">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-medium ${
                  preferredChinaProviders.length === 2
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {preferredChinaProviders.length === 2 ? (
                  <>
                    Saved · <span className="font-bold">{preferredChinaProviders.length}/2</span>{' '}
                    providers chosen. Picks update live across the app.
                  </>
                ) : (
                  <>
                    Select <span className="font-bold">{2 - preferredChinaProviders.length}</span>{' '}
                    more provider{preferredChinaProviders.length === 1 ? '' : 's'} — we show two
                    buttons per item on your Grocery List.
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {isPakistan && (
          <section>
            <div className="flex items-center gap-2 mb-4">
              <ShoppingCart size={20} className="text-secondary" />
              <h2 className="text-lg font-bold">Grocery Providers</h2>
            </div>
            <div className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Pick the <span className="font-semibold text-foreground">two</span> Pakistani
                grocery / delivery apps you use most. Every item on your Grocery List will get
                a quick "Find on" button for each so you can jump straight to that ingredient.
                Tap a different provider to swap one of your picks.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {PAKISTAN_PROVIDERS.map((p) => {
                  const selected = preferredPakistanProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-selected={selected}
                      onClick={() => togglePakistanProvider(p.id)}
                      className={`relative flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-sm font-semibold transition-colors ${p.buttonClass}`}
                    >
                      <span className="truncate">{p.label}</span>
                      {selected && (
                        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-card/30">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-medium ${
                  preferredPakistanProviders.length === 2
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {preferredPakistanProviders.length === 2 ? (
                  <>
                    Saved · <span className="font-bold">{preferredPakistanProviders.length}/2</span>{' '}
                    providers chosen. Picks update live across the app.
                  </>
                ) : (
                  <>
                    Select <span className="font-bold">{2 - preferredPakistanProviders.length}</span>{' '}
                    more provider{preferredPakistanProviders.length === 1 ? '' : 's'} — we show two
                    buttons per item on your Grocery List.
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {isLanka && (
          <section>
            <div className="flex items-center gap-2 mb-4">
              <ShoppingCart size={20} className="text-secondary" />
              <h2 className="text-lg font-bold">Grocery Providers</h2>
            </div>
            <div className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Pick the <span className="font-semibold text-foreground">two</span> Sri Lankan
                grocery / delivery apps you use most. Every item on your Grocery List will get
                a quick "Find on" button for each so you can jump straight to that ingredient.
                Tap a different provider to swap one of your picks.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {LANKA_PROVIDERS.map((p) => {
                  const selected = preferredLankaProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-selected={selected}
                      onClick={() => toggleLankaProvider(p.id)}
                      className={`relative flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-sm font-semibold transition-colors ${p.buttonClass}`}
                    >
                      <span className="truncate">{p.label}</span>
                      {selected && (
                        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-card/30">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-medium ${
                  preferredLankaProviders.length === 2
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {preferredLankaProviders.length === 2 ? (
                  <>
                    Saved · <span className="font-bold">{preferredLankaProviders.length}/2</span>{' '}
                    providers chosen. Picks update live across the app.
                  </>
                ) : (
                  <>
                    Select <span className="font-bold">{2 - preferredLankaProviders.length}</span>{' '}
                    more provider{preferredLankaProviders.length === 1 ? '' : 's'} — we show two
                    buttons per item on your Grocery List.
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {isIndia && (
          <section>
            <div className="flex items-center gap-2 mb-4">
              <ShoppingCart size={20} className="text-secondary" />
              <h2 className="text-lg font-bold">Grocery Providers</h2>
            </div>
            <div className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Pick the <span className="font-semibold text-foreground">two</span> Indian
                grocery apps you use most. Every item on your Grocery List will get a quick
                "Find on" button for each so you can jump straight to that ingredient. Tap a
                different provider to swap one of your picks.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {INDIA_PROVIDERS.map((p) => {
                  const selected = preferredIndiaProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-selected={selected}
                      onClick={() => toggleIndiaProvider(p.id)}
                      className={`relative flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-sm font-semibold transition-colors ${p.buttonClass}`}
                    >
                      <span className="truncate">{p.label}</span>
                      {selected && (
                        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-card/30">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-medium ${
                  preferredIndiaProviders.length === 2
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {preferredIndiaProviders.length === 2 ? (
                  <>
                    Saved · <span className="font-bold">{preferredIndiaProviders.length}/2</span>{' '}
                    providers chosen. Picks update live across the app.
                  </>
                ) : (
                  <>
                    Select <span className="font-bold">{2 - preferredIndiaProviders.length}</span>{' '}
                    more provider{preferredIndiaProviders.length === 1 ? '' : 's'} — we show two
                    buttons per item on your Grocery List.
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {isUAE && (
          <section>
            <div className="flex items-center gap-2 mb-4">
              <ShoppingCart size={20} className="text-secondary" />
              <h2 className="text-lg font-bold">Grocery Providers</h2>
            </div>
            <div className="bg-card/90 rounded-3xl p-4 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Pick the <span className="font-semibold text-foreground">two</span> grocery
                apps you use most. Every item on your Grocery List will show a quick "Find on"
                button for each, so you can jump straight to that ingredient in your favourite
                app. Tap a selected one to switch it out.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {UAE_PROVIDERS.map((p) => {
                  const selected = preferredProviders.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-selected={selected}
                      onClick={() => toggleProvider(p.id)}
                      className={`relative flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-sm font-semibold transition-colors ${p.buttonClass}`}
                    >
                      <span className="truncate">{p.label}</span>
                      {selected && (
                        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-card/30">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                className={`rounded-xl px-3 py-2 text-[11px] font-medium ${
                  preferredProviders.length === 2
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {preferredProviders.length === 2 ? (
                  <>
                    Saved · <span className="font-bold">{preferredProviders.length}/2</span>{' '}
                    providers chosen. Picks update live across the app.
                  </>
                ) : (
                  <>
                    Select <span className="font-bold">{2 - preferredProviders.length}</span>{' '}
                    more provider{preferredProviders.length === 1 ? '' : 's'} — we show two
                    buttons per item on your Grocery List.
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        <section>
          <div className="flex items-center gap-2 mb-4">
            <ShieldCheck size={20} className="text-secondary" />
            <h2 className="text-lg font-bold">Sign-in &amp; Security</h2>
          </div>

          <div className="bg-card/90 rounded-3xl p-5 border border-border/40 shadow-[0_8px_24px_rgba(0,0,0,0.06)] space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-foreground">Passkeys</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Sign in with Face ID, fingerprint, or PIN
                </p>
              </div>
              {passkeysLoading ? (
                <Loader2 size={18} className="animate-spin text-muted-foreground" />
              ) : (
                <span className="text-xs font-bold text-secondary bg-secondary/10 px-2 py-1 rounded-full">
                  {passkeys.length} enrolled
                </span>
              )}
            </div>

            {isInIframe() && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start gap-2">
                <ExternalLink size={15} className="text-amber-600 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-amber-800">Open app to manage passkeys</p>
                  <p className="text-[11px] text-amber-700 mt-0.5">
                    Browser security blocks passkeys inside preview frames.
                  </p>
                  <a
                    href={window.location.origin + BASE_PATH}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 underline mt-1"
                  >
                    Open NestNutrin <ExternalLink size={10} />
                  </a>
                </div>
              </div>
            )}

            {!passkeysLoading && passkeys.length > 0 && (
              <div className="space-y-2 border-t border-border/50 pt-3">
                {passkeys.map((pk) => (
                  <div key={pk.id} className="flex items-center justify-between py-1">
                    <div className="flex items-center gap-2">
                      <Fingerprint size={16} className="text-secondary shrink-0" />
                      <div>
                        <p className="text-xs font-semibold text-foreground">
                          {pk.deviceType === 'multiDevice' ? 'Synced Passkey' : 'Device Passkey'}
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          Added {new Date(pk.createdAt).toLocaleDateString()}
                          {pk.backedUp && ' • backed up'}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => handleDeletePasskey(pk.id)}
                      disabled={deletingId === pk.id}
                      className="text-muted-foreground hover:text-destructive p-1 rounded disabled:opacity-50"
                      aria-label="Remove passkey"
                    >
                      {deletingId === pk.id ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Trash2 size={14} />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}

            <Button
              onClick={handleEnrollPasskey}
              disabled={enrolling}
              variant="outline"
              className="w-full h-11 rounded-[12px] font-semibold text-sm border-secondary text-secondary hover:bg-secondary/10 gap-2"
            >
              {enrolling ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Fingerprint size={16} />
              )}
              {enrolling ? 'Setting up passkey...' : 'Enroll a Passkey'}
            </Button>
          </div>
        </section>

        <section>
          <h2 className="text-lg font-bold mb-3">Feedback</h2>
          <div className="bg-card/90 rounded-3xl p-5 shadow-[0_8px_24px_rgba(0,0,0,0.06)] border-l-4 border-secondary">
            <p className="text-sm text-muted-foreground mb-3">
              Got an idea, found a bug, or want something improved? Tell us — we read every message.
            </p>
            <Button
              onClick={() => setFeedbackOpen(true)}
              className="w-full bg-secondary hover:bg-accent text-white rounded-[14px] h-12 font-semibold flex items-center justify-center gap-2 active:scale-[0.97] transition-transform"
            >
              <MessageSquare size={18} /> Send Feedback
            </Button>
          </div>
        </section>

        <div className="flex items-center justify-between rounded-[14px] border border-border/40 bg-card/90 shadow-[0_8px_24px_rgba(0,0,0,0.06)] px-4 h-14 mb-3">
          <div className="flex items-center gap-3">
            <span className="flex items-center justify-center w-9 h-9 rounded-full bg-muted">
              {theme === 'dark' ? <Moon size={18} className="text-secondary" /> : <Sun size={18} className="text-amber-500" />}
            </span>
            <div className="leading-tight">
              <p className="text-sm font-semibold text-foreground">Dark mode</p>
              <p className="text-[11px] text-muted-foreground">{theme === 'dark' ? 'On' : 'Off'}</p>
            </div>
          </div>
          <Switch
            checked={theme === 'dark'}
            onCheckedChange={handleThemeToggle}
            aria-label="Toggle dark mode"
          />
        </div>

        {native && (
          <div className="flex items-center justify-between rounded-[14px] border border-border/40 bg-card/90 shadow-[0_8px_24px_rgba(0,0,0,0.06)] px-4 h-14 mb-3">
            <div className="flex items-center gap-3">
              <span className="flex items-center justify-center w-9 h-9 rounded-full bg-muted">
                <Bell size={18} className="text-secondary" />
              </span>
              <div className="leading-tight">
                <p className="text-sm font-semibold text-foreground">Meal reminders</p>
                <p className="text-[11px] text-muted-foreground">
                  {remindersOn ? 'Daily meal & weekly grocery reminders on' : 'Get reminded to plan meals & shop'}
                </p>
              </div>
            </div>
            <Switch
              checked={remindersOn}
              disabled={remindersBusy}
              onCheckedChange={handleRemindersToggle}
              aria-label="Toggle meal reminders"
            />
          </div>
        )}

        <Button
          variant="outline"
          onClick={handleSignOut}
          className="w-full text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive h-12 rounded-[14px] font-semibold flex items-center justify-center gap-2"
        >
          <LogOut size={18} /> Sign Out
        </Button>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <button
              type="button"
              className="w-full mt-3 text-sm font-medium text-muted-foreground hover:text-destructive transition-colors py-2 flex items-center justify-center gap-2"
            >
              <Trash2 size={16} /> Delete Account
            </button>
          </AlertDialogTrigger>
          <AlertDialogContent className="rounded-[20px] max-w-[340px]">
            <AlertDialogHeader>
              <AlertDialogTitle>Delete your account?</AlertDialogTitle>
              <AlertDialogDescription>
                This permanently deletes your account and all your data — household
                members, kitchen items, meal plans, receipts, price book and saved
                recipes. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deletingAccount}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  void handleDeleteAccount();
                }}
                disabled={deletingAccount}
                className="bg-destructive hover:bg-destructive/90 text-white"
              >
                {deletingAccount ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  'Delete'
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      <Sheet open={feedbackOpen} onOpenChange={setFeedbackOpen}>
        <SheetContent side="bottom" className="glass rounded-t-[28px] max-h-[85vh]">
          <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20" />
          <SheetHeader className="mb-4">
            <SheetTitle className="text-xl font-bold">Send Feedback</SheetTitle>
          </SheetHeader>
          <div className="space-y-4 overflow-y-auto max-h-[calc(85vh-120px)] pb-6">
            <p className="text-sm text-muted-foreground">
              Your message will be sent to <span className="font-semibold">nestnutrin@gmail.com</span> via your mail app.
            </p>
            <div>
              <Label>Type</Label>
              <Select value={feedbackType} onValueChange={setFeedbackType}>
                <SelectTrigger className="mt-1 rounded-[10px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Suggestion">Suggestion</SelectItem>
                  <SelectItem value="Improvement">Improvement</SelectItem>
                  <SelectItem value="Bug">Bug / Issue</SelectItem>
                  <SelectItem value="Other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="fb-msg">Your message</Label>
              <Textarea
                id="fb-msg"
                value={feedbackMsg}
                onChange={e => setFeedbackMsg(e.target.value)}
                placeholder="Tell us what's on your mind..."
                className="mt-1 rounded-[10px] min-h-[140px]"
              />
            </div>
            <Button
              className="w-full bg-secondary hover:bg-accent text-white rounded-[14px] h-12 font-semibold flex items-center justify-center gap-2 active:scale-[0.97] transition-transform"
              disabled={!feedbackMsg.trim()}
              onClick={() => {
                const subject = `[NestNutrin Feedback] ${feedbackType}`;
                const sender = profile?.email ? `\n\nFrom: ${profile.email}` : '';
                const body = `${feedbackMsg.trim()}${sender}`;
                const href = `mailto:nestnutrin@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
                window.location.href = href;
                setTimeout(() => {
                  setFeedbackOpen(false);
                  setFeedbackMsg('');
                  setFeedbackType('Suggestion');
                }, 300);
              }}
            >
              <Send size={16} /> Submit
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={addOpen} onOpenChange={setAddOpen}>
        <SheetContent side="bottom" className="glass rounded-t-[28px] max-h-[85vh]">
          <div className="mx-auto mt-2 mb-1 h-1.5 w-10 rounded-full bg-foreground/20" />
          <SheetHeader className="mb-4">
            <SheetTitle className="text-xl font-bold">Add Household Member</SheetTitle>
          </SheetHeader>
          <div className="space-y-4 overflow-y-auto max-h-[calc(85vh-120px)] pb-6">
            <div>
              <Label htmlFor="m-name">Name *</Label>
              <Input id="m-name" placeholder="e.g. Amma" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="mt-1 rounded-[10px]" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="m-age">Age</Label>
                <Input id="m-age" type="number" placeholder="35" value={form.age} onChange={e => setForm(f => ({ ...f, age: e.target.value }))} className="mt-1 rounded-[10px]" />
              </div>
              <div>
                <Label>Gender</Label>
                <Select value={form.gender} onValueChange={v => setForm(f => ({ ...f, gender: v }))}>
                  <SelectTrigger className="mt-1 rounded-[10px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="male">Male</SelectItem>
                    <SelectItem value="female">Female</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="m-weight">Weight (kg)</Label>
                <Input id="m-weight" type="number" placeholder="65" value={form.weight_kg} onChange={e => setForm(f => ({ ...f, weight_kg: e.target.value }))} className="mt-1 rounded-[10px]" />
              </div>
              <div>
                <Label htmlFor="m-height">Height (cm)</Label>
                <Input id="m-height" type="number" placeholder="165" value={form.height_cm} onChange={e => setForm(f => ({ ...f, height_cm: e.target.value }))} className="mt-1 rounded-[10px]" />
              </div>
            </div>
            <div>
              <Label>Health Goal</Label>
              <Select value={form.health_goal} onValueChange={v => setForm(f => ({ ...f, health_goal: v }))}>
                <SelectTrigger className="mt-1 rounded-[10px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {HEALTH_GOALS.map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Meal Goal</Label>
              <div className="mt-2 flex flex-wrap gap-2">
                {MEAL_GOALS.map(g => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setForm(f => ({ ...f, meal_goal: g }))}
                    className={
                      form.meal_goal === g
                        ? 'chip-glass chip-glass-active'
                        : 'glass chip-glass text-muted-foreground'
                    }
                  >
                    {g}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                Tailors this person's auto-generated meals (e.g. lighter dishes for Fat-loss, purées for Infant).
              </p>
            </div>
            <div>
              <Label htmlFor="m-conditions">Health Conditions (comma-separated)</Label>
              <Input id="m-conditions" placeholder="e.g. Diabetes, Hypertension" value={form.health_conditions} onChange={e => setForm(f => ({ ...f, health_conditions: e.target.value }))} className="mt-1 rounded-[10px]" />
            </div>
            <Button
              className="w-full bg-secondary hover:bg-accent text-white rounded-[14px] h-12 font-semibold active:scale-[0.97] transition-transform"
              onClick={handleAddMember}
              disabled={!form.name.trim() || createMember.isPending}
            >
              {createMember.isPending ? 'Adding...' : 'Add Member'}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
