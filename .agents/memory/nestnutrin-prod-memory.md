---
name: NestNutrin prod heap & base64 images
description: Production OOM cause — base64 images stored in DB rows must never be selected in bulk/list queries.
---

# Production heap is small (~256MB) — never load stored base64 images in bulk

**Rule:** Scanned photos (receipts/meals/expenses) are stored as full base64
`image_data_url` strings inside Postgres rows (e.g. `receipt_scans.image_data_url`).
Any list/analytics query that uses `select("*")` on such a table pulls every
photo into memory and crashes the deployment with
`FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory`.
Always project explicit columns and exclude the base64 image column unless a
single record's image is actually needed.

**Why:** The autoscale deployment's V8 old-space heap caps around 256MB (GC logs
show death at ~255–260MB). It worked early on, then started hanging/crashing as a
user accumulated saved receipts — the `GET /api/receipts` list query
(`select("*, receipt_items(*)")`) loaded all stored base64 photos at once. A hung
"Analyzing…" spinner with no client timeout was actually the server OOM-crashing
mid-request.

**How to apply:** When adding/editing any endpoint that reads a table holding
base64 media, list the columns you return and leave out the image blob. Client-side
image compression before upload also helps bound row size. If diagnosing a "scan
hangs forever / used to be fast" report on a deployed app, check production logs for
heap-limit OOM before touching AI/timeout code.
