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
- **Auth**: Supabase auth.signInWithPassword / signUp / signOut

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

## Secrets Required

- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_ANON_KEY` — Supabase anon (public) key
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key (backend only)
