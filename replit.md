# Kitchen Master — Workspace

## Project
**Kitchen Master** is a mobile-first PWA for Indian families covering meal planning, grocery provision, recipe browsing, and kitchen stock management.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Auth & DB**: Supabase (auth.users + custom tables)
- **Validation**: Zod (`zod/v4`)
- **API codegen**: Orval (from OpenAPI spec → Zod schemas + React Query hooks)
- **Frontend**: React + Vite + TailwindCSS v4 + Wouter routing
- **Build**: esbuild (for API server)

## Architecture

```
monorepo/
├── artifacts/
│   ├── kitchen-master/     # React PWA frontend (port: $PORT, preview: /)
│   └── api-server/         # Express 5 API backend (port: 8080)
├── lib/
│   ├── api-spec/           # OpenAPI spec + orval config
│   ├── api-zod/            # Generated Zod validation schemas
│   └── api-client-react/   # Generated TanStack Query hooks
```

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/api-server run dev` — run API server locally

## Frontend (kitchen-master)

- **Design**: 390×844 phone frame centered on desktop, dark green background
- **Colors**: Background #F9FFF5, Primary green #D4EDBC, Orange accent #E65100
- **Font**: Poppins (Google Fonts)
- **Pages**: Splash → Login → App (Home | Recipes | Planner | Kitchen | Profile | Admin)
- **State**: React Context (AppContext.tsx) + TanStack Query for server state
- **Auth**: Google OAuth (Supabase signInWithOAuth) + Passkey (WebAuthn via @simplewebauthn)

## Backend (api-server)

- **Auth**: JWT Bearer token verified via Supabase Admin SDK
- **Routes**: profile, household-members, kitchen-items, meal-plans, provision-lists, recipes, products, admin
- **Supabase**: Uses admin client (SUPABASE_SERVICE_ROLE_KEY) for all DB operations
- **Schema**: See `artifacts/api-server/src/db/schema.sql`

## Database (Supabase)

Tables: profiles, household_members, kitchen_items, meal_plans, provision_lists, recipes, saved_recipes, products
- Run `artifacts/api-server/src/db/schema.sql` in Supabase SQL Editor to create all tables
- RLS is enabled on all tables
- Auto-trigger creates profile on user signup

## Key Files

- `lib/api-spec/openapi.yaml` — OpenAPI spec (source of truth for all routes)
- `lib/api-zod/src/index.ts` — must ONLY export from `./generated/api`
- `lib/api-client-react/src/generated/api.ts` — generated hooks
- `artifacts/kitchen-master/src/lib/nutrition.ts` — BMI, TDEE, recipe scoring
- `artifacts/kitchen-master/src/lib/mealDB.ts` — MEAL_DB (180 meals), SNACK_DB, PRODUCTS_DB
- `artifacts/kitchen-master/src/context/AppContext.tsx` — global state

## Important Notes

- After running codegen, check `lib/api-zod/src/index.ts` and ensure it ONLY exports `./generated/api`
- MealPlan type: one row per plan_date with breakfast/lunch/snack/dinner columns
- API hooks path params are passed as mutation variables (e.g. `{ recipeId: '...' }`)
- Never use `@/lib/...` relative paths for API hooks — always `@workspace/api-client-react`
- `setBaseUrl("")` is called in `main.tsx` to configure the API client for relative path requests
- Vite proxy forwards `/api/*` → `http://localhost:8080` so frontend can hit the API in dev
- DB field names: `qty`, `qty_unit`, `cat_emoji` (kitchen_items); `cuisine`, `diet_types[]`, `prep_time`, `instructions[]` (recipes)
- Admin routes use `total_products`, `total_recipes` field names (not `product_count`, `recipe_count`)
- Products and Admin recipe write endpoints require admin role (`role = 'admin'` in profiles)
- Saved recipes routes: `POST /saved-recipes/:recipeId`, `DELETE /saved-recipes/:recipeId`
- Provision lists route: `POST /provision-lists` (not /generate)

## Authentication Setup

### Google OAuth (required for first-time sign-in)
1. Supabase Dashboard → Authentication → Providers → Google → enable, paste Client ID + Secret
2. Supabase Dashboard → Authentication → URL Configuration → add your app URL to "Redirect URLs"
   - Local dev: `http://localhost:5173` (or whatever port Vite runs on)
   - Replit preview: `https://<your-repl-slug>.<username>.replit.dev`
   - Production: your deployed domain

### Passkeys (WebAuthn) — optional secondary auth
Passkey sign-in defaults to localhost-only. For any deployed environment set these secrets:

| Secret | Example value | Notes |
|---|---|---|
| `WEBAUTHN_RP_ID` | `abc123.replit.dev` | Effective domain (no port, no protocol) |
| `WEBAUTHN_ORIGINS` | `https://abc123.replit.dev,https://myapp.replit.app` | Comma-separated; must include exact origins the browser sends |
| `WEBAUTHN_RP_NAME` | `Kitchen Master` | Display name shown in browser passkey prompt |

Without these env vars, passkeys work on localhost only (all common local ports are whitelisted by default). The app still works fully via Google OAuth regardless.

**Flow**: User signs in with Google first → enrolls a passkey from Profile → subsequent sign-ins can use passkey. Session is established by verifying the WebAuthn assertion server-side, then exchanging a Supabase magic-link token client-side via `supabase.auth.verifyOtp()`.

## Secrets Required

- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_ANON_KEY` — Supabase anon (public) key
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key (backend only)
- `WEBAUTHN_RP_ID` — _(optional)_ WebAuthn Relying Party domain for non-localhost deployments
- `WEBAUTHN_ORIGINS` — _(optional)_ comma-separated allowed WebAuthn origins for non-localhost deployments
- `INSTAMART_AFFILIATE_ID` — _(optional)_ appended to Instamart deep links for revenue attribution
- `BLINKIT_AFFILIATE_ID` — _(optional)_ appended to Blinkit deep links for revenue attribution
- `VITE_API_BASE_URL` — _(web: optional, native iOS/Android: REQUIRED)_ absolute backend URL (e.g. `https://nestnutrin.com`) that the frontend prepends to all `/api/...` calls. **Vite inlines this at BUILD time**, so it must be set in the build environment (Codemagic `vars` / build shell), not at runtime. On web it can be empty (relative `/api` paths are used); inside the Capacitor WebView the origin is `https://localhost`, so without this every API call (Receipt Scan, Snap & Analyze, Barcode, passkeys) fails. Resolved via the shared `API_PREFIX` export in `artifacts/kitchen-master/src/lib/apiBase.ts`.

## Smart Shopping (affiliate)
- Endpoints: `GET /api/shopping/suggestions`, `POST /api/shopping/clicks`, `GET /api/admin/affiliate-stats` (admin)
- Page: `/app/shop` (Smart Shopping). Buy buttons also appear inline on the Planner grocery list (source=`grocery_list`).
- Migration: run `supabase/affiliate_clicks_migration.sql` in the Supabase SQL editor to enable click tracking. Endpoints degrade gracefully when the table is missing.
- Buy buttons open a tab synchronously (popup-blocker safe) then redirect to the tracked deep link.
- **Backend deep-linking** (`artifacts/api-server/src/routes/shopping.ts`) supports exactly **3 stores**: `instamart`, `blinkit`, `noon` (see the `VALID_STORES` list). These are the only stores the backend builds deep links for and accepts in click tracking.
- The broader **10-country / 10-partner** grocery support lives **entirely in the frontend** in the `*Providers.ts` files (e.g. `artifacts/kitchen-master/src/lib/indiaProviders.ts`, `uaeProviders.ts`, and the other per-country modules). The backend is NOT involved in those extra partners.

## Nutrition Data Sources (two separate paths)
Nutrition is resolved by **two distinct pipelines** — do not assume USDA is used everywhere:
- **Recipe nutrition** — `artifacts/api-server/src/lib/nutritionCompute.ts` uses the **USDA FoodData Central API** (`https://api.nal.usda.gov/fdc/v1`, gated on the `USDA_API_KEY` secret). This computes per-recipe macros/calories from parsed ingredients.
- **Barcode / ingredient nutrition** — `artifacts/api-server/src/utils/nutritionLookup.ts` uses a priority chain of **curated fallback table → Gemini AI estimate → Open Food Facts**. This path does **NOT** call USDA.

## Receipt Scanning
- `artifacts/api-server/src/routes/receipts.ts` sends the receipt image **directly to Gemini 2.5 Flash** (`model: "gemini-2.5-flash"`, image passed as `inlineData`) for validation + line-item extraction.
- There is **NO Google Vision / OCR pre-step** — Gemini reads the image itself.

## Meal Planner
- Default per-meal calorie split (`artifacts/kitchen-master/src/pages/planner.tsx`): **Breakfast 25 / Lunch 35 / Snack 10 / Dinner 30** (percentages, must sum to 100).
- The split is user-adjustable in 5% increments via the meal-split panel and persisted to `localStorage` under `nn_mealSplitPct`.
