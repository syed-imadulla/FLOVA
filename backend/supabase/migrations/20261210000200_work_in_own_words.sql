-- =====================================================================
-- Work in the person's own words.
-- Onboarding accepts any answer to "What work do you do?" ("mehendi at weddings", "सिलाई का काम").
-- work_description keeps their words; work_profile stays the nearest FLOVA work type, chosen by
-- rules or by the understand-work edge function, and the person can change both in Profile.
-- =====================================================================

alter table public.profiles
  add column if not exists work_description text;

alter table public.profiles
  drop constraint if exists profiles_work_description_len;
alter table public.profiles
  add constraint profiles_work_description_len
  check (work_description is null or char_length(work_description) between 1 and 80);

comment on column public.profiles.work_description is
  'The person''s work in their own words (max 80 chars). work_profile is the nearest FLOVA work type.';

-- understand-work: one call per onboarding or profile edit; generous but bounded.
insert into public.edge_function_rate_limit_configs (
  function_name, short_window_seconds, short_max_calls, daily_window_seconds, daily_max_calls
)
values ('understand-work', 600, 15, 86400, 60)
on conflict (function_name) do update
set short_window_seconds = excluded.short_window_seconds,
    short_max_calls = excluded.short_max_calls,
    daily_window_seconds = excluded.daily_window_seconds,
    daily_max_calls = excluded.daily_max_calls,
    updated_at = now();
