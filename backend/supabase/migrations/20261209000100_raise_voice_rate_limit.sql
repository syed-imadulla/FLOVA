-- Migration: 20261209000100_raise_voice_rate_limit.sql
-- Voice is FLOVA's main way in: one evening of normal use (a day story, a few bills, a wish, questions)
-- used up the old limit of 50 process-voice calls a day, after which the app fell back to basic
-- on-device matching ("FLOVA AI is offline"). Follow-up answers ("15th", "yes") are already handled on
-- the phone and do not count. New limits per user: 40 calls per 10 minutes, 400 per day.
-- extract-receipt stays as it was. Only the config rows change; counters and RLS are untouched.

UPDATE public.edge_function_rate_limit_configs
SET
  short_window_seconds = 600,
  short_max_calls = 40,
  daily_window_seconds = 86400,
  daily_max_calls = 400,
  updated_at = now()
WHERE function_name = 'process-voice';
