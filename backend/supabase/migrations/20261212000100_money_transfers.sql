-- =====================================================================
-- FLOVA: money moved between the person's own cash and bank / UPI
-- An ATM withdrawal or a cash deposit is neither income nor spending: the
-- total stays the same, only the split between cash and bank changes.
-- Until now voice recognised these and saved nothing, so cash and bank drifted
-- until the next balance count. One row = one move; the app applies it in the
-- balance engine (net zero), and it never enters earnings or spending.
-- =====================================================================

create table if not exists public.money_transfers (
  id uuid primary key default gen_random_uuid(),   -- client-generated id, stable for idempotent retries
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  from_account text not null check (from_account in ('cash', 'bank')),  -- 'bank' includes UPI
  to_account text not null check (to_account in ('cash', 'bank')),
  amount numeric(12,2) not null check (amount > 0 and amount <= 1000000.00),
  transfer_date date not null default (timezone('Asia/Kolkata', now()))::date,
  note text check (note is null or char_length(note) <= 200),
  source text not null default 'manual' check (source in ('manual', 'voice')),
  created_at timestamptz not null default now(),
  constraint money_transfers_two_accounts check (from_account <> to_account)
);

create index if not exists money_transfers_user_date_idx on public.money_transfers (user_id, transfer_date desc);

alter table public.money_transfers enable row level security;

drop policy if exists "money_transfers_select_own" on public.money_transfers;
create policy "money_transfers_select_own" on public.money_transfers
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists "money_transfers_insert_own" on public.money_transfers;
create policy "money_transfers_insert_own" on public.money_transfers
  for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "money_transfers_delete_own" on public.money_transfers;
create policy "money_transfers_delete_own" on public.money_transfers
  for delete to authenticated using (auth.uid() = user_id);

-- A move is never edited: delete it and add the right one, so history stays honest.
revoke all on public.money_transfers from public, anon;
grant select, insert, delete on public.money_transfers to authenticated;

-- Every change is kept in the audit log, like transactions and loans.
alter table public.financial_audit_log
  drop constraint if exists financial_audit_log_entity_type_check;
alter table public.financial_audit_log
  add constraint financial_audit_log_entity_type_check check (
    entity_type in (
      'transaction', 'peer_debt', 'debt_settlement', 'commitment', 'person',
      'expense_group', 'expense_group_member', 'group_expense', 'group_expense_split', 'group_settlement',
      'loan', 'money_transfer'
    )
  );

drop trigger if exists audit_money_transfers_trg on public.money_transfers;
create trigger audit_money_transfers_trg
  after insert or update or delete on public.money_transfers
  for each row execute function public.record_financial_audit_log('money_transfer');

-- "Download my data" includes the new table (same list as 20261211000100_loans.sql, plus transfers).
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  result jsonb;
  t text;
  rows jsonb;
begin
  if uid is null then
    raise exception 'Sign in to download your data' using errcode = '42501';
  end if;

  result := jsonb_build_object('exported_at', now(), 'user_id', uid, 'email', public.export_my_data_email());

  foreach t in array array[
    'profiles', 'transactions', 'payouts', 'commitments', 'balance_checkins',
    'people', 'peer_debts', 'debt_settlements', 'loans',
    'expense_groups', 'expense_group_members', 'group_expenses', 'group_expense_splits', 'group_settlements',
    'money_transfers'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into rows;
      result := result || jsonb_build_object(t, rows);
    end if;
  end loop;

  return result;
end;
$$;

revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;
