// =====================================================================
// Supabase Edge Function: speak-tts
// Server-side voice: Sarvam Bulbul first, Bhashini as the backup. Keys live only in Supabase secrets.
// Never persists raw text or generated audio.
// =====================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import {
  allowedModel,
  bhashiniAudio,
  bhashiniTtsBody,
  isLastingSarvamFailure,
  resolveTtsRoute,
  SARVAM_TTS_ROUTES,
  voiceGender,
} from "./ttsConfig.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_TTS_CHARS = 1000;
const BHASHINI_COMPUTE_URL = "https://dhruva-api.bhashini.gov.in/services/inference/pipeline";
// The app waits 15 s in all; leave room for the backup voice and the trip back.
const SARVAM_TIMEOUT_MS = 6000;
const ATTEMPT_TIMEOUT_MS = 8000;
// After Sarvam says "no credit" or "bad key", skip it for a while: each reply goes straight to Bhashini.
const SARVAM_PAUSE_MS = 10 * 60_000;
let sarvamOffUntil = 0;
const TOTAL_BUDGET_MS = 12000;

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

    // Each person gets a bounded number of spoken replies, so one account cannot use up FLOVA's quota. When the limit is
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

    const route = resolveTtsRoute(language);
    if (!route.supported) {
      return new Response(JSON.stringify({ error: route.error, code: "UNSUPPORTED_LANGUAGE" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const askedModel = allowedModel(body?.model);
    const deadline = Date.now() + TOTAL_BUDGET_MS;

    // 1. Sarvam Bulbul: the most natural voice, when the account has credit.
    const sarvamKey = Deno.env.get("SARVAM_API_KEY");
    const sarvamRoute = SARVAM_TTS_ROUTES[route.languageKey];
    let sarvamNote = "";
    if (sarvamKey && sarvamRoute && !askedModel && Date.now() >= sarvamOffUntil) {
      try {
        const res = await fetch("https://api.sarvam.ai/text-to-speech", {
          method: "POST",
          headers: { "api-subscription-key": sarvamKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            inputs: [text],
            target_language_code: sarvamRoute.targetLanguageCode,
            model: sarvamRoute.model,
            speaker: sarvamRoute.speaker,
          }),
          signal: AbortSignal.timeout(SARVAM_TIMEOUT_MS),
        });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          const audioBase64 = Array.isArray(data?.audios) ? data.audios[0] : null;
          if (typeof audioBase64 === "string" && audioBase64) {
            return new Response(
              JSON.stringify({ audioBase64, mimeType: "audio/wav", provider: "sarvam_bulbul", model: sarvamRoute.model }),
              { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
          sarvamNote = "Sarvam returned no audio.";
        } else {
          await res.body?.cancel();
          if (isLastingSarvamFailure(res.status)) sarvamOffUntil = Date.now() + SARVAM_PAUSE_MS;
          sarvamNote = `Sarvam ${res.status}.`;
        }
      } catch {
        sarvamNote = "Sarvam timed out.";
      }
    }

    // 2. Bhashini: the backup voice.
    const inferenceKey = Deno.env.get("BHASHINI_INFERENCE_KEY");
    if (!inferenceKey) {
      return new Response(JSON.stringify({ error: sarvamNote || "Voice provider not configured.", retryable: false }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // A request may name one listed Bhashini model and a voice (used to compare voices); else the language's route.
    const gender = voiceGender(typeof body?.gender === "string" ? body.gender : Deno.env.get("BHASHINI_TTS_GENDER"));

    // The voice trained for this language first; IIT Madras's voice if that one fails.
    let lastStatus = 0;
    let lastDetail = "";
    for (const serviceId of askedModel ? [askedModel] : [route.serviceId, route.fallbackServiceId]) {
      const left = deadline - Date.now();
      if (left < 1500) break;
      let res: Response;
      try {
        res = await fetch(BHASHINI_COMPUTE_URL, {
          method: "POST",
          headers: { Authorization: inferenceKey, "Content-Type": "application/json" },
          body: JSON.stringify(bhashiniTtsBody(text, route.sourceLanguage, serviceId, gender)),
          signal: AbortSignal.timeout(Math.min(ATTEMPT_TIMEOUT_MS, left)),
        });
      } catch {
        lastStatus = 504;
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        // A refused key will not start working on the next reply: tell the app to stop asking for a while.
        return new Response(JSON.stringify({ error: `Bhashini refused the key (${res.status}).`, retryable: false }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!res.ok) {
        lastStatus = res.status;
        lastDetail = (await res.text().catch(() => "")).slice(0, 160);
        continue;
      }
      const audioBase64 = bhashiniAudio(await res.json().catch(() => null));
      if (!audioBase64) {
        lastStatus = 502;
        continue;
      }
      return new Response(
        JSON.stringify({
          audioBase64,
          mimeType: "audio/wav",
          provider: "bhashini",
          service_id: serviceId,
          language: route.sourceLanguage,
          gender,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ error: `Bhashini TTS error (${lastStatus || "timeout"}).`, detail: [sarvamNote, lastDetail].filter(Boolean).join(" ") || undefined, retryable: true }),
      { status: lastStatus === 429 ? 429 : 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
    return new Response(
      JSON.stringify({ error: isTimeout ? "Voice timed out." : "Internal TTS error." }),
      { status: isTimeout ? 504 : 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
