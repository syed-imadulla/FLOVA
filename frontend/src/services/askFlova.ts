// =====================================================================
// FLOVA Phase A | Ask anything about your money
// Router → agents (on the phone, read-only) → ask-flova (cloud AI writes the
// words from summarised facts only) → number checker → answer.
// If the AI is unreachable or invents a number, a plain offline answer built
// from the same facts is used instead. Nothing here writes any data.
// =====================================================================

import { supabase } from "../lib/supabase";
import { runAgents } from "../ai/agents/agents";
import { composeFallbackAnswer } from "../ai/agents/fallbackComposer";
import { checkAnswerNumbers } from "../ai/agents/numberGuard";
import { routeQuestion } from "../ai/agents/router";
import { buildEffectiveQuestion, isFollowUp, type Exchange } from "../ai/agents/followUp";
import type { AgentContext, AgentId, AgentReport, Fact } from "../ai/agents/types";
import { potKindInText, potKindOf } from "../wish/pots";

export const ASK_FLOVA_TIMEOUT_MS = 8000;

/**
 * Answer types that keep the fixed (deterministic) answer instead of the agents:
 * money allocation shows a breakdown card and keeps follow-ups ("what if I save ₹500 instead?"),
 * and the advisor greeting follow-up ("yes, explain") depends on the previous turn.
 */
const KEEP_FIXED_ANSWER = new Set([
  "money_allocation",
  "money_allocation_followup",
  "advisor_briefing",
  "advisor_followup",
  "slow_week_status",
]);

/** True when a question the fixed matcher recognised should still be answered by the agents. */
export function prefersAgentAnswer(queryType: string | null | undefined): boolean {
  return !KEEP_FIXED_ANSWER.has(queryType ?? "");
}

export interface AskFlovaResult {
  answer: string;
  /** Language the answer was requested in (resolved from "auto"). */
  language: string;
  source: "ai" | "offline";
  agents: AgentId[];
  facts: Fact[];
  missing: string[];
  /** Why the offline answer was used, when it was. */
  fallbackReason?: "ai_unavailable" | "invented_number" | "no_facts" | "wrong_language";
  rejectedNumbers?: number[];
}

export interface AskFlovaDeps {
  invoke?: (body: unknown) => Promise<{ data: unknown; error: unknown }>;
  timeoutMs?: number;
}

/** Any Indian or Arabic-script letter. */
const INDIAN_SCRIPT = /[\u0900-\u0D7F\u0600-\u06FF]/;

const SCRIPT_LANGS: Array<[RegExp, string]> = [
  [/[\u0C80-\u0CFF]/, "kn"],
  [/[\u0C00-\u0C7F]/, "te"],
  [/[\u0B80-\u0BFF]/, "ta"],
  [/[\u0D00-\u0D7F]/, "ml"],
  [/[\u0A80-\u0AFF]/, "gu"],
  [/[\u0A00-\u0A7F]/, "pa"],
  [/[\u0600-\u06FF]/, "ur"],
  [/[\u0900-\u097F]/, "hi"],
];

/**
 * The language to answer in. A question written in an Indian script is answered in that language,
 * whatever the chip says (people speak the language they think in). Otherwise the chosen chip is
 * used, and "auto" means English.
 */
// Plain English in Latin letters ("How much can I spend today?"). Hinglish is Latin too, so a
// sentence with Hindi words ("kitna", "hai", "mera") is not counted as English.
const ENGLISH_WORDS = /\b(the|is|are|was|what|how|much|many|my|me|i|can|do|does|did|will|when|which|who|have|has|today|tomorrow|yesterday|left|spend|spent|owe|money|bill|bills|loan|wish|with|and|for|on|to|from|in|of|he|she|they|it|will|would|paid|pay|gave|give|got|bought|put|return|back|split|equally|rupees|cash|lunch|dinner|travel|week|month)\b/gi;
const HINGLISH_WORDS = /\b(hai|hain|kya|kitna|kitne|kitni|mera|meri|mere|mujhe|aaj|kal|paise|rupaye|kharch|kar|karu|karna|sakta|sakti|bacha|bache|nahi|nahin|aur|ko|ka|ki|ke|se|wala|udhaar|udhar|diya|liya)\b/gi;

export function looksEnglish(question: string): boolean {
  if (/[^\u0000-\u024F\s\d₹.,!?'"()%&:;\-/]/.test(question)) return false; // any Indian-script letter
  const en = (question.match(ENGLISH_WORDS) ?? []).length;
  const hi = (question.match(HINGLISH_WORDS) ?? []).length;
  return en >= 3 && en > hi * 2;
}

export function resolveAnswerLanguage(chosen: string, question: string, replyLanguage?: string | null): string {
  if (replyLanguage) return replyLanguage;
  // Asked in plain English: answer in English, whatever language is chosen for speaking.
  if (looksEnglish(question)) return "en";
  for (const [re, code] of SCRIPT_LANGS) {
    if (!re.test(question)) continue;
    // Devanagari is shared by Hindi and Marathi: keep the user's choice between them.
    if (code === "hi" && chosen === "mr") return "mr";
    // Hinglish chip: the recogniser writes Hinglish speech in Hindi letters. Still answer in Hinglish.
    if (code === "hi" && chosen === "hinglish") return "hinglish";
    return code;
  }
  return chosen && chosen !== "auto" ? chosen : "en";
}

/** Summary sent to the cloud: labelled values only, no raw transactions. */
export function toWireFacts(facts: Fact[]) {
  return facts.map((f) => ({
    id: f.id,
    label: f.label,
    kind: f.kind,
    // Whole rupees: easier to say and hear. Paise are dropped (the number checker accepts this).
    ...(f.kind === "money" && f.paise !== undefined ? { rupees: Math.trunc(f.paise / 100) } : {}),
    ...(f.value !== undefined ? { value: f.value } : {}),
    ...(f.date ? { date: f.date } : {}),
    ...(f.text ? { text: f.text } : {}),
    ...(f.notInHand ? { notInHand: true } : {}),
  }));
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | "timeout"> {
  return Promise.race([p, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), ms))]);
}

/**
 * "When is the school fee?" is about a bill, but if the user keeps a pot for school fees,
 * the answer should also say how much is saved for it. Only added when such a pot exists.
 */
export function withPotAgent(agents: AgentId[], question: string, ctx: AgentContext): AgentId[] {
  if (agents.includes("savings")) return agents;
  const kind = potKindInText(question);
  if (!kind) return agents;
  const goals = ctx.snapshot?.wishReport?.goals ?? [];
  const hasPot = goals.some((g) => g.status === "active" && potKindOf({ title: g.title }) === kind);
  return hasPot ? [...agents, "savings"] : agents;
}

export async function askFlova(
  input: {
    question: string;
    language: string;
    ctx: AgentContext;
    history?: Exchange[];
    replyLanguage?: string | null;
  },
  deps: AskFlovaDeps = {}
): Promise<AskFlovaResult> {
  const history = (input.history ?? []).slice(-3);
  const previous = history.length > 0 ? history[history.length - 1] : null;
  const effective =
    previous && isFollowUp(input.question) ? buildEffectiveQuestion(input.question, previous) : input.question;
  const agents = withPotAgent(routeQuestion(effective), effective, input.ctx);
  const reports: AgentReport[] = runAgents(agents, input.ctx);
  const facts = reports.flatMap((r) => r.facts);
  const missing = [...new Set(reports.flatMap((r) => r.missing))];
  const language = resolveAnswerLanguage(input.language, input.question, input.replyLanguage);
  const offline = (reason: AskFlovaResult["fallbackReason"], rejected?: number[]): AskFlovaResult => ({
    answer: composeFallbackAnswer(effective, reports),
    language: "en",
    source: "offline",
    agents,
    facts,
    missing,
    fallbackReason: reason,
    ...(rejected ? { rejectedNumbers: rejected } : {}),
  });

  if (facts.length === 0) return offline("no_facts");

  const invoke =
    deps.invoke ?? ((body: unknown) => supabase.functions.invoke("ask-flova", { body: body as Record<string, unknown> }));
  try {
    const res = await withTimeout(
      invoke({
        question: input.question,
        language,
        facts: toWireFacts(facts),
        missing,
        // Only when there is a conversation: a first question sends exactly what it always did.
        ...(history.length > 0 ? { history: history.map((h) => ({ question: h.question, answer: h.answer })) } : {}),
      }),
      deps.timeoutMs ?? ASK_FLOVA_TIMEOUT_MS
    );
    if (res === "timeout" || res.error) return offline("ai_unavailable");
    const data = res.data as { answer?: unknown; language_mismatch?: unknown } | null;
    const answer = typeof data?.answer === "string" ? data.answer.trim() : "";
    if (!answer) return offline("ai_unavailable");
    // Every model missed the language. An English answer is still readable; an answer in another
    // Indian script (Hindi for an English or Kannada question) is not, so use the plain offline one.
    if (data?.language_mismatch === true && INDIAN_SCRIPT.test(answer)) return offline("wrong_language");

    const check = checkAnswerNumbers(answer, facts, effective);
    if (!check.ok) return offline("invented_number", check.unknown);
    return { answer, language, source: "ai", agents, facts, missing };
  } catch {
    return offline("ai_unavailable");
  }
}
