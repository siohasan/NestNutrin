// Vercel serverless entry point for the entire Express API.
//
// On Replit the API ran as one always-on Express server (src/index.ts calls
// app.listen). On Vercel we don't run a persistent server — Vercel turns this
// file into a serverless function. The catch-all name ([...slug]) makes every
// /api/* request invoke this function; we hand the request straight to the
// existing Express app, which does its own internal routing (app.use("/api", …)).
//
// req.url still carries the full "/api/…" path, so the app's "/api" mount matches
// unchanged. No route code had to change for the platform move.
//
// We import the pre-bundled, self-contained app (built by the api-server's
// esbuild step into dist/app.mjs) rather than the TS source, so Vercel's
// function bundler never has to resolve the pnpm workspace graph.
// @ts-expect-error - built artifact, present after the Vercel buildCommand runs
import app from "../artifacts/api-server/dist/app.mjs";

export default app;
