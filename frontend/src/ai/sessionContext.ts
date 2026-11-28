// =====================================================================
// FLOVA 2.0 | Phase 6B: Ephemeral Multi-Turn Session Context & Clarification
// Pure in-memory session state (max 6 turns, 15-minute idle expiry).
// Never writes transcripts to localStorage, sessionStorage, or Supabase.
// =====================================================================

import type { FinancialIntelligenceSnapshot } from "../app/financialIntelligence";
import type { TxDraft } from "../app/TransactionForm";
import { formatINR } from "../lib/money";
import type { ProcessedRunway } from "../runway/adapter";
import type { QueryResolutionResult } from "../services/voice";
import type { ExpenseType, RunwayInput, Transaction } from "../types/contracts";
import { SPEECH_LOCALES } from "../voice/useSpeechToText";
import {
  executeFinancialTool,
  type CommitmentsStatusToolData,
  type DebtOverviewToolData,
  type MoneyFlowToolData,
  type RunwayOutlookToolData,
  type SafeToSpendToolData,
  type WishStatusToolData,
} from "./financialTools";

export const MAX_SESSION_TURNS = 6;
export const SESSION_IDLE_MS = 15 * 60 * 1000;

export interface AssistantTurn {
  role: "user" | "assistant";
  text: string;
  intent?: string;
  queryType?: string;
  ts: number;
}

export interface PendingClarification {
  intent: "transaction";
  candidateId: string;
  draft: TxDraft;
  missingFields: Array<"amount" | "expenseType">;
  prompt: string;
  createdAt: number;
}

export interface AssistantSessionState {
  userId: string | null;
  language: string;
  turns: AssistantTurn[];
  pendingClarification: PendingClarification | null;
  lastActiveAt: number;
}

export function createEmptySession(
  userId: string | null,
  language = "auto",
  now: number = Date.now()
): AssistantSessionState {
  return {
    userId,
    language,
    turns: [],
    pendingClarification: null,
    lastActiveAt: now,
  };
}

/**
 * Enforces user isolation and 15-minute inactivity expiry.
 * Clears stale or cross-user state without touching persistent storage.
 */
export function ensureFreshSession(
  state: AssistantSessionState,
  userId: string | null,
  language?: string,
  now: number = Date.now()
): AssistantSessionState {
  const expired = now - state.lastActiveAt > SESSION_IDLE_MS;
  const userChanged = state.userId !== userId;
  if (!userId || userChanged || expired) {
    return createEmptySession(userId, language ?? "auto", now);
  }
  if (language && language !== state.language) {
    return { ...state, language };
  }
  return state;
}

export function appendTurn(
  state: AssistantSessionState,
  turn: Omit<AssistantTurn, "ts">,
  now: number = Date.now()
): AssistantSessionState {
  const nextTurns = [...state.turns, { ...turn, ts: now }].slice(-MAX_SESSION_TURNS);
  return {
    ...state,
    turns: nextTurns,
    lastActiveAt: now,
  };
}

// Ephemeral module-level memory (never persisted to storage)
let memorySession: AssistantSessionState = createEmptySession(null);

export function getAssistantSession(userId: string | null, language?: string, now = Date.now()): AssistantSessionState {
  memorySession = ensureFreshSession(memorySession, userId, language, now);
  return memorySession;
}

export function setAssistantSession(next: AssistantSessionState): void {
  memorySession = next;
}

export function clearAssistantSession(): void {
  memorySession = createEmptySession(null);
}

/** Resolves a BCP-47 locale for SpeechSynthesisUtterance.lang from the selected app language. */
export function resolveSpeechLocale(lang: string, navigatorLang?: string): string {
  if (lang === "auto") {
    if (navigatorLang && navigatorLang.endsWith("-IN")) return navigatorLang;
    return "en-IN";
  }
  return SPEECH_LOCALES[lang] ?? "en-IN";
}

function normalizeIndicDigits(str: string): string {
  return str
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[೦-೯]/g, (d) => String(d.charCodeAt(0) - 0x0ce6))
    .replace(/[౦-౯]/g, (d) => String(d.charCodeAt(0) - 0x0c66))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

const LIVING_REPLY_RE = /\b(living|personal|home|food|family|grocer(?:y|ies)|rent|medical)\b|खाना|घर|किराना|ಮನೆ|ಊಟ|சாப்பாடு|భోజనం|گھر/i;
const WORK_REPLY_RE = /\b(work|business|fuel|petrol|diesel|tool|tools|repair|recharge|job)\b|पेट्रोल|काम|ಕೆಲಸ|ಪೆಟ್ರೋಲ್|வேலை|பெட்ரோல்|పని|పెట్రోల్|کام/i;
const NEW_QUERY_OR_TX_RE = /\b(safe[- ]to[- ]spend|runway|balance|how much|shortfall|wish|savings|debt|owe|owed|bills?|commitments?|money flow|what if)\b/i;

export type ClarificationResolution =
  | { status: "resolved"; draft: TxDraft; candidateId: string }
  | { status: "still_missing"; missingFields: Array<"amount" | "expenseType">; prompt: string; draft: TxDraft }
  | { status: "new_intent" };

/**
 * Attempts a single deterministic clarification step without ever guessing missing values.
 * If the user asks a fresh question or starts a new multi-word command, yields `new_intent`
 * so stale clarification is replaced rather than trapping the user.
 */
export function resolveClarificationReply(
  pending: PendingClarification,
  rawReply: string
): ClarificationResolution {
  const reply = rawReply.trim();
  if (!reply) {
    return { status: "still_missing", missingFields: pending.missingFields, prompt: pending.prompt, draft: pending.draft };
  }

  // Fresh question replaces stale clarification
  if (NEW_QUERY_OR_TX_RE.test(reply)) {
    return { status: "new_intent" };
  }

  let nextDraft: TxDraft = { ...pending.draft };
  const remaining: Array<"amount" | "expenseType"> = [];

  if (pending.missingFields.includes("amount")) {
    const normalized = normalizeIndicDigits(reply).replace(/,/g, "");
    const m = normalized.match(/\b(\d+(?:\.\d{1,2})?)\b/);
    const val = m ? Number(m[1]) : NaN;
    // If the user gave a full multi-word sentence with action verbs ("spent 200 on petrol"), treat as fresh intent
    if (/\b(spent|earned|paid|received|bought|खर्च|कमाए)\b/i.test(reply) && reply.split(/\s+/).length >= 3) {
      return { status: "new_intent" };
    }
    if (Number.isFinite(val) && val > 0) {
      nextDraft.amount = String(val);
    } else {
      remaining.push("amount");
    }
  }

  if (pending.missingFields.includes("expenseType")) {
    const isLiving = LIVING_REPLY_RE.test(reply);
    const isWork = WORK_REPLY_RE.test(reply);
    if (isLiving && !isWork) {
      nextDraft.expenseType = "living" as ExpenseType;
    } else if (isWork && !isLiving) {
      nextDraft.expenseType = "work" as ExpenseType;
    } else {
      remaining.push("expenseType");
    }
  }

  if (remaining.length === 0) {
    return { status: "resolved", draft: nextDraft, candidateId: pending.candidateId };
  }

  const prompt =
    remaining.includes("amount")
      ? "Still need the amount in rupees (for example, 150)."
      : "Please say whether this is a living cost (food/home) or a work cost (fuel/tools).";

  return { status: "still_missing", missingFields: remaining, prompt, draft: nextDraft };
}

/**
 * Resolves natural-language financial questions and follow-up turns deterministically
 * using Phase 6A financial read tools.
 */
export function resolveConversationalQuery(params: {
  text: string;
  turns: AssistantTurn[];
  userId: string | null;
  snapshot: FinancialIntelligenceSnapshot | null;
  runwayInput: RunwayInput | null;
  processedRunway: ProcessedRunway | null;
  transactions?: Transaction[];
}): QueryResolutionResult | null {
  const q = params.text.trim().toLowerCase();
  if (!q) return null;

  const ctx = {
    userId: params.userId ?? "local-session",
    snapshot: params.snapshot,
    runwayInput: params.runwayInput,
    transactions: params.transactions,
  };

  // Detect follow-up ("why?", "and bills?", "what about savings?", "explain")
  const prevAssistant = [...params.turns].reverse().find((t) => t.role === "assistant");
  const isWhyFollowUp = /^(why|how come|explain|details|more)\b/.test(q) && prevAssistant?.queryType;

  let targetTool:
    | "get_safe_to_spend"
    | "get_runway_outlook"
    | "get_commitments_status"
    | "get_debt_overview"
    | "get_wish_status"
    | "get_money_flow_summary"
    | null = null;

  if (/\b(safe[- ]?to[- ]?spend|safely spend|spend today|spend this week)\b/.test(q) || (isWhyFollowUp && prevAssistant?.queryType === "safe_to_spend")) {
    targetTool = "get_safe_to_spend";
  } else if (/\b(runway|shortfall|next week|7[- ]?day|cover my week)\b/.test(q) || (isWhyFollowUp && prevAssistant?.queryType === "runway_check")) {
    targetTool = "get_runway_outlook";
  } else if (/\b(bill|bills|commitment|commitments|due soon|rent|emi)\b/.test(q)) {
    targetTool = "get_commitments_status";
  } else if (/\b(debt|debts|owe|owed|borrowing|lending|receivable)\b/.test(q)) {
    targetTool = "get_debt_overview";
  } else if (/\b(wish|saving|savings|goal|goals)\b/.test(q)) {
    targetTool = "get_wish_status";
  } else if (/\b(money flow|earned|work cost|spending summary)\b/.test(q)) {
    targetTool = "get_money_flow_summary";
  }

  if (!targetTool) return null;

  const res = executeFinancialTool(targetTool, {}, ctx);
  if (!res.ok) return null;

  if (targetTool === "get_safe_to_spend") {
    const d = res.data as SafeToSpendToolData;
    if (res.status !== "ready" || d.safeToSpendPaise === null || d.confirmedCashPaise === null) {
      return {
        queryType: "safe_to_spend",
        status: "INSUFFICIENT_INFORMATION",
        answer: "Complete a balance check-in first so FLOVA can calculate your Safe-to-Spend.",
        details: d.missingInputs.length ? [`Missing: ${d.missingInputs.join(", ")}`] : [],
      };
    }
    return {
      queryType: "safe_to_spend",
      status: "CONFIRMED",
      answer: `Your Safe-to-Spend is ${formatINR(d.safeToSpendPaise)}${d.safeToSpendThisWeekPaise !== null ? ` (this week: ${formatINR(d.safeToSpendThisWeekPaise)})` : ""}.`,
      details: [
        `Confirmed cash: ${formatINR(d.confirmedCashPaise)}`,
        ...(d.dailyAllowancePaise !== null ? [`Daily allowance: ${formatINR(d.dailyAllowancePaise)}/day`] : []),
        ...d.explanation.slice(0, 3),
      ],
      confirmedBalanceRupees: formatINR(d.confirmedCashPaise),
    };
  }

  if (targetTool === "get_runway_outlook") {
    const d = res.data as RunwayOutlookToolData;
    if (res.status !== "ready" || d.confirmedBalancePaise === null) {
      return {
        queryType: "runway_check",
        status: "INSUFFICIENT_INFORMATION",
        answer: "FLOVA needs a balance check-in and daily spending estimates to project your 7-day runway.",
        details: d.missingInputs.length ? [`Missing: ${d.missingInputs.join(", ")}`] : [],
      };
    }
    return {
      queryType: "runway_check",
      status: "CONFIRMED",
      answer: d.firstShortfallDate
        ? `You have ${d.runwayDays} days of runway, with a possible shortfall on ${d.firstShortfallDate}.`
        : `Your confirmed money covers the next ${d.horizonDays} days.`,
      details: [
        `Confirmed balance: ${formatINR(d.confirmedBalancePaise)}`,
        ...(d.expectedPayoutsCount > 0 ? [`Pending payouts (not counted as cash): ${formatINR(d.expectedPayoutsPaise)}`] : []),
      ],
      confirmedBalanceRupees: formatINR(d.confirmedBalancePaise),
      runwayDays: d.runwayDays,
      shortfallDate: d.firstShortfallDate,
    };
  }

  if (targetTool === "get_commitments_status") {
    const d = res.data as CommitmentsStatusToolData;
    return {
      queryType: "commitment_check",
      status: "CONFIRMED",
      answer:
        d.upcomingCount === 0
          ? "You have no upcoming bills or commitments."
          : `You have ${d.upcomingCount} upcoming bill${d.upcomingCount === 1 ? "" : "s"} totaling ${formatINR(d.upcomingTotalPaise)}${d.overdueCount > 0 ? ` (${d.overdueCount} overdue)` : ""}.`,
      details: d.nextDue.map((c) => `${c.title}: ${formatINR(c.amountPaise)} (due ${c.dueDate}${c.isOverdue ? ", overdue" : ""})`),
    };
  }

  if (targetTool === "get_debt_overview") {
    const d = res.data as DebtOverviewToolData;
    return {
      queryType: "debt_overview",
      status: res.status === "ready" ? "CONFIRMED" : "INSUFFICIENT_INFORMATION",
      answer: `You owe ${formatINR(d.youOweTotalPaise)}, and ${formatINR(d.totalReceivablesPaise)} is owed to you.`,
      details: [
        `Debt pressure: ${d.debtPressureLevel}`,
        "Receivables are kept separate and not counted as available cash.",
      ],
    };
  }

  if (targetTool === "get_wish_status") {
    const d = res.data as WishStatusToolData;
    return {
      queryType: "wish_status",
      status: res.status === "ready" ? "CONFIRMED" : "NO_DATA",
      answer:
        d.goals.length === 0
          ? "You haven't created any WISH savings goals yet."
          : `You have ${d.activeCount} active WISH goal(s) with ${formatINR(d.totalSavedPaise)} saved across ${formatINR(d.totalTargetPaise)} target.`,
      details: [d.recommendationExplanation],
    };
  }

  // get_money_flow_summary
  const d = res.data as MoneyFlowToolData;
  return {
    queryType: "money_flow",
    status: res.status === "ready" ? "CONFIRMED" : "INSUFFICIENT_INFORMATION",
    answer: d.story.whatHappened,
    details: [
      `Earned: ${formatINR(d.earnedIncomePaise)} · Work costs: ${formatINR(d.workExpensesPaise)} · Living: ${formatINR(d.livingExpensesPaise)}`,
      d.story.nextConsideration,
    ],
  };
}
