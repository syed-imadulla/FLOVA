-- =====================================================================
-- Data access and deletion requests (DPDP Act 2023, sections 11 and 12).
-- export_my_data(): everything FLOVA stores for the signed-in person, as one JSON document.
--   SECURITY INVOKER, so row level security returns only rows this person may already see.
-- delete_my_account(): deletes the signed-in person's login; every FLOVA table references
--   auth.users with ON DELETE CASCADE, so all of their rows go with it. Receipt photos in
--   storage are removed by the app first (storage objects are not deleted from SQL).
-- The financial audit log stays append-only for everyone else. Only during the caller's own
-- erasure (a transaction-local flag set by delete_my_account) may their own audit rows be removed,
-- and no new audit rows are written for the rows being erased.
-- =====================================================================

-- auth.users is not readable by the authenticated role; read only the caller's own email.
create or replace function public.export_my_data_email()
returns text
language sql
stable
security definer
set search_path = public, auth
as $$
  select email from auth.users where id = auth.uid();
$$;

-- The export itself runs as the caller, so row level security limits it to their own rows.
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
    'people', 'peer_debts', 'debt_settlements',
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

-- Audit log: append-only, except for the person's own rows during their own account erasure.
create or replace function public.enforce_audit_log_immutability()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE'
     and old.user_id is not null
     and pg_catalog.current_setting('flova.erasing_user', true) = old.user_id::text then
    return old;
  end if;
  raise exception 'financial_audit_log is append-only. UPDATE and DELETE operations are strictly prohibited.';
end;
$$;

-- Same as before (20261125000100), plus: write nothing for rows removed by an account erasure.
create or replace function public.record_financial_audit_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entity_type text := tg_argv[0];
  v_user_id uuid;
  v_entity_id uuid;
  v_before jsonb := null;
  v_after jsonb := null;
begin
  if tg_op = 'INSERT' then
    v_user_id := new.user_id;
    v_entity_id := new.id;
    v_after := pg_catalog.to_jsonb(new);
  elsif tg_op = 'UPDATE' then
    v_user_id := new.user_id;
    v_entity_id := new.id;
    v_before := pg_catalog.to_jsonb(old);
    v_after := pg_catalog.to_jsonb(new);
  elsif tg_op = 'DELETE' then
    v_user_id := old.user_id;
    v_entity_id := old.id;
    v_before := pg_catalog.to_jsonb(old);
  end if;

  if v_user_id is not null
     and pg_catalog.current_setting('flova.erasing_user', true) = v_user_id::text then
    return null;
  end if;

  insert into public.financial_audit_log (
    user_id, acting_user_id, entity_type, entity_id, action, state_before, state_after
  ) values (
    v_user_id, auth.uid(), v_entity_type, v_entity_id, tg_op, v_before, v_after
  );

  return null;
end;
$$;

revoke all on function public.enforce_audit_log_immutability() from public, anon, authenticated;
revoke all on function public.record_financial_audit_log() from public, anon, authenticated;

create or replace function public.delete_my_account()
returns void
language plpgsql
volatile
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Sign in to delete your account' using errcode = '42501';
  end if;
  -- Only this transaction, only this person.
  perform pg_catalog.set_config('flova.erasing_user', uid::text, true);
  delete from public.financial_audit_log where user_id = uid;
  -- Cascades to every FLOVA table (all reference auth.users on delete cascade).
  delete from auth.users where id = uid;
  perform pg_catalog.set_config('flova.erasing_user', '', true);
end;
$$;

revoke all on function public.export_my_data() from public, anon;
revoke all on function public.export_my_data_email() from public, anon;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.export_my_data() to authenticated;
grant execute on function public.export_my_data_email() to authenticated;
grant execute on function public.delete_my_account() to authenticated;
