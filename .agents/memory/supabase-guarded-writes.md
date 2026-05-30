---
name: Supabase guarded writes for new columns
description: New optional columns must be written best-effort because the user applies .sql migrations manually.
---

In this project the user runs Supabase `.sql` migrations manually, so a newly
added column may not exist yet in a given environment.

**Why:** A hard write to a not-yet-created column (e.g. `gl`) inside the main
insert/update would make the whole recipe save/edit fail (PostgREST error)
until the migration is applied — turning a nice-to-have into an outage.

**How to apply:** Persist new optional columns in a *separate, guarded*
best-effort write (try/catch or ignore-error) after the critical insert/update
succeeds, never inside it. Provide the matching idempotent
`ADD COLUMN IF NOT EXISTS` migration under `supabase/`.
