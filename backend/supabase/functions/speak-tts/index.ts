// =====================================================================
// Supabase Edge Function: speak-tts (Phase 7D)
// Server-side Sarvam Bulbul TTS gateway. Zero API keys in frontend/APK.
// Never persists raw text or generated audio.
// =====================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { resolveSarvamTtsRoute } from "./ttsConfig.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_TTS_CHARS = 1000;
const SARVAM_TIMEOUT_MS = 8000;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed. Use POST." }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing Authorization header." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => null);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const language = typeof body?.language === "string" ? body.language : "en";

    if (!text) {
      return new Response(JSON.stringify({ error: "Text is required for TTS." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (text.length > MAX_TTS_CHARS) {
      return new Response(JSON.stringify({ error: `Text exceeds ${MAX_TTS_CHARS} characters.` }), {
        status: 413,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Sarvam is a paid API: each person gets a bounded number of spoken replies. When the limit is
    // reached the app speaks with the phone's own voice instead (services/tts.ts falls back).
    const { data: rate, error: rateErr } = await supabase.rpc("check_and_consume_rate_limit", { p_function_name: "speak-tts" });
    if (rateErr) {
      return new Response(JSON.stringify({ error: "Rate limit check unavailable.", code: "RATE_LIMIT_UNAVAILABLE" }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": "60" },
      });
    }
    if (!rate || rate.allowed === false) {
      return new Response(JSON.stringify({ error: "Too many spoken replies. Try again later.", code: "RATE_LIMITED" }), {
        status: 429,
        headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": String(Number(rate?.retry_after) || 60) },
      });
    }

    const route = resolveSarvamTtsRoute(language);
    if (!route.supported) {
      return new Response(JSON.stringify({ error: route.error, code: "UNSUPPORTED_LANGUAGE" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const sarvamKey = Deno.env.get("SARVAM_API_KEY");
    if (!sarvamKey) {
      return new Response(JSON.stringify({ error: "Sarvam TTS provider not configured." }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const res = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: {
        "api-subscription-key": sarvamKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        inputs: [text],
        target_language_code: route.targetLanguageCode,
        model: route.model,
        speaker: route.speaker,
      }),
      signal: AbortSignal.timeout(SARVAM_TIMEOUT_MS),
    });

    if (!res.ok) {
      return new Response(
        JSON.stringify({ error: `Sarvam TTS error (${res.status}).`, retryable: res.status === 429 || res.status >= 500 }),
        { status: res.status === 429 ? 429 : 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const data = await res.json();
    const audioBase64 = Array.isArray(data?.audios) ? data.audios[0] : null;
    if (!audioBase64 || typeof audioBase64 !== "string") {
      return new Response(JSON.stringify({ error: "Sarvam TTS returned empty audio." }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(
      JSON.stringify({
        audioBase64,
        mimeType: "audio/wav",
        provider: "sarvam_bulbul",
        model: route.model,
        target_language_code: route.targetLanguageCode,
        speaker: route.speaker,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
    return new Response(
      JSON.stringify({ error: isTimeout ? "Sarvam TTS timed out." : "Internal TTS error." }),
      { status: isTimeout ? 504 : 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
