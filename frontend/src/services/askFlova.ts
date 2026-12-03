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
import type { AgentContext, AgentId, AgentReport, Fact } from "../ai/agents/types";

export const ASK_FLOVA_TIMEOUT_MS = 8000;

export interface AskFlovaResult {
  answer: string;
  source: "ai" | "offline";
  agents: AgentId[];
  facts: Fact[];
  missing: string[];
  /** Why the offline answer was used, when it was. */
  fallbackReason?: "ai_unavailable" | "invented_number" | "no_facts";
  rejectedNumbers?: number[];
}

export interface AskFlovaDeps {
  invoke?: (body: unknown) => Promise<{ data: unknown; error: unknown }>;
  timeoutMs?: number;
}

/** Summary sent to the cloud: labelled values only, no raw transactions. */
export function toWireFacts(facts: Fact[]) {
  return facts.map((f) => ({
    id: f.id,
    label: f.label,
    kind: f.kind,
    ...(f.kind === "money" && f.paise !== undefined ? { rupees: f.paise / 100 } : {}),
    ...(f.value !== undefined ? { value: f.value } : {}),
    ...(f.date ? { date: f.date } : {}),
    ...(f.text ? { text: f.text } : {}),
    ...(f.notInHand ? { notInHand: true } : {}),
  }));
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | "timeout"> {
  return Promise.race([p, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), ms))]);
}

export async function askFlova(
  input: { question: string; language: string; ctx: AgentContext },
  deps: AskFlovaDeps = {}
): Promise<AskFlovaResult> {
  const agents = routeQuestion(input.question);
  const reports: AgentReport[] = runAgents(agents, input.ctx);
  const facts = reports.flatMap((r) => r.facts);
  const missing = [...new Set(reports.flatMap((r) => r.missing))];
  const offline = (reason: AskFlovaResult["fallbackReason"], rejected?: number[]): AskFlovaResult => ({
    answer: composeFallbackAnswer(input.question, reports),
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
        language: input.language === "auto" ? "en" : input.language,
        facts: toWireFacts(facts),
        missing,
      }),
      deps.timeoutMs ?? ASK_FLOVA_TIMEOUT_MS
    );
    if (res === "timeout" || res.error) return offline("ai_unavailable");
    const data = res.data as { answer?: unknown } | null;
    const answer = typeof data?.answer === "string" ? data.answer.trim() : "";
    if (!answer) return offline("ai_unavailable");

    const check = checkAnswerNumbers(answer, facts, input.question);
    if (!check.ok) return offline("invented_number", check.unknown);
    return { answer, source: "ai", agents, facts, missing };
  } catch {
    return offline("ai_unavailable");
  }
}
