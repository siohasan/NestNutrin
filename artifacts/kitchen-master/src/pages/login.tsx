/**
 * Login page — Google OAuth + Passkey authentication.
 *
 * SETUP REQUIRED (one-time, in Supabase dashboard):
 *   Authentication → Providers → Google → Enable → paste Client ID + Secret
 *   Authentication → URL Configuration → add your app URL to "Redirect URLs"
 *
 * Passkeys work out of the box with no extra configuration.
 */
import { useState } from 'react';
import { useLocation } from 'wouter';
import { supabase } from '@/lib/supabase';
import { startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { ChefHat, Loader2, KeyRound, Fingerprint, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';

const BASE_PATH = import.meta.env.BASE_URL ?? '/';
const API_PREFIX = BASE_PATH.endsWith('/') ? BASE_PATH.slice(0, -1) : BASE_PATH;

function isInIframe(): boolean {
  try { return window.self !== window.top; } catch { return true; }
}

async function getPostLoginRoute(accessToken: string): Promise<string> {
  try {
    const res = await fetch(`${API_PREFIX}/api/household-members`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.ok) {
      const members = (await res.json()) as unknown[];
      if (!members || members.length === 0) return '/app/profile?setup=true';
    }
  } catch {
    // fallback to home if check fails
  }
  return '/app/home';
}

export default function Login() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [googleLoading, setGoogleLoading] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}${BASE_PATH}`,
        },
      });
      if (error) throw error;
    } catch (error) {
      setGoogleLoading(false);
      toast({
        variant: 'destructive',
        title: 'Google sign-in failed',
        description: error instanceof Error ? error.message : 'Please try again.',
      });
    }
  };

  const handlePasskeySignIn = async () => {
    if (isInIframe()) {
      toast({
        title: 'Open the app directly',
        description: 'Passkeys are blocked inside preview frames. Use the link below to open the app.',
      });
      return;
    }
    setPasskeyLoading(true);
    try {
      const optionsRes = await fetch(`${API_PREFIX}/api/auth/passkey/authenticate-options`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      if (!optionsRes.ok) {
        throw new Error('Failed to get passkey options');
      }

      const options = (await optionsRes.json()) as PublicKeyCredentialRequestOptionsJSON;
      const credential = await startAuthentication({ optionsJSON: options });

      const verifyRes = await fetch(`${API_PREFIX}/api/auth/passkey/authenticate-verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credential),
      });

      const verifyData = (await verifyRes.json()) as { tokenHash?: string; error?: string };

      if (!verifyRes.ok || !verifyData.tokenHash) {
        throw new Error(verifyData.error ?? 'Passkey verification failed');
      }

      const { error: sessionError } = await supabase.auth.verifyOtp({
        token_hash: verifyData.tokenHash,
        type: 'magiclink',
      });

      if (sessionError) throw sessionError;

      const { data: { session } } = await supabase.auth.getSession();
      const route = session ? await getPostLoginRoute(session.access_token) : '/app/home';
      setLocation(route);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Passkey sign-in failed';
      if (msg.includes('not found') || msg.includes('enroll')) {
        toast({
          variant: 'destructive',
          title: 'No passkey found',
          description: 'Sign in with Google first, then enroll a passkey from your Profile page.',
        });
      } else if (
        msg.includes('cancelled') ||
        msg.toLowerCase().includes('abort') ||
        msg.toLowerCase().includes('not allowed')
      ) {
        toast({ title: 'Cancelled', description: 'Passkey sign-in was cancelled.' });
      } else {
        toast({ variant: 'destructive', title: 'Passkey sign-in failed', description: msg });
      }
    } finally {
      setPasskeyLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-background flex flex-col justify-center pb-8 px-6 sm:max-w-[390px] sm:mx-auto">
      <div className="flex flex-col items-center mb-10">
        <div className="w-20 h-20 bg-secondary rounded-full flex items-center justify-center shadow-lg mb-5">
          <ChefHat size={38} className="text-white" strokeWidth={2.5} />
        </div>
        <h1 className="text-3xl font-bold text-foreground tracking-tight">Kitchen Master</h1>
        <p className="text-sm text-muted-foreground text-center mt-2">
          Smart meal planning for Indian families
        </p>
      </div>

      <div className="space-y-4">
        <Button
          onClick={handleGoogleSignIn}
          disabled={googleLoading || passkeyLoading}
          className="w-full h-14 rounded-[16px] text-base font-semibold bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 shadow-sm flex items-center justify-center gap-3"
          variant="outline"
        >
          {googleLoading ? (
            <Loader2 className="w-5 h-5 animate-spin text-gray-500" />
          ) : (
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
          )}
          Continue with Google
        </Button>

        <div className="relative flex items-center gap-3">
          <div className="flex-1 h-px bg-border" />
          <span className="text-xs text-muted-foreground font-medium">or</span>
          <div className="flex-1 h-px bg-border" />
        </div>

        <Button
          onClick={handlePasskeySignIn}
          disabled={googleLoading || passkeyLoading}
          className="w-full h-14 rounded-[16px] text-base font-semibold bg-secondary hover:bg-accent text-white shadow-md flex items-center justify-center gap-3"
        >
          {passkeyLoading ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <Fingerprint className="w-5 h-5 shrink-0" />
          )}
          Use a Passkey
        </Button>
      </div>

      {isInIframe() ? (
        <div className="mt-10 flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-[16px] p-4">
          <ExternalLink size={18} className="text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-semibold text-amber-800">Passkeys blocked in preview</p>
            <p className="text-xs text-amber-700 mt-1 leading-relaxed">
              Browser security blocks passkeys inside preview frames. Sign in with Google here, or{' '}
              <a
                href={window.location.origin + BASE_PATH}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline"
              >
                open the app directly
              </a>{' '}
              to use passkeys.
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-10 flex items-start gap-3 bg-primary/10 rounded-[16px] p-4">
          <KeyRound size={18} className="text-secondary shrink-0 mt-0.5" />
          <p className="text-xs text-muted-foreground leading-relaxed">
            New here? Sign in with Google to create your account. You can then enroll a passkey
            (Face ID, fingerprint, or PIN) from your Profile page for faster sign-in next time.
          </p>
        </div>
      )}
    </div>
  );
}
