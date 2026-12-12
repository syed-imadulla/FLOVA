// =====================================================================
// FLOVA 2.0 | Phase 6B: Ephemeral Multi-Turn Session Context & Clarification
// Pure in-memory session state (max 6 turns, 15-minute idle expiry).
// Never writes transcripts to localStorage, sessionStorage, or Supabase.
// =====================================================================

import type { FinancialIntelligenceSnapshot } from "../app/financialIntelligence";
import { allocateIncomingMoney } from "../app/moneyAllocation";
import type { TxDraft } from "../app/TransactionForm";
import { formatINR, toPaise } from "../lib/money";
import type { ProcessedRunway } from "../runway/adapter";
import type { QueryResolutionResult } from "../services/voice";
import type { ExpenseType, RunwayInput, Transaction, VoiceTransactionCandidate } from "../types/contracts";
import { SPEECH_LOCALES } from "../voice/useSpeechToText";
import {
  planFinancialQuery,
  runCompoundFinancialQuery,
  type AllocationPlannerContext,
  type CommitmentsStatusToolData,
  type CompoundToolExecutionResult,
  type DebtOverviewToolData,
  type FinancialQueryPlan,
  type MoneyAllocationToolData,
  type MoneyFlowToolData,
  type RunwayOutlookToolData,
  type SafeToSpendToolData,
  type WhatIfScenarioToolData,
  type WishStatusToolData,
} from "./financialTools";

export const MAX_SESSION_TURNS = 6;
export const SESSION_IDLE_MS = 15 * 60 * 1000;

export type ConfirmationStatus =
  | "idle"
  | "clarifying"
  | "awaiting_confirmation"
  | "confirmed"
  | "cancelled";

export interface PendingAction {
  kind: "transaction";
  candidateId: string;
  draft: TxDraft;
  missingFields: Array<"amount" | "expenseType">;
  prompt: string;
  createdAt: number;
  committed?: boolean;
}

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
  conversation_id: string;
  userId: string | null;
  language: string;
  preferred_language: string;
  turns: AssistantTurn[];
  pendingClarification: PendingClarification | null;
  pending_action: PendingAction | null;
  missing_fields: Array<"amount" | "expenseType">;
  confirmation_status: ConfirmationStatus;
  last_tool_result: QueryResolutionResult | null;
  committedCandidateIds: string[];
  lastActiveAt: number;
}

function createConversationId(now: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `conv-${now}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createEmptySession(
  userId: string | null,
  language = "auto",
  now: number = Date.now()
): AssistantSessionState {
  return {
    conversation_id: createConversationId(now),
    userId,
    language,
    preferred_language: language,
    turns: [],
    pendingClarification: null,
    pending_action: null,
    missing_fields: [],
    confirmation_status: "idle",
    last_tool_result: null,
    committedCandidateIds: [],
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
  if (language && (language !== state.language || language !== state.preferred_language)) {
    return { ...state, language, preferred_language: language };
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

/** Home shows today's amount in whole rupees (floored); answers use the same figure. */
function wholeRupeesPaise(paise: number): number {
  return Math.floor(paise / 100) * 100;
}

function getOkData<T>(
  exec: CompoundToolExecutionResult,
  tool: keyof CompoundToolExecutionResult["results"]
): { status: "ready" | "insufficient_data" | "unavailable"; data: T } | null {
  const res = exec.results[tool];
  if (!res || !res.ok) return null;
  return { status: res.status, data: res.data as T };
}

/**
 * Synthesizes multi-tool deterministic outputs into one grounded, non-shaming answer.
 */
export function synthesizeCompoundAnswer(
  plan: FinancialQueryPlan,
  exec: CompoundToolExecutionResult
): QueryResolutionResult {
  const partialFailureNote =
    exec.failedTools.length > 0
      ? `Some checks could not be completed (${exec.failedTools.map((f) => f.tool).join(", ")}).`
      : null;

  const sts = getOkData<SafeToSpendToolData>(exec, "get_safe_to_spend");
  const runway = getOkData<RunwayOutlookToolData>(exec, "get_runway_outlook");
  const com = getOkData<CommitmentsStatusToolData>(exec, "get_commitments_status");
  const debt = getOkData<DebtOverviewToolData>(exec, "get_debt_overview");
  const flow = getOkData<MoneyFlowToolData>(exec, "get_money_flow_summary");
  const wish = getOkData<WishStatusToolData>(exec, "get_wish_status");
  const sim = getOkData<WhatIfScenarioToolData>(exec, "run_what_if_scenario");
  const alloc = getOkData<MoneyAllocationToolData>(exec, "get_money_allocation");
  const advisor = exec.advisorBriefing;
  const upcoming = exec.upcomingExpenses;

  // 0. Upcoming Expense Intelligence (timeline, coverage, conflicts, follow-ups)
  if (plan.category === "upcoming_expenses") {
    if (!upcoming) {
      return {
        queryType: "upcoming_expenses",
        status: "INSUFFICIENT_INFORMATION",
        answer: "Complete a balance check-in so FLOVA can check your upcoming payments and coverage.",
        details: partialFailureNote ? [partialFailureNote] : [],
      };
    }

    const focus = plan.upcomingFocus ?? "week";
    const c7 = upcoming.coverage.within7Days;
    const c30 = upcoming.coverage.within30Days;
    const confirmedText =
      upcoming.confirmedCashPaise !== null ? formatINR(upcoming.confirmedCashPaise) : null;

    if (upcoming.confirmedCashPaise === null && (focus === "coverage" || focus === "pending_hypothetical")) {
      return {
        queryType: "upcoming_expenses",
        status: "INSUFFICIENT_INFORMATION",
        answer: `You have ${upcoming.items.length} recorded obligation(s) totaling ${formatINR(upcoming.totals.totalOutstandingPaise)}, but FLOVA needs a balance check-in to check coverage.`,
        details: [
          ...(upcoming.missingInputs.length ? [`Missing: ${upcoming.missingInputs.join(", ")}`] : []),
          ...(partialFailureNote ? [partialFailureNote] : []),
        ],
      };
    }

    if (focus === "overdue") {
      const overdueItems = upcoming.windows.overdue;
      return {
        queryType: "upcoming_expenses",
        status: "CONFIRMED",
        answer:
          overdueItems.length === 0
            ? "You have no overdue payments recorded."
            : `You have ${overdueItems.length} overdue payment${overdueItems.length === 1 ? "" : "s"} totaling ${formatINR(upcoming.totals.overduePaise)}.`,
        details: overdueItems.slice(0, 5).map(
          (i) => `${i.title}: ${i.amountPaise !== null ? formatINR(i.amountPaise) : "amount needed"} (due ${i.dueDate})`
        ),
        confirmedBalanceRupees: confirmedText,
      };
    }

    if (focus === "today") {
      const todayItems = upcoming.windows.due_today;
      return {
        queryType: "upcoming_expenses",
        status: "CONFIRMED",
        answer:
          todayItems.length === 0
            ? "You have no payments due today."
            : `You have ${todayItems.length} payment${todayItems.length === 1 ? "" : "s"} due today totaling ${formatINR(upcoming.totals.dueTodayPaise)}.`,
        details: todayItems.slice(0, 5).map(
          (i) => `${i.title}: ${i.amountPaise !== null ? formatINR(i.amountPaise) : "amount needed"}`
        ),
        confirmedBalanceRupees: confirmedText,
      };
    }

    if (focus === "month") {
      return {
        queryType: "upcoming_expenses",
        status: "CONFIRMED",
        answer:
          c30.status === "covered"
            ? `Your 30-day recorded obligations total ${formatINR(c30.requiredPaise)}, and your confirmed cash (${confirmedText}) covers them.`
            : c30.status === "insufficient_data"
              ? `Your 30-day recorded obligations total ${formatINR(c30.requiredPaise)}. Complete a balance check-in to check coverage.`
              : `Your 30-day recorded obligations total ${formatINR(c30.requiredPaise)}. Your confirmed cash (${confirmedText}) is short by ${formatINR(c30.shortfallPaise)} for the full 30 days.`,
        details: upcoming.items.slice(0, 5).map(
          (i) => `${i.title}: ${i.amountPaise !== null ? formatINR(i.amountPaise) : "amount needed"}${i.dueDate ? ` (${i.dueDate})` : ""}`
        ),
        confirmedBalanceRupees: confirmedText,
      };
    }

    if (focus === "conflicts") {
      return {
        queryType: "upcoming_expenses",
        status: "CONFIRMED",
        answer:
          upcoming.conflicts.length === 0
            ? "No competing payment conflicts are detected with your current confirmed cash."
            : `${upcoming.conflicts[0].title}. ${upcoming.conflicts[0].description}`,
        details: upcoming.conflicts.map((c) => `${c.title}: ${c.description}`),
        confirmedBalanceRupees: confirmedText,
      };
    }

    if (focus === "biggest") {
      const sortedByAmt = [...upcoming.items]
        .filter((i) => i.amountPaise !== null)
        .sort((a, b) => (b.amountPaise ?? 0) - (a.amountPaise ?? 0));
      const top = sortedByAmt[0];
      return {
        queryType: "upcoming_expenses",
        status: "CONFIRMED",
        answer: top
          ? `Your largest recorded obligation is ${top.title} at ${formatINR(top.amountPaise!)}${top.dueDate ? ` (due ${top.dueDate})` : ""}.`
          : "No upcoming obligations with confirmed amounts are recorded.",
        details: sortedByAmt.slice(0, 4).map((i) => `${i.title}: ${formatINR(i.amountPaise!)}`),
        confirmedBalanceRupees: confirmedText,
      };
    }

    if (focus === "pending_hypothetical") {
      const simNote =
        sim?.status === "ready"
          ? `If ${formatINR(plan.amountPaise ?? 0)} arrives as a hypothetical projection, 7-day ending balance would be ${formatINR(sim.data.simulatedClosingBalancePaise)}.`
          : "Pending payouts are not counted as confirmed cash until received.";
      return {
        queryType: "upcoming_expenses",
        status: "CONFIRMED",
        answer:
          c7.status === "covered"
            ? `Your confirmed cash (${confirmedText}) already covers the ${formatINR(c7.requiredPaise)} due this week.`
            : `Currently, your confirmed cash (${confirmedText}) is short by ${formatINR(c7.shortfallPaise)} for the ${formatINR(c7.requiredPaise)} due this week.`,
        details: [
          simNote,
          "Hypothetical projections are not guaranteed and do not change confirmed cash.",
        ],
        confirmedBalanceRupees: confirmedText,
      };
    }

    // Default: week / coverage summary (concise spoken answer first)
    const weekItems = [
      ...upcoming.windows.overdue,
      ...upcoming.windows.due_today,
      ...upcoming.windows.due_within_3_days,
      ...upcoming.windows.due_within_7_days,
    ];
    const covMsg =
      c7.status === "covered"
        ? `Your confirmed cash (${confirmedText}) covers them.`
        : c7.status === "insufficient_data"
          ? "Complete a balance check-in to verify coverage."
          : `Your confirmed cash is ${confirmedText}, so you're short by ${formatINR(c7.shortfallPaise)}.`;

    return {
      queryType: "upcoming_expenses",
      status: "CONFIRMED",
      answer:
        weekItems.length === 0
          ? "You have no recorded payments due this week."
          : `You have ${weekItems.length} recorded payment${weekItems.length === 1 ? "" : "s"} due this week (including overdue), totaling ${formatINR(c7.requiredPaise)}. ${covMsg}`,
      details: [
        ...weekItems.slice(0, 5).map(
          (i) => `${i.title}: ${i.amountPaise !== null ? formatINR(i.amountPaise) : "amount needed"}${i.dueDate ? ` (${i.dueDate})` : ""}`
        ),
        ...upcoming.conflicts.slice(0, 1).map((c) => `Note: ${c.description}`),
        ...(partialFailureNote ? [partialFailureNote] : []),
      ],
      confirmedBalanceRupees: confirmedText,
    };
  }

  // 0a. Money Allocation & Follow-ups
  if (plan.category === "money_allocation" || plan.category === "money_allocation_followup") {
    if (plan.allocationNeedsClarification === "amount") {
      return {
        queryType: "money_allocation",
        status: "INSUFFICIENT_INFORMATION",
        answer: "Tell me the rupee amount you want to divide (for example, \"I received ₹2,000. How should I divide it?\").",
        details: [
          "FLOVA never guesses your incoming amount or uses fixed percentages.",
          ...(partialFailureNote ? [partialFailureNote] : []),
        ],
      };
    }

    if (!alloc) {
      return {
        queryType: "money_allocation",
        status: "INSUFFICIENT_INFORMATION",
        answer: "FLOVA could not compute an allocation right now.",
        details: partialFailureNote ? [partialFailureNote] : [],
      };
    }

    const d = alloc.data;
    if (d.status !== "allocated") {
      return {
        queryType: "money_allocation",
        status: "INSUFFICIENT_INFORMATION",
        answer: d.summary,
        details: [
          ...d.warnings,
          ...(d.missingInputs.length ? [`Missing: ${d.missingInputs.join(", ")}`] : []),
          ...(partialFailureNote ? [partialFailureNote] : []),
        ],
        allocationResult: d,
      };
    }

    const bucketLines = d.orderedBuckets.map(
      (b) => `${b.label}: ${formatINR(b.amountPaise)}${b.isOverridden ? " (your override)" : ""} — ${b.explanation}`
    );

    const details: string[] = [
      ...bucketLines,
      ...d.warnings,
      ...(d.optionalWishSuggestion ? [d.optionalWishSuggestion.note] : []),
      ...d.supportingFacts,
      "Recommendation only — FLOVA has not moved money or created any transaction.",
      ...(partialFailureNote ? [partialFailureNote] : []),
    ];

    let directAnswer = d.isProjection
      ? `For ${formatINR(d.allocatablePaise)} (projected incoming, not yet recorded as cash), here is your plan:`
      : `For ${formatINR(d.allocatablePaise)} of your confirmed cash, here is your plan:`;

    if (plan.category === "money_allocation_followup" && plan.focusBucket) {
      const focused = d.buckets[plan.focusBucket];
      directAnswer = `Out of ${formatINR(d.allocatablePaise)}${d.isProjection ? "" : " confirmed cash"}, ${focused.label} is ${formatINR(focused.amountPaise)}. ${focused.explanation}`;
    } else if (d.warnings.some((w) => w.startsWith("Warning:"))) {
      directAnswer = `${d.warnings.find((w) => w.startsWith("Warning:"))!} Updated plan for ${formatINR(d.allocatablePaise)}:`;
    }

    return {
      queryType: plan.category,
      status: "CONFIRMED",
      answer: directAnswer,
      details,
      allocationResult: d,
    };
  }

  // 0b. Advisor follow-up ("Tell me more", "Why is this important?", "What happens if I ignore it?", etc.)
  if (plan.category === "advisor_followup") {
    if (!advisor) {
      return {
        queryType: "advisor_briefing",
        status: "INSUFFICIENT_INFORMATION",
        answer: "Complete a balance check-in so FLOVA can explain your current financial priorities.",
        details: partialFailureNote ? [partialFailureNote] : [],
      };
    }

    const details: string[] = [
      `Why it matters: ${advisor.priorityReason}`,
      `If ignored: ${advisor.consequenceIfIgnored}`,
      ...advisor.supportingFacts.slice(0, 3),
    ];
    if (advisor.stabilityTrend.status !== "insufficient_data") {
      details.push(advisor.stabilityTrend.summary);
    }
    if (advisor.repeatedBorrowing.status === "detected") {
      details.push(advisor.repeatedBorrowing.summary);
    }
    if (partialFailureNote) details.push(partialFailureNote);

    return {
      queryType: "advisor_briefing",
      status: advisor.overallStatus === "insufficient_data" ? "INSUFFICIENT_INFORMATION" : "CONFIRMED",
      answer: `${advisor.morningSummary} ${advisor.nextBestAction}`,
      details,
      confirmedBalanceRupees:
        sts?.status === "ready" && sts.data.confirmedCashPaise !== null
          ? formatINR(sts.data.confirmedCashPaise)
          : null,
    };
  }

  // 1. Affordability ("Can I afford a ₹500 repair considering my upcoming bills?")
  if (plan.category === "affordability") {
    if (!sts || sts.status !== "ready" || sts.data.safeToSpendPaise === null || sts.data.confirmedCashPaise === null) {
      return {
        queryType: "affordability",
        status: "INSUFFICIENT_INFORMATION",
        answer: "Complete a balance check-in first so FLOVA can check whether this expense fits safely.",
        details: [
          ...(sts?.data.missingInputs.length ? [`Missing: ${sts.data.missingInputs.join(", ")}`] : []),
          ...(partialFailureNote ? [partialFailureNote] : []),
        ],
      };
    }

    const amt = plan.amountPaise;
    const safePaise = sts.data.safeToSpendPaise;
    const billsPaise = com?.data.upcomingTotalPaise ?? 0;
    const overduePaise = com?.data.overdueTotalPaise ?? 0;

    if (amt !== undefined && sim?.status === "ready") {
      const affordable = safePaise >= amt && sim.data.simulatedFirstShortfallDate === null;
      const details = [
        `Confirmed cash: ${formatINR(sts.data.confirmedCashPaise)} · Safe-to-Spend: ${formatINR(safePaise)}`,
        billsPaise > 0
          ? `Upcoming commitments: ${formatINR(billsPaise)}${overduePaise > 0 ? ` (${formatINR(overduePaise)} overdue)` : ""}`
          : "No upcoming commitments due.",
        sim.data.simulatedFirstShortfallDate
          ? `If spent now, projected balance runs short on ${sim.data.simulatedFirstShortfallDate}.`
          : `Hypothetical 7-day ending balance: ${formatINR(sim.data.simulatedClosingBalancePaise)} (${sim.data.simulatedRunwayDays} days runway).`,
        "Strictly hypothetical — nothing was saved or deducted.",
        ...(partialFailureNote ? [partialFailureNote] : []),
      ];
      return {
        queryType: "affordability",
        status: "CONFIRMED",
        answer: affordable
          ? `Yes, you can afford ${formatINR(amt)} right now after accounting for your upcoming bills and cushion.`
          : `Spending ${formatINR(amt)} now would tighten your essentials or upcoming bills (Safe-to-Spend is ${formatINR(safePaise)}).`,
        details,
        confirmedBalanceRupees: formatINR(sts.data.confirmedCashPaise),
        runwayDays: sim.data.simulatedRunwayDays,
        shortfallDate: sim.data.simulatedFirstShortfallDate,
      };
    }

    // Same number as Home's "You can spend today" (whole rupees), so Ask FLOVA and Home agree.
    const today = sts.data.dailyAllowancePaise;
    return {
      queryType: "affordability",
      status: "CONFIRMED",
      answer:
        today !== null
          ? `You can spend ${formatINR(wholeRupeesPaise(today))} today. Until money comes you have ${formatINR(safePaise)} after ${formatINR(billsPaise)} in upcoming bills.`
          : `Your current Safe-to-Spend is ${formatINR(safePaise)} after accounting for ${formatINR(billsPaise)} in upcoming bills.`,
      details: [
        `Confirmed cash: ${formatINR(sts.data.confirmedCashPaise)}`,
        ...(partialFailureNote ? [partialFailureNote] : []),
      ],
      confirmedBalanceRupees: formatINR(sts.data.confirmedCashPaise),
    };
  }

  // 2. Debt repayment ("How much should I repay my friend without running short?" / follow-up)
  if (plan.category === "debt_repayment") {
    if (!debt || debt.status === "unavailable" || !sts || sts.status !== "ready" || sts.data.safeToSpendPaise === null) {
      return {
        queryType: "debt_repayment",
        status: "INSUFFICIENT_INFORMATION",
        answer: "Complete a balance check-in first so FLOVA can calculate an affordable repayment without leaving you short.",
        details: [
          ...(debt?.data.youOweTotalPaise ? [`Total debt owed: ${formatINR(debt.data.youOweTotalPaise)}`] : []),
          ...(partialFailureNote ? [partialFailureNote] : []),
        ],
      };
    }

    const owed = debt.data.youOweTotalPaise;
    const safePaise = sts.data.safeToSpendPaise;
    const requested = plan.amountPaise;

    if (owed <= 0) {
      return {
        queryType: "debt_repayment",
        status: "CONFIRMED",
        answer: "You currently have no active debt recorded to repay.",
        details: [`Safe-to-Spend: ${formatINR(safePaise)}`],
      };
    }

    if (requested !== undefined && sim?.status === "ready") {
      const affordable = safePaise >= requested && sim.data.simulatedFirstShortfallDate === null;
      return {
        queryType: "debt_repayment",
        status: "CONFIRMED",
        answer: affordable
          ? `Yes, you can repay ${formatINR(requested)} now without causing a shortfall (remaining Safe-to-Spend: ${formatINR(safePaise - requested)}).`
          : `Repaying ${formatINR(requested)} now would leave you short for essentials (Safe-to-Spend is ${formatINR(safePaise)}${sim.data.simulatedFirstShortfallDate ? `, shortfall around ${sim.data.simulatedFirstShortfallDate}` : ""}).`,
        details: [
          `Total debt owed: ${formatINR(owed)} · Recommended daily set-aside: ${formatINR(debt.data.recommendedDailySetAsidePaise)}/day`,
          `Confirmed cash: ${formatINR(sts.data.confirmedCashPaise ?? 0)}`,
          ...(advisor ? [advisor.nextBestAction] : []),
          ...(partialFailureNote ? [partialFailureNote] : []),
        ],
        confirmedBalanceRupees: sts.data.confirmedCashPaise !== null ? formatINR(sts.data.confirmedCashPaise) : null,
        runwayDays: sim.data.simulatedRunwayDays,
        shortfallDate: sim.data.simulatedFirstShortfallDate,
      };
    }

    const maxSafeRepay = Math.min(owed, Math.max(0, safePaise));
    return {
      queryType: "debt_repayment",
      status: "CONFIRMED",
      answer:
        maxSafeRepay > 0
          ? `You owe ${formatINR(owed)}. You can safely put up to ${formatINR(maxSafeRepay)} toward debt right now (around ${formatINR(debt.data.recommendedDailySetAsidePaise)}/day) without risking essentials.`
          : `You owe ${formatINR(owed)}, but your current Safe-to-Spend is ${formatINR(safePaise)}. Protect essentials first before making a repayment.`,
      details: [
        `Confirmed cash: ${formatINR(sts.data.confirmedCashPaise ?? 0)} · Debt pressure: ${debt.data.debtPressureLevel}`,
        ...(runway?.status === "ready" && runway.data.firstShortfallDate
          ? [`Watch out: projected shortfall on ${runway.data.firstShortfallDate}.`]
          : []),
        ...(partialFailureNote ? [partialFailureNote] : []),
      ],
      confirmedBalanceRupees: sts.data.confirmedCashPaise !== null ? formatINR(sts.data.confirmedCashPaise) : null,
    };
  }

  // 3. Overall financial health
  if (plan.category === "overall_health") {
    if (!sts || sts.status !== "ready" || sts.data.confirmedCashPaise === null) {
      return {
        queryType: "overall_health",
        status: "INSUFFICIENT_INFORMATION",
        answer: advisor?.morningSummary ?? "Complete a balance check-in so FLOVA can summarize your overall financial picture.",
        details: [
          ...(sts?.data.missingInputs.length ? [`Missing: ${sts.data.missingInputs.join(", ")}`] : []),
          ...(partialFailureNote ? [partialFailureNote] : []),
        ],
      };
    }

    const details: string[] = [
      `Confirmed cash: ${formatINR(sts.data.confirmedCashPaise)} · Safe-to-Spend: ${formatINR(sts.data.safeToSpendPaise ?? 0)}`,
    ];
    if (com?.status === "ready") {
      details.push(`Upcoming commitments: ${formatINR(com.data.upcomingTotalPaise)} (${com.data.upcomingCount} bill${com.data.upcomingCount === 1 ? "" : "s"})`);
    }
    if (debt?.status === "ready") {
      details.push(`Debt owed: ${formatINR(debt.data.youOweTotalPaise)} · Owed to you: ${formatINR(debt.data.totalReceivablesPaise)} (not counted as cash)`);
    }
    if (flow?.status === "ready") {
      details.push(`Recent earned income: ${formatINR(flow.data.earnedIncomePaise)} · Work costs: ${formatINR(flow.data.workExpensesPaise)}`);
    }
    if (wish?.status === "ready" && wish.data.activeCount > 0) {
      details.push(`WISH savings: ${formatINR(wish.data.totalSavedPaise)} saved across ${wish.data.activeCount} active goal(s)`);
    }
    if (advisor) {
      details.push(`Next best action: ${advisor.nextBestAction}`);
    }
    if (partialFailureNote) details.push(partialFailureNote);

    return {
      queryType: "overall_health",
      status: "CONFIRMED",
      answer: advisor?.morningSummary ?? `You have ${formatINR(sts.data.confirmedCashPaise)} confirmed and ${formatINR(sts.data.safeToSpendPaise ?? 0)} Safe-to-Spend.`,
      details,
      confirmedBalanceRupees: formatINR(sts.data.confirmedCashPaise),
      runwayDays: runway?.data.runwayDays ?? null,
      shortfallDate: runway?.data.firstShortfallDate ?? null,
    };
  }

  // 4. Low-income preparation / next week readiness
  if (plan.category === "low_income_prep") {
    if (!runway || runway.status !== "ready" || runway.data.confirmedBalancePaise === null) {
      return {
        queryType: "low_income_prep",
        status: "INSUFFICIENT_INFORMATION",
        answer: "Complete a balance check-in and daily spending estimates so FLOVA can check next week's readiness.",
        details: runway?.data.missingInputs.length ? [`Missing: ${runway.data.missingInputs.join(", ")}`] : [],
      };
    }

    const details: string[] = [
      `Confirmed cash: ${formatINR(runway.data.confirmedBalancePaise)} · Safe-to-Spend: ${formatINR(sts?.data.safeToSpendPaise ?? 0)}`,
    ];
    if (runway.data.expectedPayoutsCount > 0) {
      details.push(`Pending payouts (not counted as cash): ${formatINR(runway.data.expectedPayoutsPaise)}`);
    }
    if (flow?.status === "ready") {
      details.push(flow.data.story.whatHappened);
    }
    if (advisor) {
      details.push(advisor.nextBestAction);
    }
    if (partialFailureNote) details.push(partialFailureNote);

    return {
      queryType: "low_income_prep",
      status: "CONFIRMED",
      answer: runway.data.firstShortfallDate
        ? `Your confirmed money covers ${runway.data.runwayDays} days, with a projected shortfall on ${runway.data.firstShortfallDate}.`
        : `Your confirmed money covers the next ${runway.data.horizonDays} days${sts?.data.safeToSpendThisWeekPaise !== null && sts?.data.safeToSpendThisWeekPaise !== undefined ? ` (Safe-to-Spend this week: ${formatINR(sts.data.safeToSpendThisWeekPaise)})` : ""}.`,
      details,
      confirmedBalanceRupees: formatINR(runway.data.confirmedBalancePaise),
      runwayDays: runway.data.runwayDays,
      shortfallDate: runway.data.firstShortfallDate,
    };
  }

  // 5. Incoming money priority / Cash shortage cause
  if (plan.category === "incoming_money_priority" || plan.category === "cash_shortage_cause") {
    const details: string[] = [];
    if (com?.status === "ready" && com.data.upcomingCount > 0) {
      details.push(`Upcoming commitments: ${formatINR(com.data.upcomingTotalPaise)}${com.data.overdueCount > 0 ? ` (${com.data.overdueCount} overdue)` : ""}`);
    }
    if (debt?.status === "ready" && debt.data.youOweTotalPaise > 0) {
      details.push(`Debt owed: ${formatINR(debt.data.youOweTotalPaise)} (pressure: ${debt.data.debtPressureLevel})`);
    }
    if (flow?.status === "ready") {
      details.push(flow.data.story.whyItHappened);
    }
    if (advisor) {
      details.push(`Priority: ${advisor.nextBestAction}`);
    }
    if (partialFailureNote) details.push(partialFailureNote);

    return {
      queryType: plan.category,
      status: sts?.status === "ready" || flow?.status === "ready" ? "CONFIRMED" : "INSUFFICIENT_INFORMATION",
      answer: advisor?.nextBestAction ?? flow?.data.story.whatHappened ?? "Check your upcoming bills and daily essentials first.",
      details,
    };
  }

  // 6. Focused single-tool responses (preserving exact existing contracts)
  if (plan.category === "safe_to_spend" && sts) {
    const d = sts.data;
    if (sts.status !== "ready" || d.safeToSpendPaise === null || d.confirmedCashPaise === null) {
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
      answer:
        d.dailyAllowancePaise !== null
          ? `You can spend ${formatINR(wholeRupeesPaise(d.dailyAllowancePaise))} today. Your Safe-to-Spend until money comes is ${formatINR(d.safeToSpendPaise)}.`
          : `Your Safe-to-Spend is ${formatINR(d.safeToSpendPaise)}${d.safeToSpendThisWeekPaise !== null ? ` (this week: ${formatINR(d.safeToSpendThisWeekPaise)})` : ""}.`,
      details: [
        `Confirmed cash: ${formatINR(d.confirmedCashPaise)}`,
        ...(d.dailyAllowancePaise !== null ? [`Daily allowance: ${formatINR(d.dailyAllowancePaise)}/day`] : []),
        ...d.explanation.slice(0, 3),
      ],
      confirmedBalanceRupees: formatINR(d.confirmedCashPaise),
    };
  }

  if (plan.category === "runway" && runway) {
    const d = runway.data;
    if (runway.status !== "ready" || d.confirmedBalancePaise === null) {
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

  if (plan.category === "commitments" && com) {
    const d = com.data;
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

  if (plan.category === "debt_overview" && debt) {
    const d = debt.data;
    return {
      queryType: "debt_overview",
      status: debt.status === "ready" ? "CONFIRMED" : "INSUFFICIENT_INFORMATION",
      answer: `You owe ${formatINR(d.youOweTotalPaise)}, and ${formatINR(d.totalReceivablesPaise)} is owed to you.`,
      details: [
        `Debt pressure: ${d.debtPressureLevel}`,
        "Receivables are kept separate and not counted as available cash.",
      ],
    };
  }

  if (plan.category === "wish_status" && wish) {
    const d = wish.data;
    return {
      queryType: "wish_status",
      status: wish.status === "ready" ? "CONFIRMED" : "NO_DATA",
      answer:
        d.goals.length === 0
          ? "You haven't created any WISH savings goals yet."
          : `You have ${d.activeCount} active WISH goal(s) with ${formatINR(d.totalSavedPaise)} saved across ${formatINR(d.totalTargetPaise)} target.`,
      details: [d.recommendationExplanation],
    };
  }

  // money_flow fallback
  if (flow) {
    const d = flow.data;
    return {
      queryType: "money_flow",
      status: flow.status === "ready" ? "CONFIRMED" : "INSUFFICIENT_INFORMATION",
      answer: d.story.whatHappened,
      details: [
        `Earned: ${formatINR(d.earnedIncomePaise)} · Work costs: ${formatINR(d.workExpensesPaise)} · Living: ${formatINR(d.livingExpensesPaise)}`,
        d.story.nextConsideration,
      ],
    };
  }

  return {
    queryType: plan.category,
    status: "INSUFFICIENT_INFORMATION",
    answer: "FLOVA could not gather enough verified data to answer that yet.",
    details: partialFailureNote ? [partialFailureNote] : [],
  };
}

/**
 * Reconstructs active allocation context from recent session turns without
 * persisting anything outside the ephemeral in-memory session.
 */
export function extractAllocationStateFromTurns(
  turns: AssistantTurn[],
  snapshot?: FinancialIntelligenceSnapshot | null
): AllocationPlannerContext | null {
  const prevAssistant = [...turns].reverse().find((t) => t.role === "assistant");
  if (
    prevAssistant?.queryType !== "money_allocation" &&
    prevAssistant?.queryType !== "money_allocation_followup"
  ) {
    return null;
  }

  // Find the most recent initial money_allocation user turn
  let startIdx = -1;
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.role === "user" && t.queryType === "money_allocation") {
      startIdx = i;
      break;
    }
  }

  let ctx: AllocationPlannerContext | null = null;
  if (startIdx === -1) {
    // If MAX_SESSION_TURNS trimmed the initial user turn, recover the active total from the earliest
    // allocation assistant turn still in the window.
    const firstAllocAssistantIdx = turns.findIndex(
      (t) =>
        t.role === "assistant" &&
        (t.queryType === "money_allocation" || t.queryType === "money_allocation_followup")
    );
    if (firstAllocAssistantIdx === -1) return null;
    const m = turns[firstAllocAssistantIdx].text
      .replace(/,/g, "")
      .match(/(?:for|plan for|out of)\s*₹\s*(\d+(?:\.\d{1,2})?)/i);
    if (!m) return null;
    const amt = Math.round(Number(m[1]) * 100);
    if (!Number.isFinite(amt) || amt <= 0) return null;
    ctx = {
      amountPaise: amt,
      moneySource: /confirmed cash/i.test(turns[firstAllocAssistantIdx].text)
        ? "existing_confirmed"
        : "hypothetical_incoming",
    };
    startIdx = firstAllocAssistantIdx + 1;
  }

  for (let i = startIdx; i < turns.length; i++) {
    const t = turns[i];
    if (t.role !== "user") continue;
    const plan = planFinancialQuery({
      text: t.text,
      previousQueryType: i === startIdx ? null : "money_allocation",
      allocationContext: ctx,
    });
    if (!plan) continue;
    const allocCall = plan.calls.find((c) => c.tool === "get_money_allocation");
    if (allocCall) {
      const a = allocCall.args as Record<string, unknown>;
      ctx = {
        amountPaise: a.amountPaise as number,
        moneySource: a.moneySource as AllocationPlannerContext["moneySource"],
        isPendingPayout: a.isPendingPayout === true,
        isBorrowedMoney: a.isBorrowedMoney === true,
        extraExpensePaise: typeof a.extraExpensePaise === "number" ? a.extraExpensePaise : undefined,
        extraExpenseLabel: typeof a.extraExpenseLabel === "string" ? a.extraExpenseLabel : undefined,
        customOverridesPaise: a.customOverridesPaise as AllocationPlannerContext["customOverridesPaise"],
      };
      if (snapshot && ctx.moneySource && ctx.amountPaise > 0) {
        const simAlloc = allocateIncomingMoney(ctx.amountPaise, snapshot, {
          moneySource: ctx.moneySource,
          isPendingPayout: ctx.isPendingPayout,
          isBorrowedMoney: ctx.isBorrowedMoney,
          extraExpensePaise: ctx.extraExpensePaise,
          extraExpenseLabel: ctx.extraExpenseLabel,
          customOverridesPaise: ctx.customOverridesPaise,
        });
        if (simAlloc.status === "allocated") {
          ctx.currentBucketsPaise = {
            essentials: simAlloc.buckets.essentials.amountPaise,
            upcoming_commitments: simAlloc.buckets.upcoming_commitments.amountPaise,
            debt_repayment: simAlloc.buckets.debt_repayment.amountPaise,
            low_income_reserve: simAlloc.buckets.low_income_reserve.amountPaise,
            flexible_money: simAlloc.buckets.flexible_money.amountPaise,
          };
        }
      }
    }
  }
  return ctx;
}

/**
 * Resolves natural-language financial questions and follow-up turns deterministically
 * using Phase 8.4 multi-tool planning and grounded synthesis.
 */
export function resolveConversationalQuery(params: {
  text: string;
  turns: AssistantTurn[];
  userId: string | null;
  snapshot: FinancialIntelligenceSnapshot | null;
  runwayInput: RunwayInput | null;
  processedRunway: ProcessedRunway | null;
  transactions?: Transaction[];
  queryTypeHint?: string | null;
  scenarioParams?: {
    income_change_percent?: number | null;
    payout_delay_days?: number | null;
    one_time_expense_rupees?: number | null;
    one_time_income_rupees?: number | null;
  } | null;
}): QueryResolutionResult | null {
  const prevAssistant = [...params.turns].reverse().find((t) => t.role === "assistant");
  const allocationContext = extractAllocationStateFromTurns(params.turns, params.snapshot);
  const plan = planFinancialQuery({
    text: params.text,
    previousQueryType: prevAssistant?.queryType ?? null,
    queryTypeHint: params.queryTypeHint ?? null,
    allocationContext,
    scenarioParams: params.scenarioParams ?? null,
  });

  if (!plan) return null;

  const ctx = {
    userId: params.userId ?? "local-session",
    snapshot: params.snapshot,
    runwayInput: params.runwayInput,
    transactions: params.transactions,
  };

  const exec = runCompoundFinancialQuery(plan, ctx);
  return synthesizeCompoundAnswer(plan, exec);
}

// =====================================================================
// FLOVA 2.0 | Phase 7B: Typed Conversation State Machine Transitions
// =====================================================================

const LANGUAGE_PATTERNS: Array<{ code: string; re: RegExp }> = [
  { code: "hinglish", re: /\b(hinglish)\b/i },
  { code: "kn", re: /\b(kannada)\b|ಕನ್ನಡ/i },
  { code: "hi", re: /\b(hindi)\b|हिंदी|हिन्दी/i },
  { code: "ta", re: /\b(tamil)\b|தமிழ்/i },
  { code: "te", re: /\b(telugu)\b|తెలుగు/i },
  { code: "mr", re: /\b(marathi)\b|मराठी/i },
  { code: "ml", re: /\b(malayalam)\b|മലയാളം/i },
  { code: "gu", re: /\b(gujarati)\b|ગુજરાતી/i },
  { code: "pa", re: /\b(punjabi)\b|ਪੰਜਾਬੀ/i },
  { code: "en", re: /\b(english)\b/i },
];

const CANCEL_RE =
  /^\s*(?:cancel(?:\s+that|\s+it)?|never\s*mind|discard|forget\s+it|stop|abort|don'?t\s+save|छोड़ो|रद्द(?:\s+करो)?|ಬೇಡ|ರದ್ದು(?:\s+ಮಾಡಿ)?|వద్దు|వేண்டாம்|വേണ്ട)\s*[.!?]*\s*$/i;

// English hedges and "no" words. \b only works around English letters.
const HEDGE_OR_NEGATION_LATIN_RE =
  /\b(no|not|don'?t|do\s+not|never|cancel|discard|maybe|might|perhaps|think|guess|later|wait|hold|check|change|edit|instead|actually|nahi|nahin|mat)\b/i;
// "No" words in Indian scripts, as whole words (\b does not work around these letters, so
// "मत सेव करो" (don't save) used to pass as a yes).
const NEGATION_INDIC_WORD_RE =
  /(?<![\p{L}\p{M}])(?:नहीं|नही|मत|नको|नाही|వద్దు|కాదు|வேண்டாம்|வேணாம்|இல்லை|ഇല്ല|નહીં|ના|ਨਹੀਂ|ਨਾ|ਮਤ)(?![\p{L}\p{M}])/u;
// Kannada and Malayalam add "don't" as a word ending ("ಮಾಡಬೇಡ", "വേണ്ടെങ്കിൽ"), so these match inside words.
const NEGATION_INDIC_PART_RE = /ಬೇಡ|ಇಲ್ಲ|വേണ്ട/u;

function hasHedgeOrNegation(text: string): boolean {
  return HEDGE_OR_NEGATION_LATIN_RE.test(text) || NEGATION_INDIC_WORD_RE.test(text) || NEGATION_INDIC_PART_RE.test(text);
}

const EXPLICIT_CONFIRM_RE =
  /(?:\b(?:confirm(?:\s+(?:and|&)\s+save)?|save(?:\s+(?:it|this(?:\s+transaction)?|the\s+transaction))?|proceed)\b|हाँ|सेव\s*करो|ಹೌದು|ಸೇವ್\s*ಮಾಡಿ|అవును|ஆம்|അതെ)/i;

// A real spoken "yes" is short ("Yes, save it", "Confirm and save", "ಹೌದು"). FLOVA's own prompts are
// longer and tell the user what to say, so a microphone that hears FLOVA must never count as a yes.
const CONFIRM_MAX_WORDS = 6;
const ASSISTANT_INSTRUCTION_RE =
  /\b(say|tap|press|ready to|confirm to save|details completed|or cancel|to discard)\b|बोलें|कहें|ಹೇಳಿ|ಒತ್ತಿ|చెప్పండి|சொல்லுங்கள்/i;

export function isExplicitConfirmationUtterance(utterance: string): boolean {
  const trimmed = utterance.trim();
  if (!trimmed || hasHedgeOrNegation(trimmed)) return false;
  if (trimmed.split(/\s+/).filter(Boolean).length > CONFIRM_MAX_WORDS) return false;
  if (ASSISTANT_INSTRUCTION_RE.test(trimmed)) return false;
  return EXPLICIT_CONFIRM_RE.test(trimmed);
}

function computeMissingFields(draft: TxDraft): Array<"amount" | "expenseType"> {
  const missing: Array<"amount" | "expenseType"> = [];
  const amt = Number(draft.amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    missing.push("amount");
  }
  if (draft.type === "expense" && draft.expenseType !== "living" && draft.expenseType !== "work") {
    missing.push("expenseType");
  }
  return missing;
}

function buildClarifyPrompt(missing: Array<"amount" | "expenseType">): string {
  if (missing.includes("amount") && missing.includes("expenseType")) {
    return "Please share the amount in rupees and whether it is a living or work expense.";
  }
  if (missing.includes("amount")) {
    return "What was the amount in rupees?";
  }
  return "Was this a living cost (food/home) or a work cost (fuel/tools)?";
}

/**
 * Stages a pending transaction draft into the state machine without writing to the database.
 */
export function stagePendingTransaction(
  state: AssistantSessionState,
  candidateId: string,
  draft: TxDraft,
  now: number = Date.now()
): AssistantSessionState {
  const missingFields = computeMissingFields(draft);
  const prompt = missingFields.length
    ? buildClarifyPrompt(missingFields)
    : `Ready to save ${draft.type} of ₹${draft.amount}. Confirm to save.`;
  const pendingAction: PendingAction = {
    kind: "transaction",
    candidateId,
    draft: { ...draft },
    missingFields,
    prompt,
    createdAt: now,
    committed: false,
  };
  return {
    ...state,
    pending_action: pendingAction,
    pendingClarification:
      missingFields.length > 0
        ? {
            intent: "transaction",
            candidateId,
            draft: { ...draft },
            missingFields,
            prompt,
            createdAt: now,
          }
        : null,
    missing_fields: missingFields,
    confirmation_status: missingFields.length > 0 ? "clarifying" : "awaiting_confirmation",
    lastActiveAt: now,
  };
}

/**
 * Detects an explicit user language switch request ("Tell me in Kannada", etc.).
 */
export function detectLanguageSwitch(utterance: string): string | null {
  const trimmed = utterance.trim();
  if (!trimmed) return null;
  if (!/\b(in|to|speak|tell|reply|switch|language)\b|ಕನ್ನಡ|हिंदी|हिन्दी|தமிழ்|తెలుగు|اردو|मराठी|বাংলা|മലയാളം|ગુજરાતી/i.test(trimmed)) {
    return null;
  }
  for (const { code, re } of LANGUAGE_PATTERNS) {
    if (re.test(trimmed)) return code;
  }
  return null;
}

/**
 * Updates preferred_language while preserving turns, pending_action, and last_tool_result.
 */
export function applyLanguageContinuity(
  state: AssistantSessionState,
  utterance: string,
  now: number = Date.now()
): { state: AssistantSessionState; switchedTo: string | null } {
  const switchedTo = detectLanguageSwitch(utterance);
  if (!switchedTo) return { state, switchedTo: null };
  return {
    state: {
      ...state,
      language: switchedTo,
      preferred_language: switchedTo,
      lastActiveAt: now,
    },
    switchedTo,
  };
}

/**
 * Clarify transition: resolves missing amount or expenseType without guessing.
 */
export function applyClarifyTransition(
  state: AssistantSessionState,
  reply: string,
  now: number = Date.now()
): { state: AssistantSessionState; status: "resolved" | "still_missing" | "new_intent" | "no_pending" } {
  if (!state.pending_action) {
    return { state, status: "no_pending" };
  }
  const pending: PendingClarification = state.pendingClarification ?? {
    intent: "transaction",
    candidateId: state.pending_action.candidateId,
    draft: state.pending_action.draft,
    missingFields: state.pending_action.missingFields,
    prompt: state.pending_action.prompt,
    createdAt: state.pending_action.createdAt,
  };
  const res = resolveClarificationReply(pending, reply);
  if (res.status === "new_intent") {
    return { state, status: "new_intent" };
  }
  if (res.status === "still_missing") {
    const next = stagePendingTransaction(state, pending.candidateId, res.draft, now);
    return { state: next, status: "still_missing" };
  }
  const next = stagePendingTransaction(state, res.candidateId, res.draft, now);
  return { state: next, status: "resolved" };
}

/**
 * Correct transition: updates only the corrected field(s) on the pending draft; never writes to DB.
 */
export function applyCorrectionTransition(
  state: AssistantSessionState,
  utterance: string,
  now: number = Date.now()
): { state: AssistantSessionState; updatedFields: Array<"amount" | "expenseType"> } {
  if (!state.pending_action || state.pending_action.committed) {
    return { state, updatedFields: [] };
  }
  const draft = { ...state.pending_action.draft };
  const updatedFields: Array<"amount" | "expenseType"> = [];

  const normalized = normalizeIndicDigits(utterance).replace(/,/g, "");
  const amtMatch = normalized.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)/i);
  if (amtMatch) {
    const val = Number(amtMatch[1]);
    if (Number.isFinite(val) && val > 0) {
      draft.amount = String(val);
      updatedFields.push("amount");
    }
  }

  const isLiving = LIVING_REPLY_RE.test(utterance);
  const isWork = WORK_REPLY_RE.test(utterance);
  if (draft.type === "expense") {
    if (isLiving && !isWork) {
      draft.expenseType = "living";
      updatedFields.push("expenseType");
    } else if (isWork && !isLiving) {
      draft.expenseType = "work";
      updatedFields.push("expenseType");
    }
  }

  if (updatedFields.length === 0) {
    return { state, updatedFields: [] };
  }

  return {
    state: stagePendingTransaction(state, state.pending_action.candidateId, draft, now),
    updatedFields,
  };
}

/**
 * Cancel transition: clears pending action and returns to idle with zero DB writes.
 */
export function applyCancelTransition(
  state: AssistantSessionState,
  utterance?: string,
  now: number = Date.now()
): { state: AssistantSessionState; cancelled: boolean } {
  if (utterance !== undefined && !CANCEL_RE.test(utterance)) {
    return { state, cancelled: false };
  }
  return {
    state: {
      ...state,
      pendingClarification: null,
      pending_action: null,
      missing_fields: [],
      confirmation_status: "cancelled",
      lastActiveAt: now,
    },
    cancelled: true,
  };
}

export interface ConfirmTransitionResult<T = unknown> {
  state: AssistantSessionState;
  status:
    | "confirmed"
    | "rejected_ambiguous"
    | "rejected_incomplete"
    | "rejected_duplicate"
    | "rejected_no_pending"
    | "rejected_expired"
    | "persist_failed";
  result?: T;
  error?: string;
}

/**
 * Confirm transition: requires explicit user approval, validates draft, prevents duplicates,
 * and delegates persistence to the injected confirmation handler (confirmCandidateTransaction).
 */
export async function applyConfirmTransition<T = unknown>(
  state: AssistantSessionState,
  utterance: string,
  confirmFn: (candidate: VoiceTransactionCandidate) => Promise<T>,
  now: number = Date.now()
): Promise<ConfirmTransitionResult<T>> {
  if (!state.userId || now - state.lastActiveAt > SESSION_IDLE_MS) {
    return {
      state: createEmptySession(state.userId, state.preferred_language, now),
      status: "rejected_expired",
      error: "Session expired or unauthenticated.",
    };
  }
  if (!state.pending_action) {
    return { state, status: "rejected_no_pending", error: "No pending action to confirm." };
  }
  if (
    state.pending_action.committed ||
    state.committedCandidateIds.includes(state.pending_action.candidateId)
  ) {
    return {
      state,
      status: "rejected_duplicate",
      error: "This transaction has already been saved.",
    };
  }
  if (!isExplicitConfirmationUtterance(utterance)) {
    return {
      state,
      status: "rejected_ambiguous",
      error: "Confirmation must be explicit (for example, 'Yes, save it').",
    };
  }

  const missing = computeMissingFields(state.pending_action.draft);
  if (missing.length > 0) {
    return {
      state: stagePendingTransaction(state, state.pending_action.candidateId, state.pending_action.draft, now),
      status: "rejected_incomplete",
      error: buildClarifyPrompt(missing),
    };
  }

  const d = state.pending_action.draft;
  const candidateId = state.pending_action.candidateId;
  const amountPaise = toPaise(d.amount);
  const candidate: VoiceTransactionCandidate = {
    id: candidateId,
    candidate_id: candidateId,
    transcript: d.note ?? "",
    amountPaise,
    amount_paise: amountPaise,
    amount_rupees: d.amount,
    type: d.type,
    expenseType: d.type === "expense" ? (d.expenseType as ExpenseType) : null,
    expense_type: d.type === "expense" ? (d.expenseType as ExpenseType) : null,
    ownership: d.ownership ?? "mine",
    category: d.category || null,
    date: d.date || null,
    description: d.note || null,
    confidence: 1,
    needsReview: false,
    missingFields: [],
  };

  try {
    const result = await confirmFn(candidate);
    const nextState: AssistantSessionState = {
      ...state,
      pendingClarification: null,
      pending_action: null,
      missing_fields: [],
      confirmation_status: "confirmed",
      committedCandidateIds: [...state.committedCandidateIds, candidateId],
      lastActiveAt: now,
    };
    return { state: nextState, status: "confirmed", result };
  } catch (err) {
    return {
      state,
      status: "persist_failed",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
