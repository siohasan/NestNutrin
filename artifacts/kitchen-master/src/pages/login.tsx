/**
 * Login page — Apple, Google, Email/Password, Passkey.
 *
 * SETUP REQUIRED (one-time, in Supabase dashboard):
 *   Authentication → Providers → Apple → Enable (paste Services ID + Key)
 *   Authentication → Providers → Google → Enable (paste Client ID + Secret)
 *   Authentication → Providers → Email → Enable
 *   Authentication → URL Configuration → add your app URL to "Redirect URLs"
 */
import { useState, useEffect } from 'react';
import { useLocation } from 'wouter';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { SignInWithApple, type SignInWithAppleResponse } from '@capacitor-community/apple-sign-in';
import { supabase } from '@/lib/supabase';
import { trackSignupConversion, trackSignup } from '@/lib/gtag';
import { startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { Loader2, Fingerprint, Mail, Apple } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { API_PREFIX, isNative } from '@/lib/apiBase';

const BASE_PATH = import.meta.env.BASE_URL ?? '/';

// Google sign-in is shown everywhere EXCEPT the native iOS app. On iOS users
// sign in with Apple (required & native), and the browser-based Google flow adds
// a config dependency + review risk with no benefit there. Android and web keep
// Google. (Capacitor.getPlatform() is 'ios' | 'android' | 'web'.)
const isIOS = Capacitor.getPlatform() === 'ios';

function isInIframe(): boolean {
  try { return window.self !== window.top; } catch { return true; }
}

function genNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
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

async function routeAfterSession(setLocation: (path: string) => void) {
  const { data: { session } } = await supabase.auth.getSession();
  const route = session ? await getPostLoginRoute(session.access_token) : '/app/home';
  setLocation(route);
}

export default function Login() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [appleLoading, setAppleLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const anyLoading = appleLoading || googleLoading || passkeyLoading || emailLoading;

  const handleAppleSignIn = async () => {
    setAppleLoading(true);
    try {
      if (Capacitor.isNativePlatform()) {
        const rawNonce = genNonce();
        const hashedNonce = await sha256Hex(rawNonce);
        const result: SignInWithAppleResponse = await SignInWithApple.authorize({
          clientId: 'com.nestnutrin.app',
          redirectURI: `${window.location.origin}${BASE_PATH}`,
          scopes: 'email name',
          nonce: hashedNonce,
        });
        const idToken = result.response?.identityToken;
        if (!idToken) throw new Error('Apple did not return an identity token.');
        const { error } = await supabase.auth.signInWithIdToken({
          provider: 'apple',
          token: idToken,
          nonce: rawNonce,
        });
        if (error) throw error;
        await routeAfterSession(setLocation);
      } else {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'apple',
          options: { redirectTo: `${window.location.origin}${BASE_PATH}` },
        });
        if (error) throw error;
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Apple sign-in failed';
      if (!msg.toLowerCase().includes('cancel')) {
        toast({ variant: 'destructive', title: 'Apple sign-in failed', description: msg });
      }
    } finally {
      setAppleLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    try {
      if (Capacitor.isNativePlatform()) {
        // Google blocks OAuth inside embedded WebViews (the app runs at
        // https://localhost), so we can't use the in-app web flow. Start the
        // PKCE flow, then open Google's consent screen in the SYSTEM browser.
        // Google redirects back to our custom scheme (com.nestnutrin.app://login),
        // which reopens the app; the appUrlOpen listener below exchanges the
        // returned code for a session.
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: 'com.nestnutrin.app://login',
            skipBrowserRedirect: true,
          },
        });
        if (error) throw error;
        if (!data?.url) throw new Error('Could not start Google sign-in.');
        window.open(data.url, '_system');
        // Keep googleLoading on — the deep-link handler clears it on return.
      } else {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: `${window.location.origin}${BASE_PATH}` },
        });
        if (error) throw error;
      }
    } catch (error) {
      setGoogleLoading(false);
      toast({
        variant: 'destructive',
        title: 'Google sign-in failed',
        description: error instanceof Error ? error.message : 'Please try again.',
      });
    }
  };

  // Native Google OAuth returns via the custom-scheme deep link
  // (com.nestnutrin.app://login?code=...). Catch it, exchange the PKCE code for
  // a session, then route the user in. Web/PWA handles this via detectSessionInUrl.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => void } | undefined;
    void CapApp.addListener('appUrlOpen', async ({ url }) => {
      // Only react to our OAuth callback scheme.
      if (!url.includes('com.nestnutrin.app://login')) return;
      const match = url.match(/[?&]code=([^&#]+)/);
      if (!match) {
        // Returned without a code (user cancelled or an OAuth error) — clear the
        // spinner so the Google button isn't stuck (it's left spinning at sign-in).
        setGoogleLoading(false);
        const err = url.match(/[?&]error_description=([^&#]+)/) || url.match(/[?&]error=([^&#]+)/);
        if (err) toast({ variant: 'destructive', title: 'Google sign-in failed', description: decodeURIComponent(err[1].replace(/\+/g, ' ')) });
        return;
      }
      const code = decodeURIComponent(match[1]);
      try {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) throw error;
        await routeAfterSession(setLocation);
      } catch (error) {
        toast({
          variant: 'destructive',
          title: 'Google sign-in failed',
          description: error instanceof Error ? error.message : 'Please try again.',
        });
      } finally {
        setGoogleLoading(false);
      }
    }).then((h) => { handle = h; });
    return () => { handle?.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleForgotPassword = async () => {
    if (!email.trim()) {
      toast({ variant: 'destructive', title: 'Enter your email', description: 'Type your email above first, then tap "Forgot password?".' });
      return;
    }
    setEmailLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}${BASE_PATH}reset-password`,
      });
      if (error) throw error;
      toast({ title: 'Check your email', description: `We sent a password-reset link to ${email.trim()}. Open it on this device to set a new password.` });
    } catch (err) {
      toast({ variant: 'destructive', title: "Couldn't send reset email", description: (err as Error).message });
    } finally {
      setEmailLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast({ variant: 'destructive', title: 'Missing details', description: 'Enter your email and password.' });
      return;
    }
    setEmailLoading(true);
    try {
      if (isSignUp) {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        trackSignupConversion();
        trackSignup();
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
          toast({
            title: 'Check your email',
            description: 'We sent you a confirmation link. Confirm to finish signing up.',
          });
        } else {
          await routeAfterSession(setLocation);
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await routeAfterSession(setLocation);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sign-in failed';
      toast({ variant: 'destructive', title: isSignUp ? 'Sign-up failed' : 'Sign-in failed', description: msg });
    } finally {
      setEmailLoading(false);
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
      await routeAfterSession(setLocation);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Passkey sign-in failed';
      if (msg.includes('not found') || msg.includes('enroll')) {
        toast({
          variant: 'destructive',
          title: 'No passkey found',
          description: 'Sign in with another method first, then enroll a passkey from your Profile page.',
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
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="min-h-full bg-background flex flex-col justify-center py-8 px-6 sm:max-w-[390px] sm:mx-auto">
      <div className="flex flex-col items-center mb-8">
        <div className="w-24 h-24 rounded-full overflow-hidden shadow-lg mb-5 bg-card">
          <img src="/logo.png" alt="NestNutrin" className="w-full h-full object-contain" />
        </div>
        <h1 className="text-3xl font-bold text-foreground tracking-tight">NestNutrin</h1>
        <p className="text-sm text-muted-foreground text-center mt-2">
          AI meal planning for Smart families
        </p>
      </div>

      <div className="space-y-3">
        <Button
          onClick={handleAppleSignIn}
          disabled={anyLoading}
          className="w-full h-14 rounded-[16px] text-base font-semibold bg-black hover:bg-neutral-800 text-white shadow-sm flex items-center justify-center gap-3"
        >
          {appleLoading ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <Apple className="w-5 h-5 shrink-0" fill="currentColor" />
          )}
          Continue with Apple
        </Button>

        {!isIOS && (
        <Button
          onClick={handleGoogleSignIn}
          disabled={anyLoading}
          className="w-full h-14 rounded-[16px] text-base font-semibold bg-card hover:bg-muted text-foreground border border-border shadow-sm flex items-center justify-center gap-3"
          variant="outline"
        >
          {googleLoading ? (
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          ) : (
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
          )}
          Continue with Google
        </Button>
        )}

        {!isNative && (
          <Button
            onClick={handlePasskeySignIn}
            disabled={anyLoading}
            className="w-full h-14 rounded-[16px] text-base font-semibold bg-secondary hover:bg-accent text-white shadow-md flex items-center justify-center gap-3"
          >
            {passkeyLoading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Fingerprint className="w-5 h-5 shrink-0" />
            )}
            Use a Passkey
          </Button>
        )}

        <div className="pt-2">
          {!showEmailForm ? (
            <button
              type="button"
              onClick={() => setShowEmailForm(true)}
              className="w-full flex items-center justify-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors py-2"
            >
              <Mail className="w-4 h-4" />
              Sign in with email
            </button>
          ) : (
            <form onSubmit={handleEmailSubmit} className="space-y-3 mt-2">
              <Input
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-12 rounded-[12px]"
                disabled={emailLoading}
              />
              <Input
                type="password"
                autoComplete={isSignUp ? 'new-password' : 'current-password'}
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-12 rounded-[12px]"
                disabled={emailLoading}
              />
              <Button
                type="submit"
                disabled={anyLoading}
                className="w-full h-12 rounded-[12px] text-sm font-semibold"
              >
                {emailLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isSignUp ? (
                  'Create account'
                ) : (
                  'Sign in'
                )}
              </Button>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <button
                  type="button"
                  onClick={() => setIsSignUp(!isSignUp)}
                  className="underline hover:text-foreground"
                >
                  {isSignUp ? 'Already have an account? Sign in' : 'New here? Create an account'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowEmailForm(false)}
                  className="hover:text-foreground"
                >
                  Hide
                </button>
              </div>
              {!isSignUp && (
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  disabled={anyLoading}
                  className="text-xs text-secondary underline hover:text-foreground disabled:opacity-50"
                >
                  Forgot password?
                </button>
              )}
            </form>
          )}
        </div>
      </div>

      <div className="mt-10 flex flex-col items-center gap-1">
        <a
          href="https://nestnutrin.com"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
        >
          nestnutrin.com
        </a>
        <p className="text-[11px] text-muted-foreground/70">Version 2.2</p>
      </div>
      </div>
    </div>
  );
}
