  -- =====================================================================
  -- FLOVA 2.0 | Phase 1 Proposed Future Migration (FOR REVIEW ONLY)
  -- NOT in backend/supabase/migrations/ — NOT executed against production.
  -- Purpose:
  --   1. Persist internal own-account transfers (cash <-> bank) without
  --      polluting transactions (income/expense) or daily ₹10L limits.
  --   2. Support partial payments & recurrence metadata on commitments.
  -- =====================================================================

  -- 1. Internal own-account transfers (cash <-> bank)
  create table if not exists public.account_transfers (
    id            uuid primary key default gen_random_uuid(),
    user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    from_account  text not null check (from_account in ('cash', 'bank')),
    to_account    text not null check (to_account in ('cash', 'bank')),
    amount        numeric(12,2) not null check (amount > 0),
    transfer_date date not null default current_date,
    note          text check (note is null or char_length(note) <= 200),
    created_at    timestamptz not null default now(),
    constraint account_transfers_distinct_accounts check (from_account <> to_account)
  );

  create index if not exists account_transfers_user_date_idx
    on public.account_transfers (user_id, transfer_date desc);

  alter table public.account_transfers enable row level security;

  drop policy if exists account_transfers_select_own on public.account_transfers;
  create policy account_transfers_select_own
    on public.account_transfers for select to authenticated
    using (auth.uid() = user_id);

  drop policy if exists account_transfers_insert_own on public.account_transfers;
  create policy account_transfers_insert_own
    on public.account_transfers for insert to authenticated
    with check (auth.uid() = user_id);

  drop policy if exists account_transfers_delete_own on public.account_transfers;
  create policy account_transfers_delete_own
    on public.account_transfers for delete to authenticated
    using (auth.uid() = user_id);

  grant select, insert, delete on public.account_transfers to authenticated;

  -- 2. Commitments partial payment & recurrence (optional future extension)
  alter table public.commitments
    add column if not exists paid_amount numeric(12,2) not null default 0,
    add column if not exists recurrence text;

  alter table public.commitments
    drop constraint if exists commitments_paid_amount_rule;

  alter table public.commitments
    add constraint commitments_paid_amount_rule check (
      paid_amount >= 0 and paid_amount <= amount
    );

  alter table public.commitments
    drop constraint if exists commitments_recurrence_rule;

  alter table public.commitments
    add constraint commitments_recurrence_rule check (
      recurrence is null or recurrence in ('none', 'weekly', 'monthly', 'yearly')
    );
