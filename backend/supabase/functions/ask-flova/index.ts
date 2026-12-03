// =====================================================================
// Supabase Edge Function: ask-flova (Phase A)
// Writes a short, plain answer to a money question from facts that the
// phone already calculated. Receives summaries only, never raw transactions.
// Read-only: never touches user data. Never logs the question or facts.
// Shares the "process-voice" rate-limit budget (same voice conversation).
// =====================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { buildSystemPrompt, buildUserPrompt, parseAskInput, parseModelReply } from "./prompt.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODELS = ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"];
const MODEL_TIMEOUT_MS = 6000;
const RATE_LIMIT_BUCKET = "process-voice";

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

    for (const model of MODELS) {
      let res: Response;
      try {
        res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages,
            temperature: 0.2,
            max_tokens: 350,
            response_format: { type: "json_object" },
          }),
          signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
        });
      } catch {
        continue; // timeout or network: try the next model
      }
      if (res.status === 429 || res.status >= 500) continue;
      if (!res.ok) return json({ error: `AI provider error (${res.status}).` }, 502);

      const data = await res.json().catch(() => null);
      const content = data?.choices?.[0]?.message?.content;
      const reply = typeof content === "string" ? parseModelReply(content, knownIds) : null;
      if (!reply) continue;
      return json({ answer: reply.answer, used_fact_ids: reply.usedFactIds, model });
    }
    return json({ error: "AI answer unavailable right now.", retryable: true }, 503);
  } catch {
    return json({ error: "Unexpected error." }, 500);
  }
});
