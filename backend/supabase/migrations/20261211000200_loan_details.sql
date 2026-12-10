-- =====================================================================
-- Loans: optional loan details, so FLOVA can show the interest.
--
-- The kisht (EMI) the person pays stays the truth for planning. These optional
-- details only explain it:
--   principal_paise     how much was borrowed (after any down payment)
--   total_kisht         how many kisht the whole loan has (paid + left)
--   interest_rate_bp    the rate as the lender said it, per year, in basis points
--   rate_type           'flat' or 'reducing' (how the lender quoted it)
-- Total interest = kisht x total_kisht - principal, computed in the app.
--
-- Additive only: four nullable columns, checks, a set_loan_details function,
-- and create_loan gains four optional arguments.
-- =====================================================================

alter table public.loans add column if not exists principal_paise bigint;
alter table public.loans add column if not exists total_kisht integer;
alter table public.loans add column if not exists interest_rate_bp integer;
alter table public.loans add column if not exists rate_type text;

alter table public.loans drop constraint if exists loans_principal_check;
alter table public.loans add constraint loans_principal_check
  check (principal_paise is null or principal_paise between 1 and 1000000000);
alter table public.loans drop constraint if exists loans_total_kisht_check;
alter table public.loans add constraint loans_total_kisht_check
  check (total_kisht is null or total_kisht between 1 and 360);
alter table public.loans drop constraint if exists loans_rate_check;
alter table public.loans add constraint loans_rate_check
  check (interest_rate_bp is null or interest_rate_bp between 0 and 10000);
alter table public.loans drop constraint if exists loans_rate_type_check;
alter table public.loans add constraint loans_rate_type_check
  check (
    (interest_rate_bp is null and rate_type is null)
    or (interest_rate_bp is not null and coalesce(rate_type, '') in ('flat', 'reducing'))
  );

-- Checks the details against the loan's kisht: total_kisht covers the kisht still
-- to come, and the kisht never add up to less than what was borrowed.
create or replace function public.loan_details_problem(
  p_kisht_paise bigint,
  p_kisht_left integer,
  p_principal_paise bigint,
  p_total_kisht integer
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_total_kisht is not null and p_total_kisht < p_kisht_left
      then 'Total kisht cannot be less than the kisht still left'
    when p_principal_paise is not null
         and p_principal_paise > p_kisht_paise * coalesce(p_total_kisht, p_kisht_left)
      then 'The kisht add up to less than the amount borrowed. Check the numbers.'
    else null
  end;
$$;

revoke all on function public.loan_details_problem(bigint, integer, bigint, integer) from public, anon;
grant execute on function public.loan_details_problem(bigint, integer, bigint, integer) to authenticated;

-- create_loan gains the optional details. The old 8-argument version is dropped so
-- PostgREST never has two candidates for the same call (it was not used by any released app).
drop function if exists public.create_loan(text, text, text, bigint, integer, date, text, date);

create or replace function public.create_loan(
  p_lender_name text,
  p_lender_kind text,
  p_title text,
  p_kisht_paise bigint,
  p_kisht_left integer,
  p_next_due date,
  p_kisht_every text default 'month',
  p_taken_on date default null,
  p_principal_paise bigint default null,
  p_total_kisht integer default null,
  p_interest_rate_bp integer default null,
  p_rate_type text default null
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
  v_problem text;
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
  v_problem := public.loan_details_problem(p_kisht_paise, p_kisht_left, p_principal_paise, p_total_kisht);
  if v_problem is not null then
    raise exception '%', v_problem using errcode = '22023';
  end if;

  insert into public.loans (user_id, lender_name, lender_kind, title, kisht_every, taken_on,
                            principal_paise, total_kisht, interest_rate_bp, rate_type)
  values (v_user_id, trim(p_lender_name), coalesce(p_lender_kind, 'finance'), v_title,
          coalesce(p_kisht_every, 'month'), p_taken_on,
          p_principal_paise, p_total_kisht, p_interest_rate_bp, p_rate_type)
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

revoke all on function public.create_loan(text, text, text, bigint, integer, date, text, date, bigint, integer, integer, text) from public, anon;
grant execute on function public.create_loan(text, text, text, bigint, integer, date, text, date, bigint, integer, integer, text) to authenticated;

-- Add or change the details of an existing loan (for example one moved in from Bills).
-- Pass nulls to clear them.
create or replace function public.set_loan_details(
  p_loan_id uuid,
  p_principal_paise bigint,
  p_total_kisht integer,
  p_interest_rate_bp integer,
  p_rate_type text
)
returns public.loans
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_loan public.loans;
  v_kisht_paise bigint;
  v_left integer;
  v_problem text;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select * into v_loan from public.loans where id = p_loan_id and user_id = v_user_id for update;
  if not found then
    raise exception 'Loan not found' using errcode = 'P0002';
  end if;

  select max((amount * 100)::bigint), count(*) filter (where status = 'upcoming')::integer
    into v_kisht_paise, v_left
    from public.commitments
   where loan_id = v_loan.id and user_id = v_user_id and status <> 'cancelled';

  v_problem := public.loan_details_problem(coalesce(v_kisht_paise, 0), coalesce(v_left, 0), p_principal_paise, p_total_kisht);
  if v_problem is not null then
    raise exception '%', v_problem using errcode = '22023';
  end if;

  update public.loans
     set principal_paise = p_principal_paise,
         total_kisht = p_total_kisht,
         interest_rate_bp = p_interest_rate_bp,
         rate_type = p_rate_type
   where id = v_loan.id
  returning * into v_loan;
  return v_loan;
end;
$$;

revoke all on function public.set_loan_details(uuid, bigint, integer, integer, text) from public, anon;
grant execute on function public.set_loan_details(uuid, bigint, integer, integer, text) to authenticated;
