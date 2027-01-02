// =====================================================================
// Supabase Edge Function: speak-tts
// Server-side voice. Answers to questions: Sarvam Bulbul (paid) first, Bhashini as the backup.
// FLOVA's short prompts with no numbers: Sarvam once, then saved for everyone. Prompts with amounts and answers: Sarvam, within limits; Bhashini (free) as backup. Keys live only in Supabase secrets.
// Never stores text. Saves audio only for short prompts with no numbers, under a hash of the text,
// in the private "tts-cache" bucket, so the same prompt is not made twice.
// =====================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import {
  allowedModel,
  bhashiniAudio,
  bhashiniTtsBody,
  isLastingSarvamFailure,
  isCacheablePrompt,
  promptCachePath,
  resolveTtsRoute,
  SARVAM_TTS_ROUTES,
  speakableBrand,
  speakableTerms,
  spokenLanguage,
  ttsTier,
  voiceGender,
} from "./ttsConfig.ts";

const CACHE_BUCKET = "tts-cache";

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", ...extra } });
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** One Sarvam call: the audio, or why there is none. */
async function sarvamSpeak(key: string, text: string, route: { targetLanguageCode: string; model: string; speaker: string }): Promise<{ audio?: string; note: string; lasting?: boolean }> {
  try {
    const res = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: { "api-subscription-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ inputs: [text], target_language_code: route.targetLanguageCode, model: route.model, speaker: route.speaker }),
      signal: AbortSignal.timeout(SARVAM_TIMEOUT_MS),
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      const audio = Array.isArray(data?.audios) ? data.audios[0] : null;
      return typeof audio === "string" && audio ? { audio, note: "" } : { note: "Sarvam returned no audio." };
    }
    return { note: `Sarvam ${res.status}: ${(await res.text().catch(() => "")).slice(0, 120)}`, lasting: isLastingSarvamFailure(res.status) };
  } catch {
    return { note: "Sarvam timed out." };
  }
}

// deno-lint-ignore no-explicit-any
function cacheClient(): any | null {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}

// deno-lint-ignore no-explicit-any
async function readCached(admin: any, path: string): Promise<string | null> {
  try {
    const { data, error } = await admin.storage.from(CACHE_BUCKET).download(path);
    if (error || !data) return null;
    return toBase64(new Uint8Array(await data.arrayBuffer()));
  } catch {
    return null;
  }
}

// deno-lint-ignore no-explicit-any
async function saveCached(admin: any, path: string, audioBase64: string): Promise<void> {
  const put = () => admin.storage.from(CACHE_BUCKET).upload(path, fromBase64(audioBase64), { contentType: "audio/wav", upsert: true });
  try {
    let { error } = await put();
    if (error && /bucket/i.test(String(error.message ?? ""))) {
      await admin.storage.createBucket(CACHE_BUCKET, { public: false });
      ({ error } = await put());
    }
  } catch {
    // Saving is only a saving: the reply already went out.
  }
}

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
    const rawText = typeof body?.text === "string" ? body.text.trim() : "";
    const language = typeof body?.language === "string" ? body.language : "en";

    if (!rawText) {
      return new Response(JSON.stringify({ error: "Text is required for TTS." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (rawText.length > MAX_TTS_CHARS) {
      return new Response(JSON.stringify({ error: `Text exceeds ${MAX_TTS_CHARS} characters.` }), {
        status: 413,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const spokenLang = spokenLanguage(rawText, language);
    // Apps before 2.11.3 send "FLOVA" in capitals: say it as one word.
    const text = speakableTerms(speakableBrand(rawText, spokenLang), spokenLang);
    const route = resolveTtsRoute(spokenLang);
    if (!route.supported) {
      return json({ error: route.error, code: "UNSUPPORTED_LANGUAGE" }, 400);
    }

    const askedModel = allowedModel(body?.model);
    const tier = ttsTier(body?.tier);
    const deadline = Date.now() + TOTAL_BUDGET_MS;
    // A request may name one listed Bhashini model and a voice (used to compare voices); else the language's route.
    const gender = voiceGender(typeof body?.gender === "string" ? body.gender : Deno.env.get("BHASHINI_TTS_GENDER"));

    const sarvamKey = Deno.env.get("SARVAM_API_KEY");
    const sarvamRoute = SARVAM_TTS_ROUTES[route.languageKey];
    const sarvamUsable = Boolean(sarvamKey && sarvamRoute && !askedModel && Date.now() >= sarvamOffUntil);
    let sarvamNote = "";

    // Each person gets a bounded number of calls per bucket (see the speak-tts limits migrations).
    const limit = async (bucket: string) => {
      const { data, error } = await supabase.rpc("check_and_consume_rate_limit", { p_function_name: bucket });
      if (error) return { ok: false, unavailable: true, retryAfter: 60 };
      return { ok: Boolean(data && data.allowed !== false), unavailable: false, retryAfter: Number(data?.retry_after) || 60 };
    };

    // 0. A short prompt with no numbers: Sarvam makes it once and it is saved for everyone, so each line is
    //    paid for once ever. Saved audio costs nothing and counts against no limit.
    const admin = !askedModel && isCacheablePrompt(tier, text) ? cacheClient() : null;
    const cachePath = admin ? await promptCachePath(route.sourceLanguage, route.serviceId, gender, text) : null;
    if (admin && sarvamRoute) {
      const sarvamPath = await promptCachePath(route.sourceLanguage, `sarvam:${sarvamRoute.speaker}`, "-", text);
      const saved = await readCached(admin, sarvamPath);
      if (saved) return json({ audioBase64: saved, mimeType: "audio/wav", provider: "sarvam_bulbul", speaker: sarvamRoute.speaker, cached: true });
      if (sarvamUsable && (await limit("speak-tts-cachefill")).ok) {
        const made = await sarvamSpeak(sarvamKey!, text, sarvamRoute);
        if (made.audio) {
          await saveCached(admin, sarvamPath, made.audio);
          return json({ audioBase64: made.audio, mimeType: "audio/wav", provider: "sarvam_bulbul", speaker: sarvamRoute.speaker });
        }
        if (made.lasting) sarvamOffUntil = Date.now() + SARVAM_PAUSE_MS;
        sarvamNote = made.note;
      }
    }
    if (admin && cachePath) {
      const saved = await readCached(admin, cachePath);
      if (saved) {
        return json({ audioBase64: saved, mimeType: "audio/wav", provider: "bhashini", service_id: route.serviceId, cached: true });
      }
    }

    // 1. Sarvam Bulbul for answers, and for FLOVA's questions that carry an amount (they cannot be saved),
    //    each within its own per-person limit.
    const paidBucket = tier === "answer" ? "speak-tts" : admin ? null : "speak-tts-prompt";
    const paidOk = Boolean(paidBucket) && sarvamUsable && (await limit(paidBucket!)).ok;
    if (paidBucket && !paidOk) sarvamNote = !sarvamKey ? "Sarvam not configured." : Date.now() < sarvamOffUntil ? "Sarvam paused." : "Paid voice limit reached.";
    if (paidOk && sarvamRoute) {
      const made = await sarvamSpeak(sarvamKey!, text, sarvamRoute);
      if (made.audio) return json({ audioBase64: made.audio, mimeType: "audio/wav", provider: "sarvam_bulbul", model: sarvamRoute.model, speaker: sarvamRoute.speaker });
      if (made.lasting) sarvamOffUntil = Date.now() + SARVAM_PAUSE_MS;
      sarvamNote = made.note;
    }

    // 2. Bhashini: the backup when Sarvam fails or a limit is reached. Free, but bounded per person.
    const free = await limit("speak-tts-free");
    if (free.unavailable) {
      return json({ error: "Rate limit check unavailable.", code: "RATE_LIMIT_UNAVAILABLE" }, 503, { "Retry-After": "60" });
    }
    if (!free.ok) {
      return json({ error: "Too many spoken replies. Try again later.", code: "RATE_LIMITED" }, 429, { "Retry-After": String(free.retryAfter) });
    }
    const inferenceKey = Deno.env.get("BHASHINI_INFERENCE_KEY");
    if (!inferenceKey) {
      return json({ error: sarvamNote || "Voice provider not configured.", retryable: false }, 503);
    }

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
      if (admin && cachePath && serviceId === route.serviceId) await saveCached(admin, cachePath, audioBase64);
      return new Response(
        JSON.stringify({
          audioBase64,
          mimeType: "audio/wav",
          provider: "bhashini",
          service_id: serviceId,
          note: sarvamNote || undefined,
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
