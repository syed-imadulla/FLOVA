-- =====================================================================
-- Learned daily essentials.
-- FLOVA learns what a person really spends per day on home and work from their own confirmed
-- entries (computed in deterministic TypeScript, frontend/src/engine/spendingIntelligence.ts).
-- The onboarding answers daily_living_estimate / daily_work_estimate are never overwritten:
-- learned values live in their own columns, and essentials_source says which one to use.
-- =====================================================================

alter table public.profiles
  add column if not exists learned_daily_living numeric(12,2),
  add column if not exists learned_daily_work numeric(12,2),
  add column if not exists learned_days smallint,
  add column if not exists learned_at timestamptz,
  add column if not exists essentials_source text not null default 'auto';

alter table public.profiles drop constraint if exists profiles_learned_daily_living_range;
alter table public.profiles add constraint profiles_learned_daily_living_range
  check (learned_daily_living is null or (learned_daily_living >= 0 and learned_daily_living <= 1000000));
alter table public.profiles drop constraint if exists profiles_learned_daily_work_range;
alter table public.profiles add constraint profiles_learned_daily_work_range
  check (learned_daily_work is null or (learned_daily_work >= 0 and learned_daily_work <= 1000000));
alter table public.profiles drop constraint if exists profiles_learned_days_range;
alter table public.profiles add constraint profiles_learned_days_range
  check (learned_days is null or (learned_days >= 0 and learned_days <= 366));
alter table public.profiles drop constraint if exists profiles_essentials_source_check;
alter table public.profiles add constraint profiles_essentials_source_check
  check (essentials_source in ('auto', 'mine'));

comment on column public.profiles.learned_daily_living is
  'Average daily home spending learned from the last 30 completed days; null until enough history (14 days).';
comment on column public.profiles.learned_daily_work is
  'Average daily work spending learned from the last 30 completed days; null until enough history (14 days).';
comment on column public.profiles.learned_days is 'Calendar days the learned averages cover.';
comment on column public.profiles.learned_at is 'When the learned averages were last computed.';
comment on column public.profiles.essentials_source is
  'auto = learned average once ready, else the onboarding answer; mine = the onboarding answer when given.';
