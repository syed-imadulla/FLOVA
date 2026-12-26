-- =====================================================================
-- Migration: 20261226000100_speak_tts_rate_limit.sql
-- Gives the speak-tts Edge Function a rate-limit bucket.
--
-- speak-tts turns FLOVA's replies into speech with Sarvam, a paid API,
-- and had no limit: one signed-in account (or a script using it) could
-- run up the bill. The limit is generous for real use (a reply per Ask
-- FLOVA answer or voice confirmation); past it the app speaks with the
-- phone's own voice, so nobody loses a feature.
-- =====================================================================

INSERT INTO public.edge_function_rate_limit_configs (
  function_name,
  short_window_seconds,
  short_max_calls,
  daily_window_seconds,
  daily_max_calls
)
VALUES
  ('speak-tts', 600, 40, 86400, 300)
ON CONFLICT (function_name) DO UPDATE
SET
  short_window_seconds = EXCLUDED.short_window_seconds,
  short_max_calls = EXCLUDED.short_max_calls,
  daily_window_seconds = EXCLUDED.daily_window_seconds,
  daily_max_calls = EXCLUDED.daily_max_calls,
  updated_at = now();
