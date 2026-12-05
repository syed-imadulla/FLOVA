-- =====================================================================
-- Migration: 20261203000100_ask_flova_rate_limit.sql
-- Gives the ask-flova Edge Function its own rate-limit bucket.
--
-- ask-flova answers money questions from facts the phone already
-- calculated (one short LLM call, no audio). It previously shared the
-- process-voice bucket (10 per 10 minutes, 50 per day), which a normal
-- conversation used up quickly. process-voice and extract-receipt
-- limits are unchanged.
-- =====================================================================

INSERT INTO public.edge_function_rate_limit_configs (
  function_name,
  short_window_seconds,
  short_max_calls,
  daily_window_seconds,
  daily_max_calls
)
VALUES
  ('ask-flova', 600, 30, 86400, 200)
ON CONFLICT (function_name) DO UPDATE
SET
  short_window_seconds = EXCLUDED.short_window_seconds,
  short_max_calls = EXCLUDED.short_max_calls,
  daily_window_seconds = EXCLUDED.daily_window_seconds,
  daily_max_calls = EXCLUDED.daily_max_calls,
  updated_at = now();
