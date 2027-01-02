-- Row Level Security: work out auth.uid() once per query, not once per row.
-- `(select auth.uid())` lets Postgres run it once (an init plan); a bare `auth.uid()` runs for every
-- row it checks. Same rule, same result: only how often it is computed changes (Supabase linter
-- "auth_rls_initplan"). Older tables (invoices, wish, loans, money transfers, app errors, rate
-- limits) still used the bare form; this rewrites every such public policy in place.
do $$
declare
  p record;
  q text;
  c text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (qual like '%auth.uid()%' or with_check like '%auth.uid()%')
  loop
    q := null;
    c := null;
    if p.qual is not null and p.qual like '%auth.uid()%' and p.qual !~* 'select\s+auth\.uid\(\)' then
      q := replace(p.qual, 'auth.uid()', '(select auth.uid())');
    end if;
    if p.with_check is not null and p.with_check like '%auth.uid()%' and p.with_check !~* 'select\s+auth\.uid\(\)' then
      c := replace(p.with_check, 'auth.uid()', '(select auth.uid())');
    end if;
    if q is not null then
      execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, q);
    end if;
    if c is not null then
      execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, c);
    end if;
  end loop;
end $$;
