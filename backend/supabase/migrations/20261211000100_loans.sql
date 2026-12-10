-- =====================================================================
-- FLOVA Udhaar & loans, Phase 1: bank / finance loans with kisht (EMIs).
--
-- A loan is one row in public.loans plus ONE non-repeating commitments row per
-- remaining kisht (kind = 'debt', loan_id set). The existing engine already holds
-- back only the kisht that fall inside its window, so a ₹38,400 loan with a ₹3,200
-- kisht never reserves the whole balance. "₹ left", "kisht left" and "paid this
-- month" are derived from the linked rows: no counters to keep in sync.
--
-- Additive only: new table, two nullable commitments columns, a paid_on trigger,
-- three RPCs, audit + export wiring.
-- =====================================================================

-- 1. Loans ------------------------------------------------------------
create table if not exists public.loans (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  lender_name  text not null check (char_length(trim(lender_name)) between 1 and 80),
  lender_kind  text not null default 'finance'
               check (lender_kind in ('bank', 'finance', 'app', 'moneylender', 'other')),
  title        text not null check (char_length(trim(title)) between 1 and 80),
  kisht_every  text not null default 'month' check (kisht_every in ('week', 'month')),
  taken_on     date,
  status       text not null default 'active' check (status in ('active', 'closed')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, user_id)
);

create index if not exists loans_user_id_idx on public.loans (user_id);

alter table public.loans enable row level security;

drop policy if exists "loans_select_own" on public.loans;
create policy "loans_select_own" on public.loans
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists "loans_insert_own" on public.loans;
create policy "loans_insert_own" on public.loans
  for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "loans_update_own" on public.loans;
create policy "loans_update_own" on public.loans
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "loans_delete_own" on public.loans;
create policy "loans_delete_own" on public.loans
  for delete to authenticated using (auth.uid() = user_id);

revoke all on public.loans from public, anon;
grant select, insert, update, delete on public.loans to authenticated;

drop trigger if exists set_loans_updated_at on public.loans;
create trigger set_loans_updated_at
  before update on public.loans
  for each row execute function public.set_updated_at();

-- 2. Commitments: link to a loan + the date a kisht was paid ------------
alter table public.commitments add column if not exists loan_id uuid;
alter table public.commitments add column if not exists paid_on date;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'commitments_loan_fk'
  ) then
    alter table public.commitments
      add constraint commitments_loan_fk
      foreign key (loan_id, user_id) references public.loans (id, user_id) on delete cascade;
  end if;
end $$;

create index if not exists commitments_loan_id_idx on public.commitments (loan_id) where loan_id is not null;

-- paid_on follows status on every path (close_commitment_occurrence, setCommitmentStatus, edits).
create or replace function public.commitments_track_paid_on()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'paid' then
    if tg_op = 'INSERT' or old.status is distinct from 'paid' or new.paid_on is null then
      new.paid_on := coalesce(new.paid_on, (pg_catalog.now() at time zone 'Asia/Kolkata')::date);
    end if;
  else
    new.paid_on := null;
  end if;
  return new;
end;
$$;

drop trigger if exists commitments_track_paid_on_trg on public.commitments;
create trigger commitments_track_paid_on_trg
  before insert or update of status, paid_on on public.commitments
  for each row execute function public.commitments_track_paid_on();

revoke all on function public.commitments_track_paid_on() from public, anon, authenticated;

-- 3. Audit trail for loans ----------------------------------------------
alter table public.financial_audit_log
  drop constraint if exists financial_audit_log_entity_type_check;
alter table public.financial_audit_log
  add constraint financial_audit_log_entity_type_check check (
    entity_type in (
      'transaction', 'peer_debt', 'debt_settlement', 'commitment', 'person',
      'expense_group', 'expense_group_member', 'group_expense', 'group_expense_split', 'group_settlement',
      'loan'
    )
  );

drop trigger if exists audit_loans_trg on public.loans;
create trigger audit_loans_trg
  after insert or update or delete on public.loans
  for each row execute function public.record_financial_audit_log('loan');

-- 4. RPCs ----------------------------------------------------------------
-- Kisht n (0-based) of a schedule that starts on p_first. Months are added from the
-- first date, so 31 Jan -> 28 Feb -> 31 Mar does not drift.
create or replace function public.loan_kisht_due(p_first date, p_every text, p_n integer)
returns date
language sql
immutable
set search_path = ''
as $$
  select case p_every
    when 'week' then (p_first + pg_catalog.make_interval(weeks => p_n))::date
    else (p_first + pg_catalog.make_interval(months => p_n))::date
  end;
$$;

create or replace function public.create_loan(
  p_lender_name text,
  p_lender_kind text,
  p_title text,
  p_kisht_paise bigint,
  p_kisht_left integer,
  p_next_due date,
  p_kisht_every text default 'month',
  p_taken_on date default null
)
returns public.loans
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_loan public.loans;
  v_title text := trim(coalesce(p_title, ''));
  i integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_kisht_paise is null or p_kisht_paise < 1 or p_kisht_paise > 100000000 then
    raise exception 'Kisht must be between ₹0.01 and ₹10,00,000' using errcode = '22023';
  end if;
  if p_kisht_left is null or p_kisht_left < 1 or p_kisht_left > 120 then
    raise exception 'Kisht left must be between 1 and 120' using errcode = '22023';
  end if;
  if p_next_due is null then
    raise exception 'Next kisht date is required' using errcode = '22023';
  end if;
  if coalesce(p_kisht_every, 'month') not in ('week', 'month') then
    raise exception 'Kisht must be every week or every month' using errcode = '22023';
  end if;

  insert into public.loans (user_id, lender_name, lender_kind, title, kisht_every, taken_on)
  values (v_user_id, trim(p_lender_name), coalesce(p_lender_kind, 'finance'), v_title,
          coalesce(p_kisht_every, 'month'), p_taken_on)
  returning * into v_loan;

  for i in 0 .. p_kisht_left - 1 loop
    insert into public.commitments (user_id, title, amount, due_date, category, kind, status, loan_id)
    values (
      v_user_id,
      left(v_title || ' kisht', 80),
      (p_kisht_paise::numeric / 100)::numeric(12,2),
      public.loan_kisht_due(p_next_due, coalesce(p_kisht_every, 'month'), i),
      'emi',
      'debt',
      'upcoming',
      v_loan.id
    );
  end loop;

  return v_loan;
end;
$$;

-- Turn an existing "Debt / EMI" bill into a loan. That row becomes the first kisht
-- (its repeat is cleared, so nothing else projects it); the rest follow its repeat
-- rule, or monthly when it had none.
create or replace function public.convert_commitment_to_loan(
  p_commitment_id uuid,
  p_lender_name text,
  p_lender_kind text,
  p_kisht_left integer
)
returns public.loans
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_row public.commitments%rowtype;
  v_every text;
  v_loan public.loans;
  i integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_kisht_left is null or p_kisht_left < 1 or p_kisht_left > 120 then
    raise exception 'Kisht left must be between 1 and 120' using errcode = '22023';
  end if;

  select * into v_row
    from public.commitments
   where id = p_commitment_id and user_id = v_user_id
   for update;
  if not found then
    raise exception 'Bill not found' using errcode = 'P0002';
  end if;
  if v_row.kind <> 'debt' or v_row.status <> 'upcoming' or v_row.loan_id is not null then
    raise exception 'Only an upcoming Debt / EMI bill that is not already a loan can be moved'
      using errcode = '22023';
  end if;

  -- Weekly bills stay weekly; anything else (monthly, every N months, yearly, none) becomes monthly.
  v_every := case when v_row.repeat_unit = 'week' and coalesce(v_row.repeat_every, 1) = 1 then 'week' else 'month' end;

  insert into public.loans (user_id, lender_name, lender_kind, title, kisht_every)
  values (v_user_id, trim(p_lender_name), coalesce(p_lender_kind, 'finance'), v_row.title, v_every)
  returning * into v_loan;

  update public.commitments
     set loan_id = v_loan.id,
         category = 'emi',
         repeat_unit = null, repeat_every = null, series_id = null, series_start = null
   where id = v_row.id;

  for i in 1 .. p_kisht_left - 1 loop
    insert into public.commitments (user_id, title, amount, due_date, category, kind, status, loan_id)
    values (v_user_id, v_row.title, v_row.amount, public.loan_kisht_due(v_row.due_date, v_every, i),
            'emi', 'debt', 'upcoming', v_loan.id);
  end loop;

  return v_loan;
end;
$$;

-- Close a loan (paid off early, or entered by mistake): the kisht still to come are
-- cancelled, paid ones stay as history.
create or replace function public.close_loan(p_loan_id uuid)
returns public.loans
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_loan public.loans;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select * into v_loan from public.loans where id = p_loan_id and user_id = v_user_id for update;
  if not found then
    raise exception 'Loan not found' using errcode = 'P0002';
  end if;

  update public.commitments
     set status = 'cancelled'
   where loan_id = v_loan.id and user_id = v_user_id and status = 'upcoming';

  update public.loans set status = 'closed' where id = v_loan.id returning * into v_loan;
  return v_loan;
end;
$$;

revoke all on function public.loan_kisht_due(date, text, integer) from public, anon;
grant execute on function public.loan_kisht_due(date, text, integer) to authenticated;
revoke all on function public.create_loan(text, text, text, bigint, integer, date, text, date) from public, anon;
grant execute on function public.create_loan(text, text, text, bigint, integer, date, text, date) to authenticated;
revoke all on function public.convert_commitment_to_loan(uuid, text, text, integer) from public, anon;
grant execute on function public.convert_commitment_to_loan(uuid, text, text, integer) to authenticated;
revoke all on function public.close_loan(uuid) from public, anon;
grant execute on function public.close_loan(uuid) to authenticated;

-- 5. "Download my data" includes loans ------------------------------------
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
    'expense_groups', 'expense_group_members', 'group_expenses', 'group_expense_splits', 'group_settlements'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into rows;
      result := result || jsonb_build_object(t, rows);
    end if;
  end loop;

  return result;
end;
$$;
