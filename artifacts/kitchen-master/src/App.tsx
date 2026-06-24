import React, { useState, useEffect } from "react";
import { Switch, Route, Router as WouterRouter, useLocation } from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { AppProvider } from "./context/AppContext";
import { supabase } from "@/lib/supabase";
import type { Session } from "@supabase/supabase-js";

import Splash from "./pages/splash";
import Login from "./pages/login";
import Home from "./pages/home";
import Recipes from "./pages/recipes";
import Planner from "./pages/planner";
import Kitchen from "./pages/kitchen";
import Profile from "./pages/profile";
import Admin from "./pages/admin";
import Receipts from "./pages/receipts";
import Shopping from "./pages/shopping";
import Community from "./pages/community";
import Expenses from "./pages/expenses";
import Welcome from "./pages/welcome";
import ResetPassword from "./pages/reset-password";
import ImportRecipe from "./pages/import";
import PriceBook from "./pages/pricebook";
import Catalog from "./pages/catalog";
import NutritionPulse from "./pages/nutrition-pulse";

import AppLayout from "./components/layout/AppLayout";
import ConnectivityGate from "./components/ConnectivityGate";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30000,
    },
  },
});

function PhoneFrame({ children }: { children: React.ReactNode }) {
  // The decorative "phone in a frame" look is ONLY for a real desktop browser
  // (large screen + mouse pointer). On phones, tablets, and the native apps
  // (all touch / coarse pointer) the app fills the whole screen. Using
  // (pointer: fine) instead of a width breakpoint keeps tablets full-screen in
  // both orientations, and the native WebView (coarse pointer) always fills.
  const [desktop, setDesktop] = useState<boolean>(() =>
    typeof window !== "undefined" &&
    window.matchMedia("(min-width: 1024px) and (pointer: fine)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px) and (pointer: fine)");
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  if (!desktop) {
    return (
      <div className="h-[100dvh] w-full bg-background relative flex flex-col overflow-hidden">
        {children}
      </div>
    );
  }
  return (
    <div className="min-h-[100dvh] bg-[#3a4a3a] flex justify-center items-center py-4">
      <div className="w-[390px] h-[844px] max-h-[calc(100dvh-2rem)] bg-background relative flex flex-col overflow-hidden rounded-[40px] border-[8px] border-neutral-900 shadow-2xl">
        {children}
      </div>
    </div>
  );
}

// Listens to Supabase auth state changes and invalidates all React Query
// caches when the session changes so live data is always fresh after login/logout.
function AuthSyncProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
        void qc.invalidateQueries();
      } else if (event === "SIGNED_OUT") {
        qc.clear();
      }
    });

    return () => subscription.unsubscribe();
  }, [qc]);

  return <>{children}</>;
}

function ProtectedRoute({ component: Component }: { component: React.ComponentType }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [, setLocation] = useLocation();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session === null) {
      setLocation("/login");
    }
  }, [session, setLocation]);

  if (session === undefined || session === null) {
    return null;
  }

  return (
    <AppLayout>
      <Component />
    </AppLayout>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={Splash} />
      <Route path="/login" component={Login} />
      <Route path="/reset-password" component={ResetPassword} />
      <Route path="/welcome" component={Welcome} />
      <Route path="/app" component={() => {
        const [, setLocation] = useLocation();
        React.useEffect(() => { setLocation('/app/home'); }, []);
        return null;
      }} />
      <Route path="/app/home">
        <ProtectedRoute component={Home} />
      </Route>
      <Route path="/app/recipes">
        <ProtectedRoute component={Recipes} />
      </Route>
      <Route path="/app/catalog">
        <ProtectedRoute component={Catalog} />
      </Route>
      <Route path="/app/planner">
        <ProtectedRoute component={Planner} />
      </Route>
      <Route path="/app/kitchen">
        <ProtectedRoute component={Kitchen} />
      </Route>
      <Route path="/app/profile">
        <ProtectedRoute component={Profile} />
      </Route>
      <Route path="/app/receipts">
        <ProtectedRoute component={Receipts} />
      </Route>
      <Route path="/app/shop">
        <ProtectedRoute component={Shopping} />
      </Route>
      <Route path="/app/community">
        <ProtectedRoute component={Community} />
      </Route>
      <Route path="/app/expenses">
        <ProtectedRoute component={Expenses} />
      </Route>
      <Route path="/app/admin">
        <ProtectedRoute component={Admin} />
      </Route>
      <Route path="/app/import">
        <ProtectedRoute component={ImportRecipe} />
      </Route>
      <Route path="/app/pricebook">
        <ProtectedRoute component={PriceBook} />
      </Route>
      <Route path="/app/nutrition-pulse">
        <ProtectedRoute component={NutritionPulse} />
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <TooltipProvider>
          <AuthSyncProvider>
            <WouterRouter base={(() => {
              const w = typeof window !== "undefined" ? (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }) : undefined;
              const isNative = w?.Capacitor?.isNativePlatform?.() ?? false;
              if (isNative) return "";
              const b = import.meta.env.BASE_URL.replace(/\/$/, "");
              return b === "." ? "" : b;
            })()}>
              <PhoneFrame>
                <ConnectivityGate>
                  <Router />
                </ConnectivityGate>
              </PhoneFrame>
            </WouterRouter>
          </AuthSyncProvider>
          <Toaster />
        </TooltipProvider>
      </AppProvider>
    </QueryClientProvider>
  );
}

export default App;
