-- "Download my data" is the person's backup and their DPDP right of access, so it must hold every
-- table FLOVA keeps for them. Invoices and Wish goals were added after the export was written and
-- were missing; app_errors (crash reports) is added in the next migration. Runs as the caller (RLS).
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

  result := jsonb_build_object('exported_at', now(), 'user_id', uid, 'email', public.export_my_data_email(), 'format', 2);

  foreach t in array array[
    'profiles', 'transactions', 'payouts', 'commitments', 'balance_checkins',
    'people', 'peer_debts', 'debt_settlements', 'loans',
    'expense_groups', 'expense_group_members', 'group_expenses', 'group_expense_splits', 'group_settlements',
    'money_transfers',
    'invoices', 'invoice_items', 'invoice_settlements',
    'wish_goals', 'wish_contributions', 'wish_withdrawals',
    'app_errors'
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
