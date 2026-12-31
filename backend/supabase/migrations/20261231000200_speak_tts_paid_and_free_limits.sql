-- =====================================================================
-- Migration: 20261231000200_speak_tts_paid_and_free_limits.sql
-- Splits speak-tts into two rate-limit buckets.
--
-- 'speak-tts'       Sarvam, the paid voice: only answers to questions.
--                   Lowered to 15 per 10 min and 40 a day. Past it the
--                   reply uses Bhashini instead, so nobody loses a voice.
-- 'speak-tts-free'  Bhashini (free, government): FLOVA's own questions and
--                   prompts, and answers past the paid limit. Generous, but
--                   bounded so one account cannot exhaust FLOVA's key.
-- =====================================================================

INSERT INTO public.edge_function_rate_limit_configs (
  function_name,
  short_window_seconds,
  short_max_calls,
  daily_window_seconds,
  daily_max_calls
)
VALUES
  ('speak-tts', 600, 15, 86400, 40),
  ('speak-tts-free', 600, 60, 86400, 600)
ON CONFLICT (function_name) DO UPDATE
SET
  short_window_seconds = EXCLUDED.short_window_seconds,
  short_max_calls = EXCLUDED.short_max_calls,
  daily_window_seconds = EXCLUDED.daily_window_seconds,
  daily_max_calls = EXCLUDED.daily_max_calls,
  updated_at = now();
