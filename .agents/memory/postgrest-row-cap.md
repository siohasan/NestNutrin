---
name: PostgREST max-rows cap (Supabase)
description: Supabase REST/supabase-js silently truncates any select to 1000 rows; affects counts, distinct lists, and full-table reads.
---

Supabase's PostgREST enforces a server-side `max-rows` cap of **1000** on this
project. A single `.select()` (even with `.limit(2000)`, even with the service
role key) returns at most 1000 rows and sets `Content-Range: 0-999/*` — no error,
no warning.

**Why it bites:** any "read the whole table" or "aggregate in app code" pattern is
wrong above 1000 rows. Distinct-category lists, counts, and "browse all" endpoints
silently drop rows. (NestNutrin catalog has 1500 meals across 11 categories; a
naive distinct-category scan reported only 10 categories / wrong counts.)

**How to apply:**
- For counts/aggregations, do it SQL-side: create a `group by` view (e.g.
  `nn_category_counts`) and select from it (few rows, never capped).
- For "return every matching row", page with `.range(from, from+999)` in a loop
  until a page returns `< 1000`, concatenating results. Always add a stable
  `.order("id")` tiebreaker so paging never drops/duplicates across ranges.
- DDL (creating the view) must still go through the Supabase Management API — see
  supabase-ddl-from-replit.md.
