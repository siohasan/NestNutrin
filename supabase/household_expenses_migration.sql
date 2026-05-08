-- Household expenses ledger.
-- Standalone of receipts: receipts hold grocery line-items that sync into the
-- kitchen inventory, household_expenses hold non-grocery outgoings (rent,
-- utilities, maid, transport, school fees, etc.) for monthly tracking.
--
-- Scanned via the same Gemini OCR pipeline as receipts but with a different
-- prompt that accepts handwritten notes and pulls (category, description,
-- amount).
--
-- One row = one line on a note / receipt / manual entry.

create extension if not exists "uuid-ossp";

create table if not exists public.household_expenses (
  id            uuid primary key default uuid_generate_v4(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  expense_date  date not null default current_date,
  category      text not null,                -- Rent, Utilities, Internet, Maid, Transport, …
  description   text,                         -- free-form ("West Village apt", "Ahmed driver")
  amount        numeric(12, 2) not null check (amount >= 0),
  currency      text not null default 'INR',
  source        text not null default 'manual' check (source in ('manual', 'scan')),
  scan_batch_id uuid,                         -- groups rows extracted from the same image
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists household_expenses_user_date_idx
  on public.household_expenses (user_id, expense_date desc);

-- (No separate month-truncated index: the user_date index above already covers
-- our range scans `where user_id = ? and expense_date >= ? and expense_date < ?`.)

-- updated_at trigger
create or replace function public.set_household_expenses_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_household_expenses_updated_at on public.household_expenses;
create trigger trg_household_expenses_updated_at
  before update on public.household_expenses
  for each row execute function public.set_household_expenses_updated_at();

-- Row-level security: each user only sees & writes their own rows.
alter table public.household_expenses enable row level security;

drop policy if exists household_expenses_select on public.household_expenses;
create policy household_expenses_select on public.household_expenses
  for select using (auth.uid() = user_id);

drop policy if exists household_expenses_insert on public.household_expenses;
create policy household_expenses_insert on public.household_expenses
  for insert with check (auth.uid() = user_id);

drop policy if exists household_expenses_update on public.household_expenses;
create policy household_expenses_update on public.household_expenses
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists household_expenses_delete on public.household_expenses;
create policy household_expenses_delete on public.household_expenses
  for delete using (auth.uid() = user_id);
