---
name: Running DDL against the project's Supabase from Replit
description: How to apply schema changes (ALTER/CREATE) to the external Supabase DB — the only method that works from this Replit container.
---

# Applying DDL to Supabase from this Replit

**Rule:** To run schema DDL (ALTER TABLE / CREATE TABLE) against the project's
Supabase, use the **Supabase Management API**, not psql:

```
POST https://api.supabase.com/v1/projects/{ref}/database/query
Authorization: Bearer ${SUPABASE_ACCESS_TOKEN}
body: { "query": "<SQL>" }
```

`ref` = the subdomain of `VITE_SUPABASE_URL` (e.g. `https://<ref>.supabase.co`).
A 201 with `[]` means success.

**Why:** every direct Postgres route fails from this container:
- `DATABASE_URL` / `PGHOST` point to Replit's **built-in** Postgres (`helium`),
  which is empty — NOT Supabase. App data lives only in Supabase.
- The Supabase direct host `db.<ref>.supabase.co` resolves to **IPv6 only** →
  "Network is unreachable" (Replit has no IPv6 egress).
- The pooler (`aws-0-<region>.pooler.supabase.com`) needs the correct region or
  it returns "Tenant/user not found"; the region isn't known here.
- There is **no `exec_sql` RPC** exposed via PostgREST.

**How to apply:** data reads/writes still go through the PostgREST REST API
(`${VITE_SUPABASE_URL}/rest/v1/...` with `SUPABASE_SERVICE_ROLE_KEY`); only DDL
needs the Management API. Migration `.sql` files in `supabase/` are written with
idempotent `ADD COLUMN IF NOT EXISTS` but are NOT auto-applied — they must be run
manually (now via the Management API).

**Where to run it:** the `code_execution` JS sandbox does NOT have the secrets in
`process.env` (they're undefined there). The `bash` tool DOES — Replit injects
SUPABASE_ACCESS_TOKEN / VITE_SUPABASE_URL as env vars in the shell. So run the
Management-API fetch as a `node -e '...'` inline script via bash, not in
code_execution. Do NOT run the full `migrate:supabase` script blindly: schema.sql
contains `saved_community_recipes` with an FK to `community_recipes`, which only
exists after the community migration — so a full schema apply fails until that's
run. Apply just the targeted migration file instead.
