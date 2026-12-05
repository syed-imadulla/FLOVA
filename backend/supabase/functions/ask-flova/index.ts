// =====================================================================
// Supabase Edge Function: ask-flova (Phase A)
// Writes a short, plain answer to a money question from facts that the
// phone already calculated. Receives summaries only, never raw transactions.
// Read-only: never touches user data. Never logs the question or facts.
// Has its own rate-limit bucket (30 per 10 minutes, 200 per day; migration 20261203000100).
// =====================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { answerInLanguage, buildSystemPrompt, buildUserPrompt, parseAskInput, parseModelReply } from "./prompt.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Groq retires models and limits each one separately, so pick from what the key can use
// (same approach as process-voice). Optional secret GROQ_ASK_MODEL pins a model.
const MODEL_PREFS = [
  "openai/gpt-oss-120b",
  "moonshotai/kimi-k2-instruct",
  "meta-llama/llama-4-maverick-17b-128e-instruct",
  "openai/gpt-oss-20b",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
];
const TOTAL_BUDGET_MS = 7000; // the phone gives up after 8 s
const MAX_MODEL_TRIES = 3;
let modelCache: { at: number; ids: string[] } | null = null;

async function listModels(apiKey: string): Promise<string[]> {
  if (modelCache && Date.now() - modelCache.at < 10 * 60_000) return modelCache.ids;
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return [];
    const body = await res.json();
    const ids: string[] = (body?.data ?? [])
      .filter((m: { active?: boolean }) => m?.active !== false)
      .map((m: { id: string }) => m.id);
    modelCache = { at: Date.now(), ids };
    return ids;
  } catch {
    return [];
  }
}

async function modelCandidates(apiKey: string): Promise<string[]> {
  const pinned = Deno.env.get("GROQ_ASK_MODEL");
  const listed = await listModels(apiKey);
  const extra = listed.filter((id) => !/whisper|tts|guard|playai|orpheus|distil|compound|allam/i.test(id));
  const ordered = listed.length > 0
    ? [...(pinned ? [pinned] : []), ...MODEL_PREFS.filter((p) => listed.includes(p)), ...extra]
    : [...(pinned ? [pinned] : []), ...MODEL_PREFS];
  return [...new Set(ordered)];
}

function modelUnavailable(status: number, text: string): boolean {
  return status === 404 || status === 403 || status === 429 ||
    (status === 400 && /model_not_found|decommission|does not exist|not supported|not have access|model_permission/i.test(text));
}
const RATE_LIMIT_BUCKET = "ask-flova";

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", ...extra } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed. Use POST." }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Missing Authorization header." }, 401);

    const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) return json({ error: "Unauthorized." }, 401);

    const input = parseAskInput(await req.json().catch(() => null));
    if (typeof input === "string") return json({ error: input }, 400);

    const { data: rate, error: rateErr } = await supabase.rpc("check_and_consume_rate_limit", {
      p_function_name: RATE_LIMIT_BUCKET,
    });
    if (rateErr) return json({ error: "Rate limit check unavailable.", code: "RATE_LIMIT_UNAVAILABLE" }, 503, { "Retry-After": "60" });
    if (!rate || rate.allowed === false) {
      const retry = String(Number(rate?.retry_after) || 60);
      return json({ error: "Too many requests. Please wait a little.", code: "RATE_LIMITED" }, 429, { "Retry-After": retry });
    }

    const apiKey = Deno.env.get("GROQ_API_KEY");
    if (!apiKey) return json({ error: "AI provider not configured.", code: "NOT_CONFIGURED" }, 503);

    const knownIds = new Set(input.facts.map((f) => f.id));
    const messages = [
      { role: "system", content: buildSystemPrompt(input.language) },
      { role: "user", content: buildUserPrompt(input) },
    ];

    const started = Date.now();
    let wrongLanguage: { answer: string; usedFactIds: string[]; model: string } | null = null;
    const models = (await modelCandidates(apiKey)).slice(0, MAX_MODEL_TRIES);
    for (const model of models) {
      const remaining = TOTAL_BUDGET_MS - (Date.now() - started);
      if (remaining < 800) break;
      const isReasoning = /gpt-oss/i.test(model);
      let res: Response;
      try {
        res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages,
            temperature: 0.2,
            max_tokens: isReasoning ? 800 : 350,
            response_format: { type: "json_object" },
            ...(isReasoning ? { reasoning_effort: "low" } : {}),
          }),
          signal: AbortSignal.timeout(remaining),
        });
      } catch {
        continue; // timeout or network: try the next model
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        if (res.status >= 500 || modelUnavailable(res.status, errText)) continue;
        return json({ error: `AI provider error (${res.status}).` }, 502);
      }

      const data = await res.json().catch(() => null);
      const content = data?.choices?.[0]?.message?.content;
      const reply = typeof content === "string" ? parseModelReply(content, knownIds) : null;
      if (!reply) continue;
      if (!answerInLanguage(reply.answer, input.language)) {
        // The model ignored the language rule: try the next one, keep this as a last resort.
        wrongLanguage ??= { ...reply, model };
        continue;
      }
      return json({ answer: reply.answer, used_fact_ids: reply.usedFactIds, model });
    }
    if (wrongLanguage) {
      return json({ answer: wrongLanguage.answer, used_fact_ids: wrongLanguage.usedFactIds, model: wrongLanguage.model, language_mismatch: true });
    }
    return json({ error: "AI answer unavailable right now.", retryable: true }, 503);
  } catch {
    return json({ error: "Unexpected error." }, 500);
  }
});
