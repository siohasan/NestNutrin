#!/usr/bin/env node
/**
 * Supabase migration script via Management API
 *
 * Usage: pnpm --filter @workspace/scripts run migrate:supabase
 *
 * Required environment variables:
 *   VITE_SUPABASE_URL       — Supabase project URL (e.g. https://xxx.supabase.co)
 *   SUPABASE_ACCESS_TOKEN   — Personal access token from supabase.com/dashboard/account/tokens
 *
 * What it does:
 *   1. Parses schema.sql and executes the schema (tables, RLS, policies, trigger) as one unit
 *   2. Executes seed recipes and seed products as separate units
 *   3. Hard-verifies: required table names, RLS enabled, required policies,
 *      on_auth_user_created trigger on auth.users, and seed row counts
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const accessToken = process.env.SUPABASE_ACCESS_TOKEN;

if (!supabaseUrl) {
  console.error('ERROR: VITE_SUPABASE_URL is not set');
  process.exit(1);
}
if (!accessToken) {
  console.error('ERROR: SUPABASE_ACCESS_TOKEN is not set');
  console.error('Create one at: https://supabase.com/dashboard/account/tokens');
  process.exit(1);
}

const match = supabaseUrl.match(/https:\/\/([^.]+)\.supabase\.co/);
if (!match) {
  console.error('ERROR: Could not extract project ref from VITE_SUPABASE_URL:', supabaseUrl);
  process.exit(1);
}
const projectRef = match[1];
console.log(`Project ref: ${projectRef}\n`);

/** POST a SQL string to the Supabase Management API; returns parsed response body */
async function execSql(sql, label) {
  const response = await fetch(
    `https://api.supabase.com/v1/projects/${projectRef}/database/query`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query: sql.trim() }),
    }
  );
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!response.ok) {
    const msg = typeof data === 'object' ? (data.message || JSON.stringify(data)) : String(data);
    throw new Error(`[${label}] ${msg.trim()}`);
  }
  return data;
}

/** Run a read query and return result rows */
async function query(sql) {
  return execSql(sql, 'query');
}

// ─── Read schema.sql (single source of truth for schema) ──────────────────────
const __filename = fileURLToPath(import.meta.url);
const __dir = dirname(__filename);
const schemaPath = join(__dir, '../../artifacts/api-server/src/db/schema.sql');
const fullSql = readFileSync(schemaPath, 'utf-8');

// Split using the explicit section delimiter comments in schema.sql:
//   "-- SEED: 30 recipes..." marks the start of the recipes seed block
//   "-- SEED: Products catalogue" marks the start of the products seed block
// These markers are intentional and stable; the migration script depends on them.
const RECIPE_SEED_MARKER  = '-- SEED: 30 recipes';
const PRODUCT_SEED_MARKER = '-- SEED: Products catalogue';
const recipeIdx  = fullSql.indexOf(RECIPE_SEED_MARKER);
const productIdx = fullSql.indexOf(PRODUCT_SEED_MARKER);

if (recipeIdx < 0) {
  console.error('ERROR: Could not find recipe seed section marker in schema.sql');
  console.error('Expected to find: "-- SEED: 30 recipes"');
  process.exit(1);
}

const schemaSql  = fullSql.slice(0, recipeIdx).trim();
const recipeSql  = productIdx > recipeIdx
  ? fullSql.slice(recipeIdx, productIdx).trim()
  : fullSql.slice(recipeIdx).trim();
const productSql = productIdx > 0 ? fullSql.slice(productIdx).trim() : '';

// ─── Step 1: Apply schema from schema.sql ─────────────────────────────────────
console.log('Step 1: Schema (tables, RLS, policies, trigger) from schema.sql');
try {
  await execSql(schemaSql, 'schema');
  console.log('  ✓ Schema applied');
} catch (err) {
  // Policy/trigger already-exists errors are expected on re-runs — safe to ignore
  if (err.message.includes('already exists')) {
    console.log('  ~ Schema already applied (some objects already exist, skipped)');
  } else {
    console.error(`  ✗ Schema failed: ${err.message}`);
    process.exit(1);
  }
}

// ─── Step 2: Seed recipes from schema.sql ─────────────────────────────────────
console.log('\nStep 2: Seed recipes from schema.sql');
try {
  await execSql(recipeSql, 'seed-recipes');
  console.log('  ✓ Recipes seeded');
} catch (err) {
  // ON CONFLICT DO NOTHING means this block succeeds even with duplicates;
  // any error here is a real failure
  console.error(`  ✗ Recipe seed failed: ${err.message}`);
  process.exit(1);
}

// ─── Step 3: Seed products from schema.sql ────────────────────────────────────
if (productSql) {
  console.log('\nStep 3: Seed products from schema.sql');
  try {
    await execSql(productSql, 'seed-products');
    console.log('  ✓ Products seeded');
  } catch (err) {
    console.error(`  ✗ Product seed failed: ${err.message}`);
    process.exit(1);
  }
}

// ─── Step 4: Hard verification ────────────────────────────────────────────────
console.log('\nStep 4: Verification');
const errors = [];

const REQUIRED_TABLES = [
  'profiles', 'household_members', 'kitchen_items', 'meal_plans',
  'provision_lists', 'recipes', 'saved_recipes', 'products',
];

// 4a. Required tables exist
const tableRows = await query(`
  SELECT table_name FROM information_schema.tables
  WHERE table_schema = 'public' ORDER BY table_name;
`);
const existingTables = tableRows.map(r => r.table_name);
const missingTables = REQUIRED_TABLES.filter(t => !existingTables.includes(t));
if (missingTables.length > 0) {
  errors.push(`Missing tables: ${missingTables.join(', ')}`);
} else {
  console.log(`  ✓ All ${REQUIRED_TABLES.length} required tables present`);
}

// 4b. RLS enabled on all required tables (via pg_class.relrowsecurity)
const rlsRows = await query(`
  SELECT relname FROM pg_class
  WHERE relnamespace = 'public'::regnamespace
    AND relkind = 'r'
    AND relrowsecurity = true
  ORDER BY relname;
`);
const rlsEnabled = rlsRows.map(r => r.relname);
const missingRls = REQUIRED_TABLES.filter(t => !rlsEnabled.includes(t));
if (missingRls.length > 0) {
  errors.push(`RLS not enabled on: ${missingRls.join(', ')}`);
} else {
  console.log(`  ✓ RLS enabled on all ${REQUIRED_TABLES.length} tables`);
}

// 4c. Required RLS policies present (via pg_policies)
const REQUIRED_POLICIES = [
  'Users can view own profile',
  'Users can update own profile',
  'Users can insert own profile',
  'Users can manage own household members',
  'Users can manage own kitchen items',
  'Users can manage own meal plans',
  'Users can manage own provision lists',
  'Users can manage own saved recipes',
  'All users can read active recipes',
  'Admins can manage recipes',
  'All users can read active products',
  'Admins can manage products',
];
const policyRows = await query(`
  SELECT policyname FROM pg_policies WHERE schemaname = 'public';
`);
const existingPolicies = policyRows.map(r => r.policyname);
const missingPolicies = REQUIRED_POLICIES.filter(p => !existingPolicies.includes(p));
if (missingPolicies.length > 0) {
  errors.push(`Missing RLS policies: ${missingPolicies.join(', ')}`);
} else {
  console.log(`  ✓ All ${REQUIRED_POLICIES.length} required RLS policies present`);
}

// 4d. on_auth_user_created trigger on auth.users
const triggerRows = await query(`
  SELECT trigger_name FROM information_schema.triggers
  WHERE trigger_name = 'on_auth_user_created'
    AND event_object_schema = 'auth'
    AND event_object_table = 'users';
`);
if (triggerRows.length === 0) {
  errors.push('on_auth_user_created trigger not found on auth.users');
} else {
  console.log('  ✓ on_auth_user_created trigger present on auth.users');
}

// 4e. Seed row counts above minimum thresholds
const countRows = await query(`
  SELECT
    (SELECT COUNT(*) FROM recipes)  AS recipes,
    (SELECT COUNT(*) FROM products) AS products;
`);
const recipeCount  = parseInt(countRows[0].recipes,  10);
const productCount = parseInt(countRows[0].products, 10);
if (recipeCount < 30)  errors.push(`Expected >=30 recipes, got ${recipeCount}`);
else console.log(`  ✓ Recipes seeded: ${recipeCount} (>= 30)`);
if (productCount < 65) errors.push(`Expected >=65 products, got ${productCount}`);
else console.log(`  ✓ Products seeded: ${productCount} (>= 65)`);

// ─── Final result ──────────────────────────────────────────────────────────────
if (errors.length > 0) {
  console.error('\nVerification FAILED:');
  errors.forEach(e => console.error('  ✗', e));
  process.exit(1);
}

console.log('\n✓ All checks passed — database is fully set up and ready!');
