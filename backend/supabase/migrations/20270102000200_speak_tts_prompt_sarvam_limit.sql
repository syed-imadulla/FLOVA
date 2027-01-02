-- =====================================================================
-- Migration: 20270102000200_speak_tts_prompt_sarvam_limit.sql
-- Rate-limit bucket for FLOVA's questions that carry an amount
-- ("₹50 किस चीज़ पर खर्च किया?"), now spoken by Sarvam instead of Bhashini.
--
-- These questions cannot be saved and reused, and they are the lines people
-- hear most, so Bhashini made the voice feel slow and flat. Answers keep their
-- own 'speak-tts' budget. Past this cap the question uses Bhashini again.
-- =====================================================================

INSERT INTO public.edge_function_rate_limit_configs (
  function_name,
  short_window_seconds,
  short_max_calls,
  daily_window_seconds,
  daily_max_calls
)
VALUES
  ('speak-tts-prompt', 600, 40, 86400, 200)
ON CONFLICT (function_name) DO UPDATE
SET
  short_window_seconds = EXCLUDED.short_window_seconds,
  short_max_calls = EXCLUDED.short_max_calls,
  daily_window_seconds = EXCLUDED.daily_window_seconds,
  daily_max_calls = EXCLUDED.daily_max_calls,
  updated_at = now();
