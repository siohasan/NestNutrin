import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';

// Landing page for the Supabase password-reset email link. On web/PWA the link
// carries a recovery token that supabase-js (detectSessionInUrl) exchanges for a
// short-lived recovery session and fires a PASSWORD_RECOVERY event; we then let
// the user set a new password via updateUser(). (Native builds disable
// detectSessionInUrl, so the link opens in the system browser — acceptable,
// password resets are a web/email flow.)
export default function ResetPassword() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // The recovery link may still be exchanging when this mounts. Accept either
    // the PASSWORD_RECOVERY event or an already-present session.
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || session) setReady(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      toast({ variant: 'destructive', title: 'Password too short', description: 'Use at least 8 characters.' });
      return;
    }
    if (password !== confirm) {
      toast({ variant: 'destructive', title: "Passwords don't match", description: 'Re-enter the same password twice.' });
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      toast({ title: 'Password updated', description: 'You can use your new password now.' });
      setLocation('/app/home');
    } catch (err) {
      toast({ variant: 'destructive', title: "Couldn't update password", description: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full flex flex-col items-center justify-center px-6 bg-background">
      <div className="w-full max-w-[360px]">
        <h1 className="text-xl font-bold mb-1">Set a new password</h1>
        {ready ? (
          <>
            <p className="text-xs text-muted-foreground mb-4">Enter and confirm your new password.</p>
            <form onSubmit={submit} className="space-y-3">
              <Input
                type="password"
                autoComplete="new-password"
                placeholder="New password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-12 rounded-[12px]"
                disabled={saving}
              />
              <Input
                type="password"
                autoComplete="new-password"
                placeholder="Confirm new password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="h-12 rounded-[12px]"
                disabled={saving}
              />
              <Button type="submit" disabled={saving} className="w-full h-12 rounded-[12px] text-sm font-semibold">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Update password'}
              </Button>
            </form>
          </>
        ) : (
          <p className="text-sm text-muted-foreground mt-4">
            This page opens from the reset link in your email. If you got here by mistake, go back to{' '}
            <button onClick={() => setLocation('/login')} className="underline text-secondary">sign in</button>.
          </p>
        )}
      </div>
    </div>
  );
}
