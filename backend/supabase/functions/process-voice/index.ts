// =====================================================================
// Supabase Edge Function: process-voice (Owner: M1)
// Secure, server-side voice transcription and financial intent extraction
// using Groq Whisper (whisper-large-v3-turbo) and Groq Llama 3.3 (llama-3.3-70b-versatile).
// Strictly read-only inference. Never mutates database tables.
// Zero Gemini or unapproved AI providers.
// =====================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import {
  readBoundedJsonBody,
  validateAudioPayload,
  MAX_TEXT_LENGTH,
  type ValidatedAudioResult,
} from "../_shared/payload-validator.ts";
import { sanitizeVoiceExtraction } from "./intentSchema.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Expose-Headers": "Retry-After",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface ProcessVoiceRequest {
  audioBase64?: string;
  mimeType?: string;
  text?: string;
  candidateId?: string;
  language?: string;
  conversationId?: string;
  pendingAction?: {
    candidateId?: string;
    type?: string;
    amount?: string;
    category?: string;
    expenseType?: string;
  };
}

// ---------- Groq model selection (self-healing) ----------
// Groq retires models and accounts can restrict which models a key may use. Instead of a
// hard-coded name, try candidates in order and move on when Groq says a model is missing,
// retired or not permitted. Optional secrets GROQ_CHAT_MODEL / GROQ_VISION_MODEL /
// GROQ_STT_MODEL pin a model explicitly.
const GROQ_PREFS: Record<"chat" | "vision" | "stt", string[]> = {
  chat: [
    "openai/gpt-oss-120b",
    "moonshotai/kimi-k2-instruct",
    "meta-llama/llama-4-maverick-17b-128e-instruct",
    "openai/gpt-oss-20b",
    "meta-llama/llama-4-scout-17b-16e-instruct",
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant",
  ],
  vision: [
    "meta-llama/llama-4-maverick-17b-128e-instruct",
    "meta-llama/llama-4-scout-17b-16e-instruct",
    "llama-3.2-90b-vision-preview",
    "llama-3.2-11b-vision-preview",
  ],
  stt: ["whisper-large-v3-turbo", "whisper-large-v3"],
};
const GROQ_PIN: Record<"chat" | "vision" | "stt", string> = { chat: "GROQ_CHAT_MODEL", vision: "GROQ_VISION_MODEL", stt: "GROQ_STT_MODEL" };
let groqModelCache: { at: number; ids: string[] } | null = null;

async function groqListModels(apiKey: string): Promise<string[]> {
  if (groqModelCache && Date.now() - groqModelCache.at < 10 * 60_000) return groqModelCache.ids;
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(3_000),
    });
    if (!res.ok) return [];
    const body = await res.json();
    const ids: string[] = (body?.data ?? []).filter((m: { active?: boolean }) => m?.active !== false).map((m: { id: string }) => m.id);
    groqModelCache = { at: Date.now(), ids };
    return ids;
  } catch {
    return [];
  }
}

async function groqCandidates(apiKey: string, kind: "chat" | "vision" | "stt"): Promise<string[]> {
  const pinned = Deno.env.get(GROQ_PIN[kind]);
  const listed = await groqListModels(apiKey);
  const prefs = GROQ_PREFS[kind];
  const extra = listed.filter((id) =>
    kind === "stt" ? /whisper/i.test(id) : kind === "vision" ? /llama-4|vision/i.test(id) : !/whisper|tts|guard|playai|orpheus|distil|compound|allam/i.test(id)
  );
  const ordered = [
    ...(pinned ? [pinned] : []),
    ...prefs.filter((p) => listed.includes(p)),
    ...extra,
    ...prefs.filter((p) => !listed.includes(p)),
  ];
  return [...new Set(ordered)];
}

function groqModelUnavailable(status: number, text: string): boolean {
  // 429: this model's rate limit is used up; Groq limits each model separately, so try the next one.
  return status === 404 || status === 403 || status === 429 || (status === 400 && /model_not_found|decommission|does not exist|not supported|not have access|model_permission/i.test(text));
}

/** Today's date in India (IST, UTC+05:30) in YYYY-MM-DD format. */
function todayIndiaISO(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Today's date in India, so relative words ("today", "yesterday", "Friday") resolve to real dates. */
function todayContext(): string {
  const now = new Date();
  const iso = todayIndiaISO();
  const weekday = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "long" }).format(now);
  return `Today's date in India is ${iso} (${weekday}). Resolve relative dates such as "today", "yesterday", "tomorrow" or a weekday name to YYYY-MM-DD using this date (a weekday name for an expected payout means the next such day; for a past transaction it means the most recent one). If no date is mentioned, leave the date null.`;
}

/** POST to Groq, trying each candidate model until one is available. Returns the last response. */
async function groqWithModelFallback(
  apiKey: string,
  kind: "chat" | "vision" | "stt",
  send: (model: string) => Promise<Response>
): Promise<{ res: Response; model: string }> {
  const candidates = await groqCandidates(apiKey, kind);
  let last: { res: Response; model: string } | null = null;
  for (const model of candidates) {
    const res = await send(model);
    if (res.ok) return { res, model };
    const text = await res.clone().text();
    last = { res: new Response(text, { status: res.status }), model };
    if (!groqModelUnavailable(res.status, text)) return last;
  }
  return last ?? { res: new Response(JSON.stringify({ error: "No Groq model available" }), { status: 503 }), model: "none" };
}

Deno.serve(async (req: Request) => {
  // 1. CORS Preflight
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
    // 2. Authentication check: Validate user JWT (Strictly fail-closed)
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing Authorization header." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return new Response(JSON.stringify({ error: "Missing bearer token in Authorization header." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

    if (!supabaseUrl || !supabaseAnonKey) {
      return new Response(
        JSON.stringify({ error: "Server configuration error: SUPABASE_URL or SUPABASE_ANON_KEY is not configured." }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 2. Authentication check: Validate user JWT explicitly via incoming bearer token
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: { user }, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized. Invalid or expired user token." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 3. Bounded stream reading & safe JSON parsing (SEC-04: Enforce max 10MB HTTP body before full parse)
    const bodyResult = await readBoundedJsonBody<ProcessVoiceRequest>(req);
    if (!bodyResult.ok || !bodyResult.data) {
      return new Response(
        JSON.stringify({ error: bodyResult.error || "Invalid request body." }),
        {
          status: bodyResult.status || 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }
    const body = bodyResult.data;

    const hasAudio = typeof body.audioBase64 === "string" && body.audioBase64.trim().length > 0;
    const hasText = typeof body.text === "string" && body.text.trim().length > 0;

    if (!hasAudio && !hasText) {
      return new Response(
        JSON.stringify({ error: "Provide either an audioBase64 string or transcript text." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let validatedAudio: ValidatedAudioResult | null = null;
    if (hasAudio) {
      validatedAudio = validateAudioPayload(body.audioBase64!, body.mimeType);
      if (!validatedAudio.ok || !validatedAudio.bytes) {
        return new Response(
          JSON.stringify({ error: validatedAudio.error || "Invalid audio payload." }),
          {
            status: validatedAudio.status || 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }
    }

    if (hasText && body.text!.length > MAX_TEXT_LENGTH) {
      return new Response(
        JSON.stringify({ error: `Text length exceeds maximum allowed limit of ${MAX_TEXT_LENGTH} characters.` }),
        { status: 413, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 4. Server-side atomic rate limiting (SEC-03: executed ONLY after payload is validated)
    const { data: rateLimitResult, error: rateLimitError } = await supabase.rpc(
      "check_and_consume_rate_limit",
      { p_function_name: "process-voice" }
    );

    if (rateLimitError) {
      console.error("[Rate Limit Error] Failed to evaluate rate limit:", rateLimitError.message);
      return new Response(
        JSON.stringify({
          error: "Security verification failed. Rate limit verification unavailable.",
          code: "RATE_LIMIT_UNAVAILABLE",
        }),
        {
          status: 503,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
            "Retry-After": "60",
          },
        }
      );
    }

    if (!rateLimitResult || rateLimitResult.allowed === false) {
      const retryAfter = Number(rateLimitResult?.retry_after) || 60;
      const isDaily = rateLimitResult?.reason === "daily_window_exceeded";
      return new Response(
        JSON.stringify({
          error: isDaily
            ? "Daily AI voice processing quota exceeded. Please try again tomorrow."
            : "Rate limit exceeded. Too many voice processing requests. Please wait before trying again.",
          code: "RATE_LIMIT_EXCEEDED",
          retryAfter,
          reason: rateLimitResult?.reason || "rate_limited",
        }),
        {
          status: 429,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
            "Retry-After": String(retryAfter),
          },
        }
      );
    }

    // 5. API Key check
    const groqApiKey = Deno.env.get("GROQ_API_KEY");
    if (!groqApiKey) {
      return new Response(
        JSON.stringify({ error: "GROQ_API_KEY is not configured in Edge Function secrets." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let transcript = "";
    let sttProvider: "indicconformer" | "whisper" | "manual_text" = hasText ? "manual_text" : "whisper";

    // 5. Audio Transcription: AI4Bharat IndicConformer (PRIMARY) with Groq Whisper (SECONDARY FALLBACK)
    if (hasAudio && validatedAudio && validatedAudio.bytes) {
      const bytes = validatedAudio.bytes;
      const mime = validatedAudio.canonicalMime || "audio/webm";
      const extension = validatedAudio.extension || "webm";
      const rawBase64 = validatedAudio.rawBase64 || body.audioBase64!;

      // 5A. PRIMARY: AI4Bharat IndicConformer STT Service
      const indicUrl = Deno.env.get("INDICCONFORMER_URL");
      const indicKey = Deno.env.get("INDICCONFORMER_KEY") ?? "";
      let indicSucceeded = false;

      // Use IndicConformer only when both the URL and its key are configured; otherwise Groq Whisper.
      if (indicUrl && indicKey) {
        try {
          const cleanIndicUrl = indicUrl.replace(/\/+$/, "");
          const transcribeUrl = cleanIndicUrl.endsWith("/transcribe")
            ? cleanIndicUrl
            : `${cleanIndicUrl}/transcribe`;

          const abortController = new AbortController();
          const timer = setTimeout(() => abortController.abort(), 7000); // 7s timeout

          const indicRes = await fetch(transcribeUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-FLOVA-STT-KEY": indicKey,
            },
            body: JSON.stringify({
              audioBase64: rawBase64,
              mimeType: mime,
              language: body.language || "kn",
            }),
            signal: abortController.signal,
          });
          clearTimeout(timer);

          if (indicRes.ok) {
            const indicData = await indicRes.json();
            const candText = (indicData.transcript || "").trim();
            if (candText.length > 0) {
              transcript = candText;
              sttProvider = "indicconformer";
              indicSucceeded = true;
            }
          } else {
            console.warn(`[STT] IndicConformer responded with status ${indicRes.status}. Falling back to Whisper.`);
          }
        } catch (e: any) {
          console.warn("[STT] IndicConformer unreachable or timed out. Falling back to Groq Whisper:", e.message || e);
        }
      }

      // 5B. SECONDARY FALLBACK: Groq Whisper
      if (!indicSucceeded) {
        const audioBlob = new Blob([bytes as any], { type: mime });
        const formData = new FormData();
        formData.append("file", audioBlob, `recording.${extension}`);
        formData.append("response_format", "json");
        if (body.language && body.language !== "auto") {
          formData.append("language", body.language.toLowerCase());
        }

        const { res: whisperRes } = await groqWithModelFallback(groqApiKey, "stt", (sttModelId) => {
          formData.set("model", sttModelId);
          return fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
            method: "POST",
            headers: { "Authorization": `Bearer ${groqApiKey}` },
            body: formData,
            // A 90 s note transcribes in a few seconds; a stuck call must not hold the person.
            signal: AbortSignal.timeout(25_000),
          });
        });

        if (!whisperRes.ok) {
          const errText = await whisperRes.text();
          console.error(`[STT Provider Error] Groq Whisper failed (${whisperRes.status}):`, errText);
          return new Response(
            JSON.stringify({ error: `Groq Whisper transcription failed (${whisperRes.status}). Please try speaking again.` }),
            { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const whisperData = await whisperRes.json();
        transcript = (whisperData.text || "").trim();
        sttProvider = "whisper";
        if (!transcript) {
          return new Response(
            JSON.stringify({ error: "No audible speech was recognized in the audio recording." }),
            { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }
    } else {
      transcript = body.text!.trim();
      sttProvider = "manual_text";
    }

    // 6. Financial Intent Extraction via Groq Llama 3.3
    const systemPrompt = `You are the specialized AI Financial Intent Extraction Engine for FLOVA, a personal finance assistant for Indian gig and delivery workers.
Your task is to analyze the user's spoken utterance (which may be in English, Hindi, Kannada, Tamil, Telugu, Malayalam, Marathi, Bengali, Gujarati, Urdu, or code-switched mixes such as Hinglish/Kanglish/Tanglish) and return a strictly structured JSON object matching the canonical FinancialExtractionDTO.

Follow these strict rules:
1. Intent Classification:
   - "transaction": The worker mentions spending or earning money (e.g., "Spent 120 rupees on petrol", "Earned 650 tip", "आज पेट्रोल पर 300 रुपये खर्च किए", "ಇವತ್ತು ಪೆಟ್ರೋಲ್ಗೆ 300 ರೂಪಾಯಿ ಖರ್ಚು ಮಾಡಿದೆ", "آج پیٹرول پر 300 روپے خرچ کیے", "ఈరోజు పెట్రోల్ కోసం 300 రూపాయలు ఖర్చు చేశాను", "चाय और समोसे पर 40 रुपये खर्च किए").
   - "expected_payout": The worker mentions a future platform payout or client payment that has NOT yet been received into their bank (e.g., "Swiggy payout 1800 on Wednesday", "Expecting 2400 from Zomato", "स्विग्गी से सोमवार को 1800 आएंगे", "ಸ್ವಿಗ್ಗಿಯಿಂದ ಸೋಮವಾರ 1800 ಬರುತ್ತೆ", "سوئگی سے پیر کو 1800 ملیں گے", "సోమవారం స్విగ్గీ నుండి 1800 వస్తుంది"). NEVER convert expected payouts into transactions or ordinary income.
   - "balance_checkin": The worker states their current cash-in-hand or bank balance (e.g., "I have 500 in cash and 2500 in bank", "मेरे पास नकद 500 और बैंक में 2000 हैं", "ನನ್ನ ಹತ್ತಿರ 500 ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್ ನಲ್ಲಿ 2000 ಇದೆ", "میرے پاس نقد 500 اور بینک میں 2000 ہیں", "నా దగ్గర 500 నగదు మరియు బ్యాంకులో 2000 ఉంది").
   - "financial_query": The worker asks a question about their financial status, runway, balance, or ability to pay bills (e.g., "How much money do I have left?", "कितना पैसा बचा है?", "ಎಷ್ಟು ದುಡ್ಡು ಉಳಿದಿದೆ?", "کتنے پیسے بچے ہیں؟", "ఎంత డబ్బు మిగిలి ఉంది?", "Can I pay rent on Saturday?").
   - "unknown": Unrelated chatter, incomprehensible text, or non-financial statements.

2. Multilingual & Script Handling:
   - Accurately parse numbers and financial terms across English, Hindi/Marathi (Devanagari), Kannada (ಕನ್ನಡ), Tamil (தமிழ்), Telugu (తెలుగు), Malayalam (മലയാളം), Bengali (বাংলা), Gujarati (ગુજરાતી) and Urdu (اردو), including transliterated/code-switching (e.g., "300 roopayalu petrol ki", "oota 120 rupayi").
   - Amounts in Indic scripts/words (e.g., "३००", "300 रुपये", "300 ರೂಪಾಯಿ", "300 روپے", "300 రూపాయలు") MUST be extracted as standard decimal rupee strings (e.g. "300").
   - Work expenses: Petrol/diesel/fuel/cng, bike maintenance/repairs, phone recharge -> expense_type="work", category="fuel"|"maintenance"|"phone".
   - Living expenses: Food, tea, chai, snacks, breakfast, lunch, dinner, ration, groceries -> expense_type="living", category="food".
   - ALWAYS preserve the user's raw utterance in metadata.raw_utterance. Do NOT translate or discard the original script.

3. Anti-Hallucination & Truthful Uncertainty (CRITICAL):
   - NEVER INVENT OR GUESS NUMBERS, AMOUNTS, DATES, OR WORK CLASSIFICATIONS.
   - If amount is missing (e.g., "ಪೆಟ್ರೋಲ್ ಹಾಕಿಸಿದೆ" without specifying amount), set amount to null, set clarification_required to true, and add targeted question to clarification_questions.
   - For expenses (type="expense" and ownership="mine"), expense_type MUST be specified as "living" (food, tea, personal) or "work" (petrol, bike repair, phone recharge). If ambiguous, set expense_type to null and clarification_required to true.
   - For income, expense_type MUST be null (never living or work).
   - For Cash On Delivery (COD) collections or platform handovers, set ownership to "not_mine".
   - MULTIPLE TRANSACTIONS & ANTI-DUPLICATION (CRITICAL):
     If the user utterance describes multiple financial events (e.g. "I spent ₹250 on groceries and earned ₹800 from a freelance project"):
     - Extract EACH distinct transaction separately into the "transactions" array.
     - NEVER duplicate or copy an amount across transactions. In "I spent ₹250 on groceries and earned ₹800 from a freelance project", the expense has amount="250" (groceries, living) and the income has amount="800" (freelance).
     - NEVER reuse an amount from one clause for another unless explicitly stated by the user. If an event has no amount mentioned, set its amount to null and clarification_required to true.
     - Also set "transaction" to the first transaction object for backwards compatibility.
   - LOANS, REPAYMENTS & OWN-ACCOUNT TRANSFERS ARE NOT INCOME OR EXPENSES (CRITICAL):
     - Borrowing (e.g. "borrowed 2000 from my brother", "took a loan", "उधार लिया", "कर्ज लिया", "ಸಾಲ ತಗೊಂಡೆ", "అప్పు తీసుకున్నాను", "கடன் வாங்கினேன்", "കടം വാങ്ങി", "ادھار لیا"), lending (e.g. "lent 500 to Ravi", "उधार दिया", "ಸಾಲ ಕೊಟ್ಟೆ", "అప్పు ఇచ్చాను", "கடன் கொடுத்தேன்"), paying a person back, being paid back, and moving money between the user's own cash, bank or wallet (ATM withdrawal, cash deposit, "moved 500 from bank to cash") MUST NOT be returned as income or expense.
     - Leave these events out of "transactions". Keep any other real income or expense from the same utterance (e.g. in "Earned 900 and lent 300 to Ravi", return only the ₹900 income).
     - If nothing else remains, set entry_intent="unknown", transactions=[], transaction=null, clarification_required=true, and add the question "Is this a loan you took, a loan you gave, or money moved between your own accounts?".
     - EMI or instalment payments (e.g. "paid 2000 bike EMI") remain normal expenses.
   - PAYMENT METHOD AND SOURCE OF MONEY (NEVER GUESS):
     - "payment_method" is "cash", "upi" or "bank" ONLY when the user names it for that entry ("200 cash me diye", "paid by GPay", "PhonePe se", "300 UPI", "from my bank", "card se" = "bank"). Otherwise null. Do not infer it from the amount, the shop or the habit. In "spent 200 cash on food and 300 UPI on travel", the food entry is "cash" and the travel entry is "upi".
     - "inflow_category" is only for income: "earned" when the user says they earned or were paid for work (salary, payout, delivery, client, tips, sold), "family_support" when family gave it ("papa ne diye", "from my father", "ghar se"), "pocket_money" for pocket money, "gift" for a gift or shagun. Otherwise null. Borrowed money is never income (see above).
   - If intent is "financial_query", DO NOT attempt to answer or calculate balances in the LLM. Set entry_intent="financial_query", populate financial_query.query_type ("runway_check", "balance_check", "payout_check", "commitment_check", "safe_to_spend", "wish_status", "slow_week_status", "debt_overview", "what_if", or "general"), and leave transaction=null. Use "slow_week_status" for questions like "am I ready for a slow week", "how is my buffer", "slow week money", or "agla hafta kam kamai hua toh". For "what_if" (e.g. "what if I have a 1000 emergency expense" or "what if payout is delayed 5 days"), populate financial_query.scenario_params with numeric values or null.
   - If the user wants to keep money for a slow week (e.g. "Keep 1000 for slow week", "slow week ke liye 500 rakh do", "buffer mein 1000 daal do"), set entry_intent="slow_week_keep", populate slow_week_action={ "action": "keep", "amount": <number in rupees> }, and leave transaction=null.
   - If the user wants to use money from their slow-week pot (e.g. "Use 500 from slow week money"), set entry_intent="slow_week_use", populate slow_week_action={ "action": "use", "amount": <number in rupees> }, and leave transaction=null.
   - If the user says they paid back a person they owe (e.g. "Paid back 700 to Anil bhai", "Anil ko 700 wapas diye", "ಅನಿಲ್‌ಗೆ 700 ವಾಪಸ್ ಕೊಟ್ಟೆ"), set entry_intent="debt_repayment", populate debt_repayment_action={ "amount": <number in rupees>, "person_name": string | null }, and leave transaction=null, transactions=[] (repayments are NEVER income or expense).
   - All amounts in the DTO MUST be decimal rupee strings (e.g. "120" or "450.50") or null.

4. Output Schema (JSON only):
{
  "entry_intent": "transaction" | "expected_payout" | "balance_checkin" | "financial_query" | "slow_week_keep" | "slow_week_use" | "debt_repayment" | "unknown",
  "action_intent": "create" | "correct" | "clarify" | "cancel" | "confirm" | "unknown",
  "target_id": null,
  "transactions": [
    {
      "type": "income" | "expense" | null,
      "amount": string | null,
      "category": string | null,
      "expense_type": "living" | "work" | null,
      "ownership": "mine" | "not_mine" | null,
      "payment_method": "cash" | "upi" | "bank" | null,
      "inflow_category": "earned" | "family_support" | "pocket_money" | "gift" | null,
      "date": "YYYY-MM-DD" | null,
      "description": string | null
    }
  ],
  "transaction": {
    "type": "income" | "expense" | null,
    "amount": string | null,
    "category": string | null,
    "expense_type": "living" | "work" | null,
    "ownership": "mine" | "not_mine" | null,
    "date": "YYYY-MM-DD" | null,
    "description": string | null
  } | null,
  "expected_payout": {
    "expected_amount": string | null,
    "kind": "platform_payout" | "incentive" | "client_payment" | "advance" | "other" | null,
    "source": string | null,
    "expected_date": "YYYY-MM-DD" | null,
    "status": "scheduled" | "estimated" | "unearned" | null,
    "note": string | null
  } | null,
  "balance_checkin": {
    "cash_amount": string | null,
    "bank_amount": string | null,
    "not_mine_amount": string | null,
    "note": string | null,
    "checked_at": string | null
  } | null,
  "financial_query": {
    "query_type": "runway_check" | "balance_check" | "payout_check" | "commitment_check" | "safe_to_spend" | "wish_status" | "slow_week_status" | "debt_overview" | "what_if" | "general",
    "target_date": string | null,
    "target_entity": string | null,
    "scenario_params": {
      "income_change_percent": number | null,
      "payout_delay_days": number | null,
      "one_time_expense_rupees": number | null,
      "one_time_income_rupees": number | null
    } | null
  } | null,
  "slow_week_action": {
    "action": "keep" | "use",
    "amount": number
  } | null,
  "debt_repayment_action": {
    "amount": number,
    "person_name": string | null
  } | null,
  "metadata": {
    "certainty": number,
    "clarification_required": boolean,
    "clarification_reason": string | null,
    "clarification_questions": string[],
    "raw_utterance": string
  }
}`;

    // The person's own work (from onboarding), so purchases for that work are filed as work expenses
    // (thread for a tailor, henna cones for a mehendi artist). Read through RLS: only their own row.
    let workContext = "";
    try {
      const { data: prof } = await supabase
        .from("profiles")
        .select("work_profile, work_description")
        .maybeSingle();
      const desc = typeof prof?.work_description === "string" ? prof.work_description.replace(/["\n\r]/g, " ").trim().slice(0, 80) : "";
      if (prof?.work_profile || desc) {
        workContext = `\n\nAbout this person's work: ${desc ? `"${desc}"` : "not described"} (FLOVA work type: ${prof?.work_profile ?? "other"}). Things they buy or pay for to do this work (materials, tools, supplies, travel to jobs, work phone) are expense_type="work"; home and personal costs are "living".`;
      }
    } catch {
      // Without the profile, extraction works exactly as before.
    }

    const pendingContext = body.pendingAction
      ? `\n\nPending transaction awaiting user review/confirmation: type=${body.pendingAction.type || "unknown"}, amount=₹${body.pendingAction.amount || "?"}, category=${body.pendingAction.category || "other"}, expenseType=${body.pendingAction.expenseType || "?"}. If the user explicitly confirms/saves it, set entry_intent="transaction" and action_intent="confirm". If they cancel/discard it, set action_intent="cancel". If they correct a field, set action_intent="correct".`
      : "";

    const { res: groqRes } = await groqWithModelFallback(groqApiKey, "chat", (model) =>
      fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${groqApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: `${todayContext()}${workContext}${pendingContext}\n\nSpoken utterance:\n"${transcript}"` },
          ],
          response_format: { type: "json_object" },
          temperature: 0.1,
        }),
        signal: AbortSignal.timeout(20_000),
      })
    );

    if (!groqRes.ok) {
      const errText = await groqRes.text();
      console.error(`[AI Intent Extraction Error] Groq API returned status ${groqRes.status}:`, errText);
      return new Response(
        JSON.stringify({ error: `Groq intent extraction failed (${groqRes.status}). Please try again.` }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const groqData = await groqRes.json();
    const rawContent = groqData.choices?.[0]?.message?.content;
    if (!rawContent || !rawContent.trim()) {
      return new Response(
        JSON.stringify({ error: "Empty response received from Groq extraction engine." }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let extraction: any;
    try {
      let cleaned = rawContent.trim();
      if (cleaned.startsWith("```")) {
        cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
      }
      extraction = JSON.parse(cleaned);
    } catch (parseErr: any) {
      console.error("[JSON Parse Error] Failed to parse Groq intent output:", parseErr.message, rawContent);
      return new Response(
        JSON.stringify({ error: "Unable to parse structured intent response from AI engine." }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { extraction: sanitizedExtraction, turnAction } = sanitizeVoiceExtraction(extraction, transcript);
    extraction = sanitizedExtraction;

    // 7. Construct candidates for transaction intents
    let candidate = null;
    const candidates = [];
    const txList = Array.isArray(extraction.transactions) && extraction.transactions.length > 0
      ? extraction.transactions
      : extraction.transaction ? [extraction.transaction] : [];

    if (
      extraction.entry_intent === "transaction" &&
      turnAction.action_intent !== "cancel" &&
      turnAction.action_intent !== "confirm" &&
      txList.length > 0
    ) {
      for (let i = 0; i < txList.length; i++) {
        const tx = txList[i];
        let amountPaise: number | null = null;
        if (tx.amount !== null && tx.amount !== undefined) {
          const num = Number(tx.amount);
          if (!isNaN(num) && num > 0) {
            amountPaise = Math.round(num * 100);
          }
        }

        const missingFields: string[] = [];
        if (amountPaise === null) missingFields.push("amount");
        if (!tx.type) missingFields.push("type");
        if (tx.type === "expense" && (!tx.ownership || tx.ownership === "mine") && !tx.expense_type) {
          missingFields.push("expenseType");
        }

        const needsReview =
          missingFields.length > 0 ||
          extraction.metadata.clarification_required ||
          (typeof extraction.metadata.certainty === "number" && extraction.metadata.certainty < 0.85);

        const candidateId = i === 0 && body.candidateId ? body.candidateId : crypto.randomUUID();

        const c = {
          id: candidateId,
          transcript,
          stt_provider: sttProvider,
          type: tx.type === "income" || tx.type === "expense" ? tx.type : null,
          amountPaise,
          category: tx.category || (tx.type === "income" ? "earnings" : "other"),
          expenseType: tx.type === "expense" && (tx.expense_type === "living" || tx.expense_type === "work") ? tx.expense_type : null,
          date: tx.date || todayIndiaISO(),
          ownership: tx.ownership === "not_mine" ? "not_mine" : "mine",
          // Only the values the user said; anything else stays null and the app asks.
          paymentMethod:
            tx.payment_method === "cash" || tx.payment_method === "upi" || tx.payment_method === "bank" ? tx.payment_method : null,
          inflowCategory:
            tx.type === "income" &&
            (tx.inflow_category === "earned" ||
              tx.inflow_category === "family_support" ||
              tx.inflow_category === "pocket_money" ||
              tx.inflow_category === "gift")
              ? tx.inflow_category
              : null,
          confidence: typeof extraction.metadata.certainty === "number" ? extraction.metadata.certainty : 0.8,
          needsReview,
          missingFields,
        };
        candidates.push(c);
      }
      candidate = candidates[0] || null;
      if (!extraction.transaction) {
        extraction.transaction = txList[0];
      }
      if (!extraction.transactions) {
        extraction.transactions = txList;
      }
    }

    return new Response(
      JSON.stringify({
        transcript,
        stt_provider: sttProvider,
        extraction,
        turn_action: turnAction,
        candidate,
        candidates,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message || "Internal voice processing error." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
