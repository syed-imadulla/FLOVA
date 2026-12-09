// =====================================================================
// Supabase Edge Function: understand-work
// Onboarding asks "What work do you do?" and accepts any answer. This reads the person's own words
// ("I put mehendi at weddings", "सिलाई का काम") and returns:
//   category      the nearest FLOVA work type (drives work-cost categories and tips)
//   label         a short name for the work, in the person's language
//   cost_examples two typical daily work costs, in the person's language (for the next question)
// AI only suggests: the app shows the result and the person can change it. Nothing is stored here.
// =====================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { cleanResult, modelOptions, pickModels } from "./workResult.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const LANG_NAMES: Record<string, string> = { en: "English", hi: "Hindi", kn: "Kannada", ta: "Tamil", te: "Telugu" };
const MAX_TEXT = 300;
let modelCache: { at: number; ids: string[] } | null = null;

async function listModels(key: string): Promise<string[]> {
  if (modelCache && Date.now() - modelCache.at < 10 * 60_000) return modelCache.ids;
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(3_000),
    });
    if (!res.ok) return [];
    const body = await res.json();
    const ids: string[] = (body?.data ?? []).filter((m: { active?: boolean }) => m?.active !== false).map((m: { id: string }) => m.id);
    modelCache = { at: Date.now(), ids };
    return ids;
  } catch {
    return [];
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function prompt(language: string): string {
  const lang = LANG_NAMES[language] ?? "English";
  return `You help FLOVA, a money app for Indian workers with irregular income, understand what work a person does.
The person answered "What work do you do?" in their own words (any language, maybe Hinglish or with speech-to-text mistakes).
Return JSON only: {"category": string, "label": string, "cost_examples": string}

category — the closest one of:
- delivery: food/grocery/parcel delivery, courier (Swiggy, Zomato, Zepto, Amazon)
- driver: auto, cab, taxi, truck, bike taxi, tempo, school van
- service: skilled work at homes or shops: tailor, plumber, electrician, mechanic, carpenter, painter, beautician, mehendi artist, barber, cook, maid, cleaner, AC repair, photographer for events
- freelancer: online or knowledge work: tuition, design, coding, writing, video editing, content creator
- independent_business: runs own small business with stock or staff: workshop, tiffin service, catering, boutique
- small_vendor: sells goods: shop, kirana, street stall, cart, vegetables, fruit, flowers, tea stall, hawker
- daily_wage: construction, loading, helper, factory or site work paid by the day
- seasonal_worker: farming, agriculture, fishing, festival or harvest work
- other: anything else, or not clear

label — 1 to 4 words naming their work in ${lang}, as they would say it (e.g. "Mehendi artist", "सिलाई का काम"). Not a sentence.
cost_examples — two typical daily costs of doing THIS work, in ${lang}, joined by the word for "or" (e.g. "henna cones or travel"). Never money amounts.
If the answer is not about work at all, use category "other" and label "".`;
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

    const body = await req.json().catch(() => null);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const language = typeof body?.language === "string" && LANG_NAMES[body.language] ? body.language : "en";
    if (!text) return json({ error: "Text is required." }, 400);
    if (text.length > MAX_TEXT) return json({ error: `Keep it under ${MAX_TEXT} characters.` }, 413);

    const { data: rate, error: rateErr } = await supabase.rpc("check_and_consume_rate_limit", { p_function_name: "understand-work" });
    if (rateErr) return json({ error: "Rate limit check unavailable.", code: "RATE_LIMIT_UNAVAILABLE" }, 503);
    if (!rate || rate.allowed === false) return json({ error: "Too many tries. Try again later.", code: "RATE_LIMITED" }, 429);

    const key = Deno.env.get("GROQ_API_KEY");
    if (!key) return json({ error: "AI is not configured.", code: "AI_UNAVAILABLE" }, 503);

    const models = pickModels(await listModels(key), Deno.env.get("GROQ_CHAT_MODEL"));
    for (const model of models) {
      try {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: prompt(language) },
              { role: "user", content: `Their answer: "${text.replace(/"/g, "'")}"` },
            ],
            response_format: { type: "json_object" },
            temperature: 0.1,
            ...modelOptions(model),
          }),
          signal: AbortSignal.timeout(6_000),
        });
        if (!res.ok) continue;
        const out = await res.json();
        const content = out?.choices?.[0]?.message?.content;
        if (typeof content !== "string") continue;
        return json(cleanResult(JSON.parse(content)));
      } catch {
        // try the next model
      }
    }
    return json({ error: "Could not understand right now.", code: "AI_UNAVAILABLE" }, 502);
  } catch (err) {
    console.error("[understand-work]", err instanceof Error ? err.message : err);
    return json({ error: "Something went wrong." }, 500);
  }
});
