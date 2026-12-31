-- =====================================================================
-- Migration: 20261231000300_speak_tts_cachefill_limit.sql
-- Rate-limit bucket for making new saved prompts with Sarvam.
--
-- Short prompts with no numbers are made once with Sarvam and saved for
-- everyone. Only a prompt nobody has heard yet calls Sarvam, so real use
-- stays far below this; the cap stops one account from sending endless
-- new lines to run up the Sarvam bill. Past it the prompt uses Bhashini.
-- =====================================================================

INSERT INTO public.edge_function_rate_limit_configs (
  function_name,
  short_window_seconds,
  short_max_calls,
  daily_window_seconds,
  daily_max_calls
)
VALUES
  ('speak-tts-cachefill', 600, 20, 86400, 80)
ON CONFLICT (function_name) DO UPDATE
SET
  short_window_seconds = EXCLUDED.short_window_seconds,
  short_max_calls = EXCLUDED.short_max_calls,
  daily_window_seconds = EXCLUDED.daily_window_seconds,
  daily_max_calls = EXCLUDED.daily_max_calls,
  updated_at = now();
