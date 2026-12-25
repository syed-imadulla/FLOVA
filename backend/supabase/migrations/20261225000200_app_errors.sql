-- Private crash reports. When a screen breaks, the app records what went wrong (message, a short
-- stack, the screen path, app version) so it can be fixed. No third-party tracker, no amounts, no
-- notes, no query strings. Each person can write and read only their own reports; they are capped
-- per hour, kept 90 days, included in "Download my data" and deleted with the account (cascade).
create table if not exists public.app_errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('error', 'unhandled', 'render', 'native')),
  message text not null check (char_length(message) between 1 and 500),
  stack text check (stack is null or char_length(stack) <= 4000),
  route text check (route is null or char_length(route) <= 200),
  app_version text check (app_version is null or char_length(app_version) <= 20),
  platform text check (platform is null or platform in ('android', 'web')),
  user_agent text check (user_agent is null or char_length(user_agent) <= 300)
);

create index if not exists app_errors_user_created_idx on public.app_errors (user_id, created_at desc);
create index if not exists app_errors_created_idx on public.app_errors (created_at desc);

alter table public.app_errors enable row level security;

drop policy if exists "app_errors_insert_own" on public.app_errors;
create policy "app_errors_insert_own" on public.app_errors
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "app_errors_select_own" on public.app_errors;
create policy "app_errors_select_own" on public.app_errors
  for select to authenticated using (user_id = auth.uid());

revoke all on public.app_errors from anon;
grant select, insert on public.app_errors to authenticated;

-- At most 30 reports per person per hour (a crash loop must not flood the table), and reports
-- older than 90 days are cleared as new ones arrive. Over the cap the row is quietly dropped.
create or replace function public.app_errors_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  recent int;
begin
  select count(*) into recent from public.app_errors
   where user_id = new.user_id and created_at > now() - interval '1 hour';
  if recent >= 30 then
    return null;
  end if;
  delete from public.app_errors where user_id = new.user_id and created_at < now() - interval '90 days';
  new.created_at := now();
  return new;
end;
$$;

revoke all on function public.app_errors_guard() from public, anon, authenticated;

drop trigger if exists app_errors_guard on public.app_errors;
create trigger app_errors_guard before insert on public.app_errors
  for each row execute function public.app_errors_guard();
