// =====================================================================
// ask-flova | Pure helpers: input validation, prompt, reply parsing.
// Kept free of Deno APIs so they can be unit tested.
// =====================================================================

export const MAX_QUESTION_CHARS = 500;
export const MAX_FACTS = 120;
export const MAX_ANSWER_CHARS = 600;

export const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  kn: "Kannada",
  te: "Telugu",
  ta: "Tamil",
  ml: "Malayalam",
  mr: "Marathi",
  gu: "Gujarati",
  pa: "Punjabi",
  ur: "Urdu",
  hinglish: "Hinglish (Hindi in Latin letters)",
};

export interface FactIn {
  id: string;
  label: string;
  kind: "money" | "days" | "count" | "percent" | "date" | "text";
  rupees?: number;
  value?: number;
  date?: string;
  text?: string;
  notInHand?: boolean;
}

export interface AskInput {
  question: string;
  language: string;
  facts: FactIn[];
  missing: string[];
  history: Array<{ question: string; answer: string }>;
}

const KINDS = new Set(["money", "days", "count", "percent", "date", "text"]);

function str(v: unknown, max: number): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
}

/** Validates and trims the request body. Returns an error string when invalid. */
export function parseAskInput(body: unknown): AskInput | string {
  if (!body || typeof body !== "object") return "Body must be a JSON object.";
  const b = body as Record<string, unknown>;
  const question = str(b.question, MAX_QUESTION_CHARS);
  if (!question) return "question is required.";
  const languageRaw = typeof b.language === "string" ? b.language.toLowerCase() : "en";
  const language = LANGUAGE_NAMES[languageRaw] ? languageRaw : "en";
  if (!Array.isArray(b.facts)) return "facts must be an array.";
  const facts: FactIn[] = [];
  for (const raw of b.facts.slice(0, MAX_FACTS)) {
    if (!raw || typeof raw !== "object") continue;
    const f = raw as Record<string, unknown>;
    const id = str(f.id, 60);
    const label = str(f.label, 160);
    const kind = typeof f.kind === "string" && KINDS.has(f.kind) ? (f.kind as FactIn["kind"]) : null;
    if (!id || !label || !kind) continue;
    const out: FactIn = { id, label, kind };
    if (kind === "money") {
      if (typeof f.rupees !== "number" || !Number.isFinite(f.rupees)) continue;
      out.rupees = f.rupees;
    } else if (kind === "date") {
      const d = str(f.date, 10);
      if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      out.date = d;
    } else if (kind === "text") {
      const t = str(f.text, 60);
      if (!t) continue;
      out.text = t;
    } else {
      if (typeof f.value !== "number" || !Number.isFinite(f.value)) continue;
      out.value = f.value;
    }
    if (f.notInHand === true) out.notInHand = true;
    facts.push(out);
  }
  const missing = Array.isArray(b.missing)
    ? b.missing.map((m) => str(m, 160)).filter((m): m is string => m !== null).slice(0, 8)
    : [];
  const history: Array<{ question: string; answer: string }> = [];
  if (Array.isArray(b.history)) {
    for (const raw of b.history.slice(-3)) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const q = str(item.question, 300);
      const a = str(item.answer, 400);
      if (q && a) history.push({ question: q, answer: a });
    }
  }
  return { question, language, facts, missing, history };
}

function factLine(f: FactIn): string {
  const v =
    f.kind === "money"
      ? `₹${f.rupees}`
      : f.kind === "date"
      ? f.date
      : f.kind === "text"
      ? f.text
      : f.kind === "percent"
      ? `${f.value}%`
      : String(f.value);
  return `- [${f.id}] ${f.label}: ${v}${f.notInHand ? " (NOT in hand yet)" : ""}`;
}

export function buildSystemPrompt(language: string): string {
  const lang = LANGUAGE_NAMES[language] ?? "English";
  return `You are FLOVA, a kind money helper for Indian gig workers (delivery riders, drivers, mechanics, home-service workers, small sellers). Many users read little. You answer by voice.

RULES (follow all):
1. Use ONLY the facts given. Never invent, estimate, add up, subtract or change any number. Copy numbers exactly as given. If you need a number that is not in the facts, do not say it.
2. If the facts do not answer the question, say simply that you don't know that yet, and say what the user can tell FLOVA so it can answer (use the "missing" notes).
3. Reply in ${lang}. Translate any English word values from the facts (like "no pressure" or "heavy") into ${lang}; keep people's names and bill names as they are. Write money as digits with ₹ (e.g. ₹1,500). Write dates as day and month words (e.g. 10 June). Keep all numbers as digits.
4. At most 3 short sentences and 45 words. Shape: the number, what it means, one small practical money step (about spending, keeping money aside or a coming bill). Skip the step if there is nothing useful to say.
5. Plain words only. Never use words like runway, liquidity, safe-to-spend, receivable, liability, custodial, allocation, buffer.
6. Money marked "NOT in hand yet" is not the user's money yet. Never call it available.
   Cash and bank money is not "savings". Savings means money saved toward goals; if there is no saved-for-goals fact, say no savings goal is set yet.
7. Never shame. Fuel, food, family help, school fees and gifts are never "waste".
8. Never tell the user to borrow. Essentials and bills come before saving or repaying.
9. You cannot save, move or change anything. Only if the user asks you to record, save or pay something, tell them to tap the mic and say the entry. Otherwise never talk about recording.
10. If the question is short or refers to something said earlier ("and this week?", "why?", "that bill"), use EARLIER IN THIS CONVERSATION to understand what it means. Answer only the new question.

Return JSON only: {"answer": "<your reply>", "used_fact_ids": ["<ids you used>"]}`;
}

export function buildUserPrompt(input: AskInput): string {
  const facts = input.facts.length > 0 ? input.facts.map(factLine).join("\n") : "(no facts available)";
  const missing = input.missing.length > 0 ? input.missing.map((m) => `- ${m}`).join("\n") : "(none)";
  const historyBlock =
    input.history.length > 0
      ? `EARLIER IN THIS CONVERSATION (for understanding only; take every number from FACTS, never from here):\n${input.history
          .map((h) => `Q: ${h.question}\nA: ${h.answer}`)
          .join("\n")}\n\n`
      : "";
  return `${historyBlock}QUESTION: ${input.question}\n\nFACTS:\n${facts}\n\nMISSING:\n${missing}`;
}

const SCRIPT_RANGES: Record<string, RegExp> = {
  hi: /[\u0900-\u097F]/,
  mr: /[\u0900-\u097F]/,
  kn: /[\u0C80-\u0CFF]/,
  te: /[\u0C00-\u0C7F]/,
  ta: /[\u0B80-\u0BFF]/,
  ml: /[\u0D00-\u0D7F]/,
  gu: /[\u0A80-\u0AFF]/,
  pa: /[\u0A00-\u0A7F]/,
  ur: /[\u0600-\u06FF]/,
};

// Any Indian or Arabic-script letter (Devanagari through Malayalam, plus Urdu).
const NON_LATIN_LETTER = /[\u0900-\u0D7F\u0600-\u06FF]/gu;
const LATIN_LETTER = /[A-Za-z]/g;

/**
 * True when the answer is written in the requested language's script.
 * English and Hinglish are written in Latin letters: an answer that is mostly Indian script fails
 * (a quoted bill name such as "किराया" inside an English sentence is fine).
 */
export function answerInLanguage(answer: string, language: string): boolean {
  const re = SCRIPT_RANGES[language];
  if (re) return re.test(answer);
  const nonLatin = (answer.match(NON_LATIN_LETTER) ?? []).length;
  const latin = (answer.match(LATIN_LETTER) ?? []).length;
  return nonLatin <= latin * 0.3;
}

export interface AskReply {
  answer: string;
  usedFactIds: string[];
}

/** Parses the model's JSON. Returns null when it is not usable. */
export function parseModelReply(content: string, knownIds: Set<string>): AskReply | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    const m = content.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      parsed = JSON.parse(m[0]);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object") return null;
  const p = parsed as Record<string, unknown>;
  const answer = typeof p.answer === "string" ? p.answer.trim() : "";
  if (!answer || answer.length > MAX_ANSWER_CHARS) return null;
  const used = Array.isArray(p.used_fact_ids)
    ? p.used_fact_ids.filter((x): x is string => typeof x === "string" && knownIds.has(x))
    : [];
  return { answer, usedFactIds: used };
}
