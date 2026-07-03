import React, { useState, useEffect } from "react";
import { Sparkles, Camera, ShoppingBasket, HeartPulse } from "lucide-react";
import { Switch, Route, Router as WouterRouter, useLocation } from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { AppProvider } from "./context/AppContext";
import { supabase } from "@/lib/supabase";
import { isNative } from "@/lib/apiBase";
import type { Session } from "@supabase/supabase-js";

// Startup-critical pages stay in the main bundle; everything else is
// code-split (React.lazy) so the app boots WhatsApp-fast — each tab's code
// loads on first visit (instant afterwards) instead of shipping a single
// 2MB bundle that delays cold start.
import Splash from "./pages/splash";
import Login from "./pages/login";
import Home from "./pages/home";

const Recipes = React.lazy(() => import("./pages/recipes"));
const Planner = React.lazy(() => import("./pages/planner"));
const Kitchen = React.lazy(() => import("./pages/kitchen"));
const Profile = React.lazy(() => import("./pages/profile"));
const Admin = React.lazy(() => import("./pages/admin"));
const Receipts = React.lazy(() => import("./pages/receipts"));
const Shopping = React.lazy(() => import("./pages/shopping"));
const Community = React.lazy(() => import("./pages/community"));
const Expenses = React.lazy(() => import("./pages/expenses"));
const Welcome = React.lazy(() => import("./pages/welcome"));
const ResetPassword = React.lazy(() => import("./pages/reset-password"));
const ImportRecipe = React.lazy(() => import("./pages/import"));
const PriceBook = React.lazy(() => import("./pages/pricebook"));
const Catalog = React.lazy(() => import("./pages/catalog"));
const NutritionPulse = React.lazy(() => import("./pages/nutrition-pulse"));

import AppLayout from "./components/layout/AppLayout";
import ConnectivityGate from "./components/ConnectivityGate";
import LogoLoader from "./components/LogoLoader";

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
  // the app fills the whole screen. The NATIVE apps are excluded outright —
  // an installed app must always look like an app, even on emulators,
  // Chromebooks, or tablets with a mouse (wide screen + fine pointer would
  // otherwise flip them into the web showcase layout).
  const [desktop, setDesktop] = useState<boolean>(() =>
    !isNative &&
    typeof window !== "undefined" &&
    window.matchMedia("(min-width: 1024px) and (pointer: fine)").matches,
  );
  const [location] = useLocation();
  useEffect(() => {
    if (isNative) return; // never desktop chrome inside the installed app
    const mq = window.matchMedia("(min-width: 1024px) and (pointer: fine)");
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Inside the app (/app/*) the desktop chrome is the sidebar (AppLayout), so
  // the app fills the whole screen. The decorative showcase frame is reserved
  // for the unauthenticated landing/auth pages.
  if (!desktop || location.startsWith("/app")) {
    return (
      <div className="h-[100dvh] w-full bg-background relative flex flex-col overflow-hidden">
        {children}
      </div>
    );
  }
  const features = [
    { icon: Sparkles, title: "AI Meal Planner", desc: "Weekly plans tailored to your family" },
    { icon: Camera, title: "Snap & Analyze", desc: "Instant nutrition from a photo" },
    { icon: ShoppingBasket, title: "Smart Shopping", desc: "Restock groceries in two taps" },
    { icon: HeartPulse, title: "Health & Mood Scores", desc: "Eat for how you want to feel" },
  ];
  return (
    <div className="min-h-[100dvh] w-full relative flex items-center justify-center overflow-hidden bg-gradient-to-br from-[#2f3d2f] via-[#39492f] to-[#1b241b]">
      {/* ambient brand glows */}
      <div className="pointer-events-none absolute -top-40 -left-40 w-[520px] h-[520px] rounded-full bg-[#E65100]/20 blur-[130px]" />
      <div className="pointer-events-none absolute -bottom-48 right-[-12%] w-[560px] h-[560px] rounded-full bg-[#D4EDBC]/25 blur-[140px]" />
      <div className="pointer-events-none absolute top-1/3 left-1/2 -translate-x-1/2 w-[360px] h-[360px] rounded-full bg-[#FF8A50]/10 blur-[120px]" />

      <div className="relative z-10 w-full max-w-6xl px-10 flex items-center justify-center xl:justify-between gap-14">
        {/* Brand / marketing panel */}
        <div className="hidden xl:flex flex-col max-w-md text-white">
          <div className="flex items-center gap-3 mb-9">
            <div className="w-14 h-14 rounded-2xl overflow-hidden bg-white shadow-lg shrink-0">
              <img src="/logo.png" alt="NestNutrin" className="w-full h-full object-contain" />
            </div>
            <span className="text-2xl font-bold tracking-tight">NestNutrin</span>
          </div>
          <h1 className="text-[3.25rem] font-extrabold leading-[1.04] tracking-tight mb-5">
            Smart meals.
            <br />
            <span className="bg-gradient-to-r from-[#FF8A50] to-[#FFD9A0] bg-clip-text text-transparent">
              Happier families.
            </span>
          </h1>
          <p className="text-white/70 text-lg leading-relaxed mb-10">
            AI meal planning, nutrition tracking, and smart grocery budgeting —
            designed for the whole family.
          </p>
          <ul className="space-y-3.5">
            {features.map((f) => {
              const Icon = f.icon;
              return (
                <li
                  key={f.title}
                  className="flex items-center gap-4 rounded-2xl bg-white/5 backdrop-blur-sm ring-1 ring-white/10 px-4 py-3"
                >
                  <span className="flex items-center justify-center w-11 h-11 rounded-xl bg-gradient-to-br from-[#FF8A50] to-[#E65100] shadow-md shrink-0">
                    <Icon className="w-5 h-5 text-white" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold leading-tight">{f.title}</span>
                    <span className="block text-[13px] text-white/55 leading-tight">{f.desc}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-10 text-white/40 text-sm font-medium tracking-wide">
            Eat well • Plan smart • Waste less
          </p>
        </div>

        {/* Live app, shown in a floating device */}
        <div className="relative shrink-0 animate-[nn-float_7s_ease-in-out_infinite]">
          <div className="absolute -inset-8 rounded-[60px] bg-white/5 blur-2xl" />
          <div className="relative w-[390px] h-[844px] max-h-[calc(100dvh-3rem)] bg-background flex flex-col overflow-hidden rounded-[46px] border-[11px] border-neutral-900 shadow-[0_40px_90px_-25px_rgba(0,0,0,0.65)]">
            {children}
          </div>
        </div>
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

  if (session === undefined) {
    return (
      <div className="flex-1 min-h-0 w-full flex items-center justify-center bg-background">
        <LogoLoader label="Loading…" />
      </div>
    );
  }
  if (session === null) {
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
                  {/* Lazy route chunks resolve behind the brand loader */}
                  <React.Suspense fallback={<LogoLoader label="Loading…" />}>
                    <Router />
                  </React.Suspense>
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
