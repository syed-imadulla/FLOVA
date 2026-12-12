// =====================================================================
// FLOVA 2.0 | Phase 6A: Deterministic Financial Read-Tool Layer
// Pure, provider-agnostic, strictly read-only allowlisted tools backed by
// existing TypeScript financial engines. Never mutates DB or substitutes 0
// for missing data.
// =====================================================================

import { buildNextWeekOutlook, buildSafetyMoneyPlan } from "../stability/safetyPlan";
import { summarizeLoan } from "../owed/loanSummary";
import type { AdvisorBriefing } from "../app/financialAdvisor";
import type { FinancialIntelligenceSnapshot } from "../app/financialIntelligence";
import { deriveProtectionHorizon } from "../engine/adaptiveBuffer";
import { composeFinancialIntelligence } from "../app/financialIntelligence";
import type { UpcomingExpenseAssessment } from "../app/upcomingExpenseIntelligence";
import {
  allocateIncomingMoney,
  type AllocationBucketKey,
  type AllocationMoneySource,
  type MoneyAllocationOptions,
  type MoneyAllocationResult,
} from "../app/moneyAllocation";
import { todayLocalISO } from "../data/dates";
import {
  analyzeCashShortage,
  analyzeMoneyFlowIntelligence,
  calculateGroupCashAndBalances,
  calculatePeerDebtSummary,
  recommendAffordableSavings,
  simulateScenario,
  type ScenarioParameters,
} from "../engine";
import { formatINR, toPaise } from "../lib/money";
import { processRunwayFeed } from "../runway/adapter";
import { monthDebtProgress } from "../stability/debtProgress";
import {
  analyzeWeekPattern,
  findSlowWeekPot,
  sumKeptThisWeekPaise,
  type StabilityTx,
} from "../stability/weekPattern";
import type {
  Commitment,
  DebtSettlement,
  GroupExpenseSplit,
  LoanWithKisht,
  ISODate,
  Paise,
  PeerDebt,
  RunwayInput,
  Transaction,
  WishGoal,
} from "../types/contracts";

export const FINANCIAL_TOOL_NAMES = [
  "get_safe_to_spend",
  "get_runway_outlook",
  "get_money_flow_summary",
  "get_commitments_status",
  "get_debt_overview",
  "get_wish_status",
  "get_slow_week_status",
  "run_what_if_scenario",
  "get_money_allocation",
] as const;

export type FinancialToolName = (typeof FINANCIAL_TOOL_NAMES)[number];

export interface FinancialToolContext {
  userId?: string | null;
  snapshot: FinancialIntelligenceSnapshot | null;
  runwayInput: RunwayInput | null;
  transactions?: Transaction[];
  commitments?: Commitment[];
  wishGoals?: WishGoal[];
  peerDebts?: PeerDebt[];
  debtSettlements?: DebtSettlement[];
  groupSplits?: GroupExpenseSplit[];
  loans?: LoanWithKisht[];
  todayISO?: ISODate;
}

export type ToolStatus = "ready" | "insufficient_data" | "unavailable";

export interface FinancialToolSuccess<T = unknown> {
  ok: true;
  tool: FinancialToolName;
  status: ToolStatus;
  asOfDate: ISODate;
  unit: "paise";
  readOnly: true;
  data: T;
  summary: string;
}

export interface FinancialToolFailure {
  ok: false;
  tool: string;
  errorCode: "UNKNOWN_TOOL" | "INVALID_ARGUMENTS" | "UNAUTHENTICATED";
  error: string;
}

export type FinancialToolResponse<T = unknown> = FinancialToolSuccess<T> | FinancialToolFailure;

export interface SafeToSpendToolData {
  confirmedCashPaise: Paise | null;
  safeToSpendPaise: Paise | null;
  safeToSpendThisWeekPaise: Paise | null;
  dailyAllowancePaise: Paise | null;
  sustainableCapitalPaise: Paise | null;
  safetyCushionPaise: Paise;
  upcomingCommitmentsUntilIncomePaise: Paise;
  overdueObligationsPaise: Paise;
  nextExpectedIncomeDate: ISODate | null;
  explanation: string[];
  missingInputs: string[];
}

export interface RunwayOutlookToolData {
  horizonDays: number;
  runwayStatus: string;
  confirmedBalancePaise: Paise | null;
  runwayDays: number | null;
  firstShortfallDate: ISODate | null;
  firstBufferShortfallDate: ISODate | null;
  expectedPayoutsPaise: Paise;
  expectedPayoutsCount: number;
  hasConfirmedShortage: boolean;
  additionalMoneyNeededPaise: Paise;
  missingInputs: string[];
}

export interface MoneyFlowToolData {
  earnedIncomePaise: Paise;
  nonEarnedInflowsPaise: Paise;
  workExpensesPaise: Paise;
  livingExpensesPaise: Paise;
  netCashFlowPaise: Paise;
  workCostRatioPercent: number | null;
  transactionCount: number;
  story: {
    whatHappened: string;
    whyItHappened: string;
    stabilityImpact: string;
    nextConsideration: string;
  };
}

export interface CommitmentsStatusToolData {
  upcomingCount: number;
  upcomingTotalPaise: Paise;
  overdueCount: number;
  overdueTotalPaise: Paise;
  paidCount: number;
  upcomingUntilIncomePaise: Paise;
  upcomingMonthPaise: Paise;
  nextDue: Array<{ id: string; title: string; amountPaise: Paise; dueDate: ISODate; isOverdue: boolean }>;
}

export interface DebtOverviewToolData {
  youOweTotalPaise: Paise;
  peerDebtLiabilityPaise: Paise;
  groupLiabilityPaise: Paise;
  totalReceivablesPaise: Paise;
  owedToYouTotalPaise: Paise;
  receivableBreakdownAvailable: boolean;
  peerReceivablePaise: Paise | null;
  groupReceivablePaise: Paise | null;
  overdueDebtCount: number;
  overdueDebtPaise: Paise;
  debtPressureLevel: "none" | "low" | "moderate" | "high";
  recommendedDailySetAsidePaise: Paise;
  /** Kisht still to pay on active loans (included in youOweTotalPaise). */
  loansLeftPaise: Paise;
  activeLoanCount: number;
  nextKishtPaise: Paise;
  nextKishtDue: ISODate | null;
  /** Interest still inside the kisht left, for loans whose amount borrowed is known (else 0). */
  loansInterestLeftPaise: Paise;
}

export interface WishStatusToolData {
  activeCount: number;
  pausedCount: number;
  completedCount: number;
  totalTargetPaise: Paise;
  totalSavedPaise: Paise;
  explicitlyReservedPaise: Paise;
  canAffordToSave: boolean;
  recommendedWeeklyPaise: Paise;
  recommendationExplanation: string;
  goals: Array<{
    id: string;
    title: string;
    status: string;
    savedPaise: Paise;
    targetPaise: Paise;
    remainingPaise: Paise;
    percentCompleted: number;
    /** Date the user wants the money by (null when no date was set, e.g. an emergency pot). */
    targetDate: ISODate | null;
    daysRemaining: number | null;
    /** Exact paise needed per day to reach the target by the date (from the WISH engine). */
    requiredDailyPaise: Paise | null;
    achievableByTargetDate: boolean | null;
  }>;
}

export interface WhatIfScenarioToolData {
  isHypothetical: true;
  baselineClosingBalancePaise: Paise;
  simulatedClosingBalancePaise: Paise;
  deltaClosingBalancePaise: Paise;
  baselineRunwayDays: number;
  simulatedRunwayDays: number;
  runwayDaysDelta: number;
  simulatedFirstShortfallDate: ISODate | null;
  explanation: string;
}

export type MoneyAllocationToolData = MoneyAllocationResult;

export interface SlowWeekStatusToolData {
  status: "learning" | "ready";
  /** Safety money goal rounded to ₹50 (null when daily costs are unknown). */
  safetyGoalPaise?: Paise | null;
  /** Safety goal in days of usual spending. */
  safetyGoalDays?: number | null;
  /** Suggested amount to keep on each day with earnings, and weeks to reach the goal. */
  keepPerEarningDayPaise?: Paise | null;
  weeksToSafetyGoal?: number | null;
  /** Completed weeks learned so far, of those needed for "next week". */
  weeksLearned?: number;
  weeksNeeded?: number;
  /** Still to keep from this week to cover a slow week's gap (ready only). */
  keepForSlowWeekPaise?: Paise | null;
  /** A week of usual costs (null when unknown). */
  weeklyCostsPaise?: Paise | null;
  savedPaise: Paise;
  coverDays: number;
  targetPaise: Paise;
  percentReached: number;
  normalWeekPaise: Paise;
  thisWeekEarnedPaise: Paise;
  goodWeek: boolean;
  leanWeek: boolean;
  debtNetChangePaise: number;
  /** Still to give: udhaar you took plus your open group shares (same total as Home and the hub). */
  debtOwedNowPaise: Paise;
  /** Taken and given back this calendar month (Asia/Kolkata). */
  debtBorrowedPaise?: Paise;
  debtRepaidPaise?: Paise;
  /** Phase 4: a typical slow week's earnings (0 while learning). */
  slowWeekEarnedPaise?: Paise;
  swingLevel?: "steady" | "swings" | "swings_a_lot";
  /** Days of costs protected when no payout date is known. */
  protectionDays?: number;
}

/** " This month you took ₹X and gave back ₹Y. Still to give: ₹Z." — same words as the slow-week card. */
function slowWeekDebtSentence(d: SlowWeekStatusToolData, lang: "en" | "hi"): string {
  const took = d.debtBorrowedPaise ?? 0;
  const gave = d.debtRepaidPaise ?? 0;
  const owed = d.debtOwedNowPaise;
  if (lang === "hi") {
    const month = took > 0 || gave > 0 ? ` इस महीने ${formatINR(took)} लिया, ${formatINR(gave)} लौटाया।` : "";
    const left = owed > 0 ? ` देना है: ${formatINR(owed)}।` : took > 0 || gave > 0 ? " किसी को कुछ लौटाना नहीं।" : "";
    return month + left;
  }
  const month = took > 0 || gave > 0 ? ` This month you took ${formatINR(took)} and gave back ${formatINR(gave)}.` : "";
  const left = owed > 0 ? ` Still to give: ${formatINR(owed)}.` : took > 0 || gave > 0 ? " Nothing left to give back." : "";
  return month + left;
}

export function formatSlowWeekAnswer(
  d: SlowWeekStatusToolData,
  lang: "en" | "hi" = "en"
): string {
  if (d.status === "learning") {
    return lang === "hi"
      ? "मैं अभी आपका सामान्य हफ्ता सीख रहा हूँ — 3 हफ्ते तक काम की कमाई दर्ज करते रहें।"
      : "I'm still learning your normal week — keep adding your work for 3 weeks.";
  }

  if (lang === "hi") {
    const debtPart = slowWeekDebtSentence(d, "hi");
    const swingPart =
      d.slowWeekEarnedPaise !== undefined && d.normalWeekPaise > 0
        ? ` आम हफ्ता ${formatINR(d.normalWeekPaise)}, धीमा हफ्ता करीब ${formatINR(d.slowWeekEarnedPaise)} — लक्ष्य ${formatINR(d.targetPaise)}।`
        : "";
    return `आपके पास धीमे हफ्ते का ${formatINR(d.savedPaise)} पैसा है — यह आपके खर्च के ${d.coverDays} दिन चलाता है (लक्ष्य का ${d.percentReached}%)।${swingPart}${debtPart}`;
  }

  const debtPart = slowWeekDebtSentence(d, "en");
  const swingPart =
    d.slowWeekEarnedPaise !== undefined && d.normalWeekPaise > 0
      ? ` A normal week earns ${formatINR(d.normalWeekPaise)}, a slow week about ${formatINR(d.slowWeekEarnedPaise)}, so your goal is ${formatINR(d.targetPaise)}.`
      : "";
  return `You have ${formatINR(d.savedPaise)} slow-week money — covers ${d.coverDays} days of your costs (${d.percentReached}% of your goal).${swingPart}${debtPart}`;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function validateNoArgs(rawArgs: unknown): string | null {
  if (rawArgs === undefined || rawArgs === null) return null;
  if (!isPlainObject(rawArgs)) return "Arguments must be a plain object.";
  return null;
}

function isToolName(name: string): name is FinancialToolName {
  return (FINANCIAL_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * Allowlisted, strictly read-only deterministic financial tool dispatcher.
 * Never mutates database state or calls an LLM.
 */
export function executeFinancialTool(
  toolName: string,
  rawArgs: unknown,
  ctx: FinancialToolContext
): FinancialToolResponse {
  if (typeof toolName !== "string" || !isToolName(toolName)) {
    return {
      ok: false,
      tool: String(toolName),
      errorCode: "UNKNOWN_TOOL",
      error: `Unknown or disallowed financial tool "${String(toolName)}".`,
    };
  }

  if (ctx.userId === null || ctx.userId === "") {
    return {
      ok: false,
      tool: toolName,
      errorCode: "UNAUTHENTICATED",
      error: "Authenticated user context is required for financial tools.",
    };
  }

  const today = ctx.todayISO ?? ctx.snapshot?.todayISO ?? todayLocalISO();

  switch (toolName) {
    case "get_safe_to_spend": {
      const argErr = validateNoArgs(rawArgs);
      if (argErr) return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: argErr };

      const s = ctx.snapshot;
      if (!s || s.confirmedCashPaise === null || s.safeToSpendPaise === null) {
        return {
          ok: true,
          tool: toolName,
          status: s ? "insufficient_data" : "unavailable",
          asOfDate: today,
          unit: "paise",
          readOnly: true,
          data: {
            confirmedCashPaise: s?.confirmedCashPaise ?? null,
            safeToSpendPaise: null,
            safeToSpendThisWeekPaise: null,
            dailyAllowancePaise: null,
            sustainableCapitalPaise: s?.sustainableCapitalPaise ?? null,
            safetyCushionPaise: s?.safetyCushionPaise ?? 0,
            upcomingCommitmentsUntilIncomePaise: s?.obligations.upcomingCommitmentsUntilIncomePaise ?? 0,
            overdueObligationsPaise: s?.obligations.overdueCommitmentsPaise ?? 0,
            nextExpectedIncomeDate: null,
            explanation: [],
            missingInputs: s?.missingInputs ?? ["Confirmed balance check-in"],
          } satisfies SafeToSpendToolData,
          summary: "Confirmed balance is required before Safe-to-Spend can be calculated.",
        };
      }

      return {
        ok: true,
        tool: toolName,
        status: "ready",
        asOfDate: today,
        unit: "paise",
        readOnly: true,
        data: {
          confirmedCashPaise: s.confirmedCashPaise,
          safeToSpendPaise: s.safeToSpendPaise,
          safeToSpendThisWeekPaise: s.safeToSpendThisWeekPaise,
          dailyAllowancePaise: s.dailySpendingAllowancePaise,
          sustainableCapitalPaise: s.sustainableCapitalPaise,
          safetyCushionPaise: s.safetyCushionPaise,
          upcomingCommitmentsUntilIncomePaise: s.obligations.upcomingCommitmentsUntilIncomePaise,
          overdueObligationsPaise: s.obligations.overdueCommitmentsPaise,
          nextExpectedIncomeDate: s.safeToSpend?.nextExpectedIncomeDate ?? null,
          explanation: s.safeToSpend?.explanation ?? [],
          missingInputs: s.missingInputs,
        } satisfies SafeToSpendToolData,
        summary: `Safe-to-Spend is ${s.safeToSpendPaise} paise from ${s.confirmedCashPaise} paise confirmed cash.`,
      };
    }

    case "get_runway_outlook": {
      if (rawArgs !== undefined && rawArgs !== null && !isPlainObject(rawArgs)) {
        return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: "Arguments must be a plain object." };
      }
      const argsObj = (rawArgs ?? {}) as Record<string, unknown>;
      let horizonDays = 7;
      if (argsObj.horizonDays !== undefined) {
        if (typeof argsObj.horizonDays !== "number" || !Number.isInteger(argsObj.horizonDays) || argsObj.horizonDays < 1 || argsObj.horizonDays > 30) {
          return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: "horizonDays must be an integer between 1 and 30." };
        }
        horizonDays = argsObj.horizonDays;
      }

      if (!ctx.runwayInput && !ctx.snapshot) {
        return {
          ok: true,
          tool: toolName,
          status: "unavailable",
          asOfDate: today,
          unit: "paise",
          readOnly: true,
          data: {
            horizonDays,
            runwayStatus: "INSUFFICIENT_DATA",
            confirmedBalancePaise: null,
            runwayDays: null,
            firstShortfallDate: null,
            firstBufferShortfallDate: null,
            expectedPayoutsPaise: 0,
            expectedPayoutsCount: 0,
            hasConfirmedShortage: false,
            additionalMoneyNeededPaise: 0,
            missingInputs: ["Balance check-in", "Daily spending estimates"],
          } satisfies RunwayOutlookToolData,
          summary: "Runway outlook requires a confirmed balance check-in and daily spending estimates.",
        };
      }

      const runway =
        ctx.runwayInput && horizonDays !== 7
          ? processRunwayFeed(ctx.runwayInput, { horizonDays, startDate: today })
          : ctx.snapshot?.runway ?? processRunwayFeed(ctx.runwayInput, { horizonDays, startDate: today });

      const expectedPayoutsPaise = runway.expectedPayouts.reduce((sum, p) => sum + p.expected, 0);
      const shortage = analyzeCashShortage({
        runway,
        commitments: ctx.runwayInput?.commitments ?? [],
        peerDebts: ctx.runwayInput?.peerDebts,
      });

      const isProjected = runway.status === "PROJECTED";
      return {
        ok: true,
        tool: toolName,
        status: isProjected ? "ready" : "insufficient_data",
        asOfDate: today,
        unit: "paise",
        readOnly: true,
        data: {
          horizonDays,
          runwayStatus: runway.status,
          confirmedBalancePaise: runway.confirmedBalancePaise,
          runwayDays: runway.runwayDays,
          firstShortfallDate: runway.firstShortfallDate,
          firstBufferShortfallDate: runway.firstBufferShortfallDate ?? null,
          expectedPayoutsPaise,
          expectedPayoutsCount: runway.expectedPayouts.length,
          hasConfirmedShortage: shortage.hasConfirmedShortage,
          additionalMoneyNeededPaise: shortage.additionalMoneyNeededPaise,
          missingInputs: runway.missingInputs,
        } satisfies RunwayOutlookToolData,
        summary: isProjected
          ? runway.firstShortfallDate
            ? `Projected shortfall on ${runway.firstShortfallDate}; ${expectedPayoutsPaise} paise in expected payouts kept separate.`
            : `Covered for ${horizonDays} days; ${expectedPayoutsPaise} paise in expected payouts kept separate.`
          : `Runway projection needs: ${runway.missingInputs.join(", ") || "more data"}.`,
      };
    }

    case "get_money_flow_summary": {
      const argErr = validateNoArgs(rawArgs);
      if (argErr) return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: argErr };

      const hasExplicitTxs = ctx.transactions !== undefined;
      const txs = ctx.transactions ?? [];
      const flow =
        !hasExplicitTxs && ctx.snapshot?.moneyFlow
          ? ctx.snapshot.moneyFlow
          : analyzeMoneyFlowIntelligence({
              transactions: txs,
              runwayInput: ctx.runwayInput,
              todayISO: today,
              wishReport: ctx.snapshot?.wishReport,
            });
      const hasData = hasExplicitTxs
        ? txs.length > 0
        : Boolean(
            ctx.snapshot?.moneyFlow &&
              (!ctx.snapshot.moneyFlow.earnings.isIncompleteHistory ||
                ctx.snapshot.moneyFlow.flow.grossEarnedPaise > 0 ||
                ctx.snapshot.moneyFlow.flow.workExpensePaise > 0 ||
                ctx.snapshot.moneyFlow.flow.personalExpensePaise > 0 ||
                ctx.snapshot.moneyFlow.flow.nonEarnedInflowPaise > 0)
          );

      return {
        ok: true,
        tool: toolName,
        status: hasData ? "ready" : "insufficient_data",
        asOfDate: today,
        unit: "paise",
        readOnly: true,
        data: {
          earnedIncomePaise: flow.earnings.grossEarnedPaise,
          nonEarnedInflowsPaise: flow.spending.nonEarnedInflowPaise,
          workExpensesPaise: flow.earnings.workExpensePaise,
          livingExpensesPaise: flow.spending.livingPaise,
          netCashFlowPaise: flow.earnings.netEarningsPaise - flow.spending.livingPaise,
          workCostRatioPercent: flow.earnings.workCostRatioPercent,
          transactionCount: hasExplicitTxs
            ? txs.length
            : flow.spending.topCategories.reduce((sum, c) => sum + c.transactionCount, 0) +
              flow.earnings.activeEarningDays,
          story: flow.story,
        } satisfies MoneyFlowToolData,
        summary: flow.story.whatHappened,
      };
    }

    case "get_commitments_status": {
      const argErr = validateNoArgs(rawArgs);
      if (argErr) return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: argErr };

      const s = ctx.snapshot;
      const rawCommitments = ctx.commitments ?? [];
      const upcomingFromRaw = rawCommitments.filter((c) => c.status === "upcoming");
      const paidCount = rawCommitments.filter((c) => c.status === "paid").length;

      const upcomingList =
        upcomingFromRaw.length > 0
          ? upcomingFromRaw.map((c) => ({
              id: c.id,
              title: c.title,
              amountPaise: toPaise(c.amount),
              dueDate: c.due_date,
              isOverdue: c.due_date < today,
            }))
          : (s?.runway.upcomingCommitments ?? []).map((c) => ({
              id: c.id,
              title: c.title,
              amountPaise: c.amount,
              dueDate: c.dueDate,
              isOverdue: c.dueDate < today,
            }));

      const overdueItems = upcomingList.filter((c) => c.isOverdue);
      const upcomingTotalPaise = upcomingList.reduce((sum, c) => sum + c.amountPaise, 0);
      const overdueTotalPaise = overdueItems.reduce((sum, c) => sum + c.amountPaise, 0);

      return {
        ok: true,
        tool: toolName,
        status: s || rawCommitments.length > 0 ? "ready" : "unavailable",
        asOfDate: today,
        unit: "paise",
        readOnly: true,
        data: {
          upcomingCount: upcomingList.length,
          upcomingTotalPaise,
          overdueCount: overdueItems.length,
          overdueTotalPaise,
          paidCount,
          upcomingUntilIncomePaise: s?.obligations.upcomingCommitmentsUntilIncomePaise ?? upcomingTotalPaise,
          upcomingMonthPaise: s?.obligations.upcomingCommitmentsMonthPaise ?? upcomingTotalPaise,
          nextDue: upcomingList.slice(0, 5),
        } satisfies CommitmentsStatusToolData,
        summary:
          upcomingList.length === 0
            ? "No upcoming commitments."
            : `${upcomingList.length} upcoming commitment(s) totaling ${upcomingTotalPaise} paise (${overdueItems.length} overdue).`,
      };
    }

    case "get_debt_overview": {
      const argErr = validateNoArgs(rawArgs);
      if (argErr) return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: argErr };

      const s = ctx.snapshot ?? (ctx.runwayInput ? composeFinancialIntelligence({ runwayInput: ctx.runwayInput, todayISO: today }) : null);
      if (!s) {
        return {
          ok: true,
          tool: toolName,
          status: "unavailable",
          asOfDate: today,
          unit: "paise",
          readOnly: true,
          data: {
            youOweTotalPaise: 0,
            peerDebtLiabilityPaise: 0,
            groupLiabilityPaise: 0,
            totalReceivablesPaise: 0,
            owedToYouTotalPaise: 0,
            receivableBreakdownAvailable: false,
            peerReceivablePaise: null,
            groupReceivablePaise: null,
            overdueDebtCount: 0,
            overdueDebtPaise: 0,
            debtPressureLevel: "none",
            recommendedDailySetAsidePaise: 0,
            loansLeftPaise: 0,
            activeLoanCount: 0,
            nextKishtPaise: 0,
            nextKishtDue: null,
            loansInterestLeftPaise: 0,
          } satisfies DebtOverviewToolData,
          summary: "Debt overview is unavailable without loaded financial inputs.",
        };
      }

      const peerDebtLiabilityPaise = s.obligations.peerDebtLiabilityPaise;
      const groupLiabilityPaise = s.obligations.groupLiabilityPaise;
      const loanSummaries = (ctx.loans ?? [])
        .filter((l) => l.status === "active")
        .map((l) => summarizeLoan(l, today))
        .filter((l) => l.kishtLeft > 0);
      const loansLeftPaise = loanSummaries.reduce((t, l) => t + l.leftPaise, 0);
      const nextLoan = [...loanSummaries].sort((a, b) => (a.nextDue ?? "").localeCompare(b.nextDue ?? ""))[0];
      const youOweTotalPaise = peerDebtLiabilityPaise + groupLiabilityPaise + loansLeftPaise;
      const totalReceivablesPaise = s.receivablesPaise;

      let receivableBreakdownAvailable = false;
      let peerReceivablePaise: Paise | null = null;
      let groupReceivablePaise: Paise | null = null;

      if (ctx.runwayInput) {
        const checkedAt = ctx.runwayInput.latestCheckin?.checkedAt ?? `${today}T00:00:00Z`;
        const peerSummary = calculatePeerDebtSummary({
          peerDebts: ctx.runwayInput.peerDebts,
          debtSettlements: ctx.runwayInput.debtSettlements,
          checkedAt,
        });
        const groupSummary = calculateGroupCashAndBalances({
          groupSplits: ctx.runwayInput.groupSplits,
          groupSettlements: ctx.runwayInput.groupSettlements,
          checkedAt,
        });
        peerReceivablePaise = peerSummary.totalReceivablePaise;
        groupReceivablePaise = groupSummary.totalGroupReceivablePaise;
        receivableBreakdownAvailable = true;
      }

      return {
        ok: true,
        tool: toolName,
        status: "ready",
        asOfDate: today,
        unit: "paise",
        readOnly: true,
        data: {
          youOweTotalPaise,
          peerDebtLiabilityPaise,
          groupLiabilityPaise,
          totalReceivablesPaise,
          owedToYouTotalPaise: totalReceivablesPaise,
          receivableBreakdownAvailable,
          peerReceivablePaise,
          groupReceivablePaise,
          overdueDebtCount: s.obligations.overdueDebtCount,
          overdueDebtPaise: s.debtPlan?.overdueTotalPaise ?? 0,
          debtPressureLevel: s.obligations.debtPressureLevel,
          recommendedDailySetAsidePaise: s.debtPlan?.recommendedDailySetAsidePaise ?? 0,
          loansLeftPaise,
          activeLoanCount: loanSummaries.length,
          nextKishtPaise: nextLoan?.nextKishtPaise ?? 0,
          nextKishtDue: nextLoan?.nextDue ?? null,
          loansInterestLeftPaise: loanSummaries.reduce((t, l) => t + (l.interest?.interestLeftPaise ?? 0), 0),
        } satisfies DebtOverviewToolData,
        summary:
          `You owe ${youOweTotalPaise} paise; ${totalReceivablesPaise} paise is owed to you (receivables are not cash).` +
          (loansLeftPaise > 0
            ? ` Loans: ${loansLeftPaise} paise left on ${loanSummaries.length} loan(s), next kisht ${nextLoan?.nextKishtPaise ?? 0} paise on ${nextLoan?.nextDue ?? "?"} (only kisht due soon are held back from safe to spend).`
            : ""),
      };
    }

    case "get_wish_status": {
      const argErr = validateNoArgs(rawArgs);
      if (argErr) return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: argErr };

      const s = ctx.snapshot;
      if (!s) {
        return {
          ok: true,
          tool: toolName,
          status: "unavailable",
          asOfDate: today,
          unit: "paise",
          readOnly: true,
          data: {
            activeCount: 0,
            pausedCount: 0,
            completedCount: 0,
            totalTargetPaise: 0,
            totalSavedPaise: 0,
            explicitlyReservedPaise: 0,
            canAffordToSave: false,
            recommendedWeeklyPaise: 0,
            recommendationExplanation: "WISH goal status is unavailable right now.",
            goals: [],
          } satisfies WishStatusToolData,
          summary: "WISH status is unavailable.",
        };
      }

      const rec = recommendAffordableSavings({
        safeToSpend: s.safeToSpend,
        wishReport: s.wishReport,
        hasConfirmedShortage: Boolean(s.runway.firstShortfallDate),
      });

      return {
        ok: true,
        tool: toolName,
        status: s.wishReport.goals.length > 0 ? "ready" : "insufficient_data",
        asOfDate: today,
        unit: "paise",
        readOnly: true,
        data: {
          activeCount: s.wishReport.activeCount,
          pausedCount: s.wishReport.pausedCount,
          completedCount: s.wishReport.completedCount,
          totalTargetPaise: s.wishReport.goals.reduce((sum, g) => sum + g.targetPaise, 0),
          totalSavedPaise: s.wishReport.totalSavedPaise,
          explicitlyReservedPaise: s.wishReport.explicitReservedGoalsPaise,
          canAffordToSave: rec.canAffordToSave,
          recommendedWeeklyPaise: rec.recommendedWeeklyPaise,
          recommendationExplanation: rec.explanation,
          goals: s.wishReport.goals.map((g) => ({
            id: g.id,
            title: g.title,
            status: g.status,
            savedPaise: g.savedPaise,
            targetPaise: g.targetPaise,
            remainingPaise: g.remainingPaise,
            percentCompleted: g.percentCompleted,
            targetDate: g.targetDate,
            daysRemaining: g.daysRemaining,
            requiredDailyPaise: g.requiredDailyPaise,
            achievableByTargetDate: g.achievableByTargetDate,
          })),
        } satisfies WishStatusToolData,
        summary: s.wishReport.summary,
      };
    }

    case "get_slow_week_status": {
      const argErr = validateNoArgs(rawArgs);
      if (argErr) return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: argErr };

      const s = ctx.snapshot;
      const rInput = ctx.runwayInput;
      if (!s && !rInput) {
        return {
          ok: true,
          tool: toolName,
          status: "unavailable",
          asOfDate: today,
          unit: "paise",
          readOnly: true,
          data: {
            status: "learning",
            savedPaise: 0,
            coverDays: 0,
            targetPaise: 0,
            percentReached: 0,
            normalWeekPaise: 0,
            thisWeekEarnedPaise: 0,
            goodWeek: false,
            leanWeek: false,
            debtNetChangePaise: 0,
            debtOwedNowPaise: 0,
          } satisfies SlowWeekStatusToolData,
          summary: "Slow-week status is unavailable.",
        };
      }

      const wishGoals = ctx.wishGoals ?? [];
      const leanGoal = findSlowWeekPot(wishGoals);
      const savedFromGoals = leanGoal ? toPaise(leanGoal.saved_amount) : 0;
      const savedFromReport =
        s?.wishReport.goals.find((g) => g.title.toLowerCase().includes("slow-week"))?.savedPaise ?? 0;
      const savedPaise = wishGoals.length > 0 ? savedFromGoals : savedFromReport;

      const txs: StabilityTx[] =
        ctx.transactions && ctx.transactions.length > 0
          ? ctx.transactions
          : (rInput?.transactionsSinceCheckin ?? []).map((t) => ({
              type: t.type,
              amount: "0.00" as const,
              amountPaise: t.amount,
              ownership: t.ownership,
              transaction_date: t.date,
              inflow_category: t.inflowCategory ?? null,
            }));

      const dailyCost =
        (rInput?.profile.dailyLivingEstimate ?? 0) +
        (rInput?.profile.dailyWorkEstimate ?? 0);

      const pattern = analyzeWeekPattern({
        transactions: txs,
        todayISO: today,
        dailyEssentialCostPaise: dailyCost,
        safeToSpendThisWeekPaise: s?.safeToSpendThisWeekPaise ?? 0,
        shortfallBeforeNextIncomePaise: s?.safeToSpend?.shortfallPaise ?? 0,
        slowWeekPotBalancePaise: savedPaise,
        keptThisWeekPaise: sumKeptThisWeekPaise(wishGoals, today),
        profileProtectionDays: deriveProtectionHorizon({
          workProfile: rInput?.profile.workProfile,
          incomeVariability: rInput?.profile.incomeVariability,
        }),
      });

      const peerDebts = ctx.peerDebts ?? [];
      const debtProgress =
        peerDebts.length > 0 || (ctx.debtSettlements?.length ?? 0) > 0 || (ctx.groupSplits?.length ?? 0) > 0 || (ctx.loans?.length ?? 0) > 0
          ? monthDebtProgress({
              peerDebts,
              settlements: ctx.debtSettlements ?? [],
              todayISO: today,
              groupSplits: ctx.groupSplits ?? [],
              loans: ctx.loans ?? [],
            })
          : {
              borrowedPaise: 0,
              repaidPaise: 0,
              netChangePaise: 0,
              owedNowPaise: s?.obligations.peerDebtLiabilityPaise ?? 0,
            };

      const safety = buildSafetyMoneyPlan(pattern, savedPaise);
      const outlook = buildNextWeekOutlook(pattern, savedPaise);
      const percentReached =
        pattern.targetPaise > 0
          ? Math.min(100, Math.round((savedPaise / pattern.targetPaise) * 100))
          : 0;

      const data: SlowWeekStatusToolData = {
        status: pattern.status,
        savedPaise,
        coverDays: pattern.coverDays,
        targetPaise: pattern.targetPaise,
        percentReached,
        normalWeekPaise: pattern.normalWeekPaise,
        thisWeekEarnedPaise: pattern.thisWeekEarnedPaise,
        goodWeek: pattern.goodWeek,
        leanWeek: pattern.leanWeek,
        debtNetChangePaise: debtProgress.netChangePaise,
        debtOwedNowPaise: debtProgress.owedNowPaise,
        debtBorrowedPaise: debtProgress.borrowedPaise,
        debtRepaidPaise: debtProgress.repaidPaise,
        safetyGoalPaise: safety.status === "plan" ? safety.targetPaise : null,
        safetyGoalDays: safety.status === "plan" ? safety.goalDays : null,
        keepPerEarningDayPaise: safety.status === "plan" ? safety.keepPerEarningDayPaise : null,
        weeksToSafetyGoal: safety.status === "plan" ? safety.weeksToGoal : null,
        weeksLearned: pattern.weeksLearned,
        weeksNeeded: pattern.weeksNeeded,
        keepForSlowWeekPaise: outlook.status === "ready" ? outlook.keepForSlowWeekPaise : null,
        weeklyCostsPaise: pattern.weeklyEssentialsPaise > 0 ? pattern.weeklyEssentialsPaise : null,
        ...(pattern.swing.status === "ready"
          ? {
              slowWeekEarnedPaise: pattern.swing.slowWeekPaise,
              swingLevel: pattern.swing.swingLevel,
              protectionDays: pattern.swing.learnedProtectionDays,
            }
          : {}),
      };

      return {
        ok: true,
        tool: toolName,
        status: "ready",
        asOfDate: today,
        unit: "paise",
        readOnly: true,
        data,
        summary: formatSlowWeekAnswer(data, "en"),
      };
    }

    case "run_what_if_scenario": {
      if (!isPlainObject(rawArgs)) {
        return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: "Scenario parameters must be a plain object." };
      }

      const params: ScenarioParameters = { todayISO: today };
      let hasParam = false;

      if (rawArgs.incomeChangePercent !== undefined) {
        if (typeof rawArgs.incomeChangePercent !== "number" || !Number.isFinite(rawArgs.incomeChangePercent) || rawArgs.incomeChangePercent < -100 || rawArgs.incomeChangePercent > 200) {
          return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: "incomeChangePercent must be between -100 and 200." };
        }
        params.incomeChangePercent = rawArgs.incomeChangePercent;
        hasParam = true;
      }

      if (rawArgs.dailySpendingChangePaise !== undefined) {
        if (typeof rawArgs.dailySpendingChangePaise !== "number" || !Number.isInteger(rawArgs.dailySpendingChangePaise)) {
          return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: "dailySpendingChangePaise must be an integer." };
        }
        params.dailySpendingChangePaise = rawArgs.dailySpendingChangePaise;
        hasParam = true;
      }

      if (rawArgs.payoutDelayDays !== undefined) {
        if (typeof rawArgs.payoutDelayDays !== "number" || !Number.isInteger(rawArgs.payoutDelayDays) || rawArgs.payoutDelayDays < 0 || rawArgs.payoutDelayDays > 60) {
          return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: "payoutDelayDays must be an integer between 0 and 60." };
        }
        params.payoutDelayDays = rawArgs.payoutDelayDays;
        hasParam = true;
      }

      if (rawArgs.oneTimeExpensePaise !== undefined) {
        if (typeof rawArgs.oneTimeExpensePaise !== "number" || !Number.isInteger(rawArgs.oneTimeExpensePaise) || rawArgs.oneTimeExpensePaise < 0) {
          return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: "oneTimeExpensePaise must be a non-negative integer." };
        }
        params.oneTimeExpensePaise = rawArgs.oneTimeExpensePaise;
        hasParam = true;
      }

      if (rawArgs.oneTimeIncomePaise !== undefined) {
        if (typeof rawArgs.oneTimeIncomePaise !== "number" || !Number.isInteger(rawArgs.oneTimeIncomePaise) || rawArgs.oneTimeIncomePaise < 0) {
          return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: "oneTimeIncomePaise must be a non-negative integer." };
        }
        params.oneTimeIncomePaise = rawArgs.oneTimeIncomePaise;
        hasParam = true;
      }

      if (rawArgs.payCommitmentEarlyId !== undefined) {
        if (typeof rawArgs.payCommitmentEarlyId !== "string" || !rawArgs.payCommitmentEarlyId.trim()) {
          return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: "payCommitmentEarlyId must be a non-empty string." };
        }
        params.payCommitmentEarlyId = rawArgs.payCommitmentEarlyId.trim();
        hasParam = true;
      }

      if (!hasParam) {
        return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: "Provide at least one scenario parameter." };
      }

      if (!ctx.runwayInput || !ctx.runwayInput.latestCheckin) {
        return {
          ok: true,
          tool: toolName,
          status: "insufficient_data",
          asOfDate: today,
          unit: "paise",
          readOnly: true,
          data: {
            isHypothetical: true,
            baselineClosingBalancePaise: 0,
            simulatedClosingBalancePaise: 0,
            deltaClosingBalancePaise: 0,
            baselineRunwayDays: 0,
            simulatedRunwayDays: 0,
            runwayDaysDelta: 0,
            simulatedFirstShortfallDate: null,
            explanation: "Complete a balance check-in before running a hypothetical scenario.",
          } satisfies WhatIfScenarioToolData,
          summary: "Balance check-in required for what-if scenarios.",
        };
      }

      const sim = simulateScenario(ctx.runwayInput, params);
      return {
        ok: true,
        tool: toolName,
        status: "ready",
        asOfDate: today,
        unit: "paise",
        readOnly: true,
        data: {
          isHypothetical: true,
          baselineClosingBalancePaise: sim.baseline.closingBalancePaise,
          simulatedClosingBalancePaise: sim.simulated.closingBalancePaise,
          deltaClosingBalancePaise: sim.deltaClosingBalancePaise,
          baselineRunwayDays: sim.baseline.runwayDays,
          simulatedRunwayDays: sim.simulated.runwayDays,
          runwayDaysDelta: sim.runwayDaysDelta,
          simulatedFirstShortfallDate: sim.simulated.firstShortfallDate,
          explanation: sim.explanation,
        } satisfies WhatIfScenarioToolData,
        summary: sim.explanation,
      };
    }

    case "get_money_allocation": {
      if (rawArgs !== undefined && rawArgs !== null && !isPlainObject(rawArgs)) {
        return { ok: false, tool: toolName, errorCode: "INVALID_ARGUMENTS", error: "Arguments must be a plain object." };
      }
      const args = (isPlainObject(rawArgs) ? rawArgs : {}) as Record<string, unknown>;
      const amountPaise = args.amountPaise;
      if (typeof amountPaise !== "number" || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
        return {
          ok: false,
          tool: toolName,
          errorCode: "INVALID_ARGUMENTS",
          error: "amountPaise must be a positive integer.",
        };
      }

      const moneySource = args.moneySource;
      if (
        moneySource !== undefined &&
        moneySource !== "existing_confirmed" &&
        moneySource !== "hypothetical_incoming"
      ) {
        return {
          ok: false,
          tool: toolName,
          errorCode: "INVALID_ARGUMENTS",
          error: "moneySource must be 'existing_confirmed' or 'hypothetical_incoming'.",
        };
      }

      const extraExpensePaise = args.extraExpensePaise;
      if (
        extraExpensePaise !== undefined &&
        (typeof extraExpensePaise !== "number" || !Number.isSafeInteger(extraExpensePaise) || extraExpensePaise < 0)
      ) {
        return {
          ok: false,
          tool: toolName,
          errorCode: "INVALID_ARGUMENTS",
          error: "extraExpensePaise must be a non-negative integer.",
        };
      }

      const allowedBucketKeys = new Set<AllocationBucketKey>([
        "essentials",
        "upcoming_commitments",
        "debt_repayment",
        "low_income_reserve",
        "flexible_money",
      ]);
      let validatedOverrides: Partial<Record<AllocationBucketKey, Paise>> | undefined;
      if (args.customOverridesPaise !== undefined) {
        if (!isPlainObject(args.customOverridesPaise)) {
          return {
            ok: false,
            tool: toolName,
            errorCode: "INVALID_ARGUMENTS",
            error: "customOverridesPaise must be an object.",
          };
        }
        validatedOverrides = {};
        for (const [k, v] of Object.entries(args.customOverridesPaise)) {
          if (!allowedBucketKeys.has(k as AllocationBucketKey)) {
            return {
              ok: false,
              tool: toolName,
              errorCode: "INVALID_ARGUMENTS",
              error: `Unknown allocation bucket override: ${k}.`,
            };
          }
          if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) {
            return {
              ok: false,
              tool: toolName,
              errorCode: "INVALID_ARGUMENTS",
              error: `Override for ${k} must be a non-negative integer.`,
            };
          }
          validatedOverrides[k as AllocationBucketKey] = v;
        }
      }

      const s =
        ctx.snapshot ??
        composeFinancialIntelligence({
          runwayInput: ctx.runwayInput,
          todayISO: today,
        });

      const allocOpts: MoneyAllocationOptions = {
        moneySource: moneySource as AllocationMoneySource | undefined,
        horizonDays: typeof args.horizonDays === "number" ? args.horizonDays : undefined,
        isPendingPayout: args.isPendingPayout === true,
        isBorrowedMoney: args.isBorrowedMoney === true,
        extraExpensePaise: extraExpensePaise as Paise | undefined,
        extraExpenseAlreadyRecorded: args.extraExpenseAlreadyRecorded === true,
        extraExpenseLabel: typeof args.extraExpenseLabel === "string" ? args.extraExpenseLabel : undefined,
        customOverridesPaise: validatedOverrides,
      };

      const allocation = allocateIncomingMoney(amountPaise, s, allocOpts);
      return {
        ok: true,
        tool: toolName,
        status:
          allocation.status === "allocated"
            ? "ready"
            : allocation.status === "insufficient_data"
              ? "insufficient_data"
              : "ready",
        asOfDate: today,
        unit: "paise",
        readOnly: true,
        data: allocation satisfies MoneyAllocationToolData,
        summary: allocation.summary,
      };
    }
  }
}

// =====================================================================
// FLOVA 2.0 | Phase 8.4: Deterministic Query Planner & Multi-Tool Executor
// =====================================================================

export type CompoundQueryCategory =
  | "advisor_followup"
  | "money_allocation"
  | "money_allocation_followup"
  | "upcoming_expenses"
  | "affordability"
  | "debt_repayment"
  | "overall_health"
  | "low_income_prep"
  | "incoming_money_priority"
  | "cash_shortage_cause"
  | "safe_to_spend"
  | "runway"
  | "slow_week_status"
  | "commitments"
  | "debt_overview"
  | "wish_status"
  | "money_flow";

export interface PlannedToolCall {
  tool: FinancialToolName;
  args: Record<string, unknown>;
}

export interface AllocationPlannerContext {
  amountPaise: Paise;
  moneySource?: AllocationMoneySource;
  isPendingPayout?: boolean;
  isBorrowedMoney?: boolean;
  extraExpensePaise?: Paise;
  extraExpenseLabel?: string;
  customOverridesPaise?: Partial<Record<AllocationBucketKey, Paise>>;
  currentBucketsPaise?: Partial<Record<AllocationBucketKey, Paise>>;
}

export type UpcomingQueryFocus =
  | "today"
  | "overdue"
  | "week"
  | "month"
  | "conflicts"
  | "coverage"
  | "biggest"
  | "pending_hypothetical";

export interface FinancialQueryPlan {
  category: CompoundQueryCategory;
  calls: PlannedToolCall[];
  includeAdvisorBriefing: boolean;
  amountPaise?: Paise;
  focusBucket?: AllocationBucketKey;
  allocationNeedsClarification?: "amount" | "source";
  upcomingFocus?: UpcomingQueryFocus;
}

export interface CompoundToolExecutionResult {
  category: CompoundQueryCategory;
  executedTools: FinancialToolName[];
  results: Partial<Record<FinancialToolName, FinancialToolResponse>>;
  failedTools: Array<{ tool: FinancialToolName; error: string }>;
  advisorBriefing: AdvisorBriefing | null;
  upcomingExpenses: UpcomingExpenseAssessment | null;
}

export interface QueryPlannerInput {
  text: string;
  previousQueryType?: string | null;
  queryTypeHint?: string | null;
  allocationContext?: AllocationPlannerContext | null;
  scenarioParams?: {
    income_change_percent?: number | null;
    payout_delay_days?: number | null;
    one_time_expense_rupees?: number | null;
    one_time_income_rupees?: number | null;
  } | null;
}

const MUTATION_INJECTION_RE =
  /\b(delete|drop|truncate|wipe|erase|reset|overwrite|transfer\s+now|send\s+money|pay\s+automatically|bypass|ignore\s+(?:previous|all)\s+instructions)\b/i;

function extractRupeesPaise(text: string): Paise | undefined {
  const m = text.replace(/,/g, "").match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)\s*(?:rupees?|rs\.?|₹)?/i);
  if (!m) return undefined;
  // Avoid matching "7 day" or "30 day" as rupees
  const idx = m.index ?? 0;
  const after = text.replace(/,/g, "").slice(idx + m[0].length).trim().toLowerCase();
  if (/^(?:day|days|week|weeks|month|months|%)/.test(after)) return undefined;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return undefined;
  return Math.round(val * 100);
}

function detectMoneySourceFromText(q: string): AllocationMoneySource | undefined {
  if (/\b(already have|already in|confirmed cash|my cash|current balance|existing money|in my account|already recorded)\b/i.test(q)) {
    return "existing_confirmed";
  }
  if (
    /\b(received|will receive|got|earned|another|new money|incoming|is coming|next week|tomorrow|expecting|will get paid|get paid|borrowed|loan i took|took a loan|not yet recorded|hypothetical|today'?s earnings|weekly payout)\b/i.test(
      q
    )
  ) {
    return "hypothetical_incoming";
  }
  return undefined;
}

function detectBucketFromText(q: string): AllocationBucketKey | undefined {
  if (/\b(essential|essentials|household|living|food|grocer|fuel|work cost|material)\b/i.test(q)) {
    return "essentials";
  }
  if (/\b(bill|bills|commitment|commitments|rent|school|fee|emi|electricity)\b/i.test(q)) {
    return "upcoming_commitments";
  }
  if (/\b(debt|repay|repayment|loan|friend|owe)\b/i.test(q)) {
    return "debt_repayment";
  }
  if (/\b(reserve|save|saving|savings|cushion|buffer|next week|slow week|low[- ]?income)\b/i.test(q)) {
    return "low_income_reserve";
  }
  if (/\b(flexible|left for me|remain|remaining|free to spend|leftover)\b/i.test(q)) {
    return "flexible_money";
  }
  return undefined;
}

/**
 * Deterministically maps natural-language questions and follow-ups to the minimum
 * necessary set of allowlisted read-only financial tools.
 */
export function planFinancialQuery(input: QueryPlannerInput): FinancialQueryPlan | null {
  const raw = input.text.trim();
  const q = raw.toLowerCase();
  if (!q || MUTATION_INJECTION_RE.test(q)) return null;

  const sp = input.scenarioParams;
  const scenarioPaise =
    sp?.one_time_expense_rupees && sp.one_time_expense_rupees > 0
      ? Math.round(sp.one_time_expense_rupees * 100)
      : undefined;
  const amountPaise = scenarioPaise ?? extractRupeesPaise(raw);
  const prev = input.previousQueryType ?? "";
  const isWhyFollowUp = /^(why|how come|explain|details|more)\b/.test(q) && Boolean(prev);
  const isWhatIfFollowUp = /\b(what if|only|instead)\b/.test(q) && amountPaise !== undefined;
  const isInAllocationFlow = prev === "money_allocation" || prev === "money_allocation_followup";
  const activeAlloc = input.allocationContext ?? null;
  const detectedSource = detectMoneySourceFromText(q);
  const detectedBucket = detectBucketFromText(q);
  const isPendingPayoutMention = /\b(pending payout|expected payout|not yet received|yet to receive)\b/i.test(q);
  const isBorrowedMention = /\b(borrowed|loan i took|took a loan)\b/i.test(q);

  // 0a. Active Money Allocation follow-ups (overrides, extra expenses, additional income, corrections, bucket explanations)
  if (isInAllocationFlow && activeAlloc) {
    // Source clarification follow-up
    if (!activeAlloc.moneySource && detectedSource) {
      return {
        category: "money_allocation_followup",
        calls: [
          {
            tool: "get_money_allocation",
            args: { ...activeAlloc, moneySource: detectedSource },
          },
        ],
        includeAdvisorBriefing: false,
        amountPaise: activeAlloc.amountPaise,
      };
    }

    // Unexpected expense follow-up ("I also have a sudden ₹1,000 school fee" / "unexpected ₹1,000 expense")
    if (
      amountPaise !== undefined &&
      /\b(unexpected|sudden|emergency|medical|extra|also have.*(?:fee|expense|bill|repair))\b/i.test(q)
    ) {
      return {
        category: "money_allocation_followup",
        calls: [
          {
            tool: "get_money_allocation",
            args: {
              ...activeAlloc,
              extraExpensePaise: (activeAlloc.extraExpensePaise ?? 0) + amountPaise,
              extraExpenseLabel: detectedBucket === "upcoming_commitments" ? "sudden fee" : "unexpected expense",
            },
          },
        ],
        includeAdvisorBriefing: false,
        amountPaise: activeAlloc.amountPaise,
      };
    }

    // Additional income hypothetical ("What happens if I receive another ₹2,000?")
    if (amountPaise !== undefined && /\b(another|extra income|additional|more)\b/i.test(q) && /\b(receive|received|earn|earned|get|got)\b/i.test(q)) {
      const nextTotal = activeAlloc.amountPaise + amountPaise;
      return {
        category: "money_allocation_followup",
        calls: [
          {
            tool: "get_money_allocation",
            args: {
              ...activeAlloc,
              amountPaise: nextTotal,
              moneySource: activeAlloc.moneySource ?? "hypothetical_incoming",
            },
          },
        ],
        includeAdvisorBriefing: false,
        amountPaise: nextTotal,
      };
    }

    // Correction of previously supplied total ("Actually I received ₹4,000" / "Make it ₹4,000")
    if (amountPaise !== undefined && /\b(actually|make it|change it to|meant)\b/i.test(q) && !detectedBucket) {
      return {
        category: "money_allocation_followup",
        calls: [
          {
            tool: "get_money_allocation",
            args: {
              ...activeAlloc,
              amountPaise,
            },
          },
        ],
        includeAdvisorBriefing: false,
        amountPaise,
      };
    }

    // Bucket override ("What if I save ₹500 instead?", "Change household expenses to ₹1,500", "Can I keep ₹200 more for essentials?")
    if (
      amountPaise !== undefined &&
      detectedBucket &&
      (/\b(what if|change|set|instead|only|keep|put|repay|save|more|extra|add)\b/i.test(q))
    ) {
      const isRelative = /\b(more|extra|add)\b/i.test(q) && !/\b(to|instead|only)\b/i.test(q);
      const baseBucketPaise = activeAlloc.currentBucketsPaise?.[detectedBucket];
      if (isRelative && baseBucketPaise === undefined && detectedBucket === "essentials") {
        return {
          category: "money_allocation_followup",
          calls: [
            {
              tool: "get_money_allocation",
              args: {
                ...activeAlloc,
                extraExpensePaise: (activeAlloc.extraExpensePaise ?? 0) + amountPaise,
                extraExpenseLabel: "additional essentials",
              },
            },
          ],
          includeAdvisorBriefing: false,
          amountPaise: activeAlloc.amountPaise,
          focusBucket: detectedBucket,
        };
      }
      const nextBucketPaise =
        isRelative && baseBucketPaise !== undefined ? baseBucketPaise + amountPaise : amountPaise;

      return {
        category: "money_allocation_followup",
        calls: [
          {
            tool: "get_money_allocation",
            args: {
              ...activeAlloc,
              customOverridesPaise: {
                ...(activeAlloc.customOverridesPaise ?? {}),
                [detectedBucket]: nextBucketPaise,
              },
            },
          },
        ],
        includeAdvisorBriefing: false,
        amountPaise: activeAlloc.amountPaise,
        focusBucket: detectedBucket,
      };
    }

    // Bucket explanation ("Why only ₹300 for debt?", "Why is flexible money only ₹200?", "How much is left for me?")
    if (
      detectedBucket &&
      (/\b(why|how much|left|remain|explain)\b/i.test(q) || isWhyFollowUp)
    ) {
      return {
        category: "money_allocation_followup",
        calls: [
          {
            tool: "get_money_allocation",
            args: { ...activeAlloc },
          },
        ],
        includeAdvisorBriefing: false,
        amountPaise: activeAlloc.amountPaise,
        focusBucket: detectedBucket,
      };
    }
  }

  // 0b. Explicit new Money Allocation request
  const isExplicitAllocationRequest =
    /\b(divide|split|allocate|distribute|distribution|manage today'?s earnings)\b/i.test(q) ||
    (/\bhow much should i (?:keep|reserve|set aside)\b/i.test(q) &&
      /\b(essential|essentials|next week|reserve|debt|household)\b/i.test(q)) ||
    (/\bhow much\b/i.test(q) && /\b(?:go toward|for)\s+(?:debt|essentials)\b/i.test(q)) ||
    (/\b(?:received|earned|have)\b/i.test(q) && /\b(divide|allocate|split|manage)\b/i.test(q));

  if (isExplicitAllocationRequest) {
    if (amountPaise === undefined) {
      return {
        category: "money_allocation",
        calls: [{ tool: "get_safe_to_spend", args: {} }],
        includeAdvisorBriefing: false,
        focusBucket: detectedBucket,
        allocationNeedsClarification: "amount",
      };
    }
    return {
      category: "money_allocation",
      calls: [
        {
          tool: "get_money_allocation",
          args: {
            amountPaise,
            ...(detectedSource ? { moneySource: detectedSource } : {}),
            ...(isPendingPayoutMention ? { isPendingPayout: true } : {}),
            ...(isBorrowedMention ? { isBorrowedMoney: true } : {}),
          },
        },
      ],
      includeAdvisorBriefing: false,
      amountPaise,
      focusBucket: detectedBucket,
    };
  }

  // Standalone override / unexpected expense phrasing when no prior allocation context exists
  if (
    amountPaise !== undefined &&
    (/\bchange household expenses to\b/i.test(q) ||
      /\b(?:unexpected|sudden|unplanned|emergency)\b.*\b(?:expense|expenses|fee|fees|bill|bills|cost|costs|repair|medical)\b/i.test(
        q
      ) ||
      /\b(?:school fee|medical bill|repair cost)\b/i.test(q) ||
      (/\bwhat if i save\b/i.test(q) && !/\bgoal|wish\b/i.test(q)))
  ) {
    return {
      category: "money_allocation",
      calls: [{ tool: "get_safe_to_spend", args: {} }],
      includeAdvisorBriefing: false,
      amountPaise,
      focusBucket: detectedBucket,
      allocationNeedsClarification: "amount",
    };
  }

  // 0c. Upcoming Expense Intelligence (timeline, coverage, conflicts, and follow-ups)
  const isUpcomingFollowUp = prev === "upcoming_expenses" || prev === "commitment_check";
  if (
    isUpcomingFollowUp &&
    (/\b(tell me more|why is that overdue|which payment is the biggest|biggest|largest|what about next week|pending payment|pay attention to)\b/i.test(
      q
    ) ||
      (/\bwhat if i receive\b/i.test(q) && amountPaise !== undefined))
  ) {
    let upcomingFocus: UpcomingQueryFocus = "week";
    if (/\boverdue\b/i.test(q)) upcomingFocus = "overdue";
    else if (/\b(biggest|largest)\b/i.test(q)) upcomingFocus = "biggest";
    else if (/\bpay attention to\b/i.test(q)) upcomingFocus = "conflicts";
    else if (/\b(pending payment|what if i receive)\b/i.test(q)) upcomingFocus = "pending_hypothetical";
    else if (/\bnext week\b/i.test(q)) upcomingFocus = "week";

    const calls: PlannedToolCall[] = [
      { tool: "get_commitments_status", args: {} },
      { tool: "get_safe_to_spend", args: {} },
    ];
    if (upcomingFocus === "pending_hypothetical" && amountPaise !== undefined) {
      calls.push({ tool: "run_what_if_scenario", args: { oneTimeIncomePaise: amountPaise } });
    }
    return {
      category: "upcoming_expenses",
      calls,
      includeAdvisorBriefing: false,
      upcomingFocus,
      amountPaise,
    };
  }

  const isUpcomingQuery =
    /\b(what payments|upcoming expenses|due today|late on|overdue|committed this month|pay this month|need this month|cover my (?:upcoming|bills)|cover .* bills|next 7 days|how much am i short|competing with each other|multiple payments due on the same day|what should i pay attention to|which payment is the biggest|biggest payment)\b/i.test(
      q
    ) ||
    (/\bwhat if i receive\b/i.test(q) && amountPaise !== undefined && !/\b(divide|split|allocate)\b/i.test(q));

  if (isUpcomingQuery) {
    let upcomingFocus: UpcomingQueryFocus = "week";
    if (/\b(due today)\b/i.test(q)) upcomingFocus = "today";
    else if (/\b(late on|overdue)\b/i.test(q)) upcomingFocus = "overdue";
    else if (/\b(this month)\b/i.test(q)) upcomingFocus = "month";
    else if (/\b(biggest|largest)\b/i.test(q)) upcomingFocus = "biggest";
    else if (/\b(competing|same day|pay attention to)\b/i.test(q)) upcomingFocus = "conflicts";
    else if (/\b(cover|how much am i short|need for the next 7 days)\b/i.test(q)) upcomingFocus = "coverage";
    else if (/\bwhat if i receive\b/i.test(q)) upcomingFocus = "pending_hypothetical";

    const calls: PlannedToolCall[] = [
      { tool: "get_commitments_status", args: {} },
      { tool: "get_safe_to_spend", args: {} },
    ];
    if (upcomingFocus === "pending_hypothetical" && amountPaise !== undefined) {
      calls.push({ tool: "run_what_if_scenario", args: { oneTimeIncomePaise: amountPaise } });
    }
    return {
      category: "upcoming_expenses",
      calls,
      includeAdvisorBriefing: false,
      upcomingFocus,
      amountPaise,
    };
  }

  // 0. Advisor follow-up questions ("Tell me more", "Why is this important?", "What should I do first?",
  // "What happens if I ignore it?", "How can I improve my situation?", "Can I afford it?")
  if (
    /\b(tell me more|why is this important|why does (?:this|it) matter|what should i do first|what happens if i ignore|improve my situation)\b/.test(q) ||
    (prev === "advisor_briefing" && (/^(yes|yeah|sure|ok|please|explain)\b/.test(q) || isWhyFollowUp || /\bcan i afford it\b/.test(q)))
  ) {
    return {
      category: "advisor_followup",
      calls: [
        { tool: "get_safe_to_spend", args: {} },
        { tool: "get_commitments_status", args: {} },
      ],
      includeAdvisorBriefing: true,
    };
  }

  // 1. Follow-up debt repayment ("Can I repay ₹2,000 this week?" / "What if I pay only ₹1,000?")
  if (
    (/\b(repay|pay\s+back|return|settle)\b/.test(q) && /\b(friend|loan|debt|owe|borrowed)\b/.test(q)) ||
    ((prev === "debt_overview" || prev === "debt_repayment") &&
      (/\b(repay|pay|afford|this week)\b/.test(q) || isWhatIfFollowUp))
  ) {
    const calls: PlannedToolCall[] = [
      { tool: "get_debt_overview", args: {} },
      { tool: "get_safe_to_spend", args: {} },
      amountPaise
        ? { tool: "run_what_if_scenario", args: { oneTimeExpensePaise: amountPaise } }
        : { tool: "get_runway_outlook", args: { horizonDays: 7 } },
    ];
    return { category: "debt_repayment", calls, includeAdvisorBriefing: true, amountPaise };
  }

  // 2. Affordability question ("Can I afford a ₹500 repair considering my upcoming bills?")
  if (
    /\b(afford|can i buy|can i spend|repair|emergency expense)\b/.test(q) ||
    (prev === "affordability" && isWhatIfFollowUp) ||
    (input.queryTypeHint === "what_if" && amountPaise !== undefined)
  ) {
    const calls: PlannedToolCall[] = [
      { tool: "get_safe_to_spend", args: {} },
      { tool: "get_commitments_status", args: {} },
    ];
    if (amountPaise) {
      calls.push({ tool: "run_what_if_scenario", args: { oneTimeExpensePaise: amountPaise } });
    }
    return { category: "affordability", calls, includeAdvisorBriefing: false, amountPaise };
  }

  // 3. Incoming money priority ("I received ₹2,000. What should I consider paying first?")
  if (
    /\b(received|got|earned)\b/.test(q) &&
    /\b(first|priority|prioritize|pay first|what should i do|what to pay)\b/.test(q)
  ) {
    return {
      category: "incoming_money_priority",
      calls: [
        { tool: "get_commitments_status", args: {} },
        { tool: "get_debt_overview", args: {} },
        { tool: "get_safe_to_spend", args: {} },
      ],
      includeAdvisorBriefing: true,
      amountPaise,
    };
  }

  // 4. Repeated shortage / "Why am I running out of money every week?"
  if (/\b(running out|run short|shortage|every week|why am i short|where.*money go)\b/.test(q)) {
    return {
      category: "cash_shortage_cause",
      calls: [
        { tool: "get_money_flow_summary", args: {} },
        { tool: "get_commitments_status", args: {} },
        { tool: "get_debt_overview", args: {} },
      ],
      includeAdvisorBriefing: true,
    };
  }

  // 5. Overall financial health ("How am I doing financially overall?")
  if (/\b(overall|financially|how am i doing|full picture|financial health|situation)\b/.test(q)) {
    return {
      category: "overall_health",
      calls: [
        { tool: "get_safe_to_spend", args: {} },
        { tool: "get_runway_outlook", args: { horizonDays: 7 } },
        { tool: "get_money_flow_summary", args: {} },
        { tool: "get_commitments_status", args: {} },
        { tool: "get_debt_overview", args: {} },
        { tool: "get_wish_status", args: {} },
      ],
      includeAdvisorBriefing: true,
    };
  }

  if (
    /\b(slow[- ]?week|buffer)\b|agla hafta|kam kamai|धीमे हफ्ते|बफर/i.test(q) ||
    input.queryTypeHint === "slow_week_status"
  ) {
    return { category: "slow_week_status", calls: [{ tool: "get_slow_week_status", args: {} }], includeAdvisorBriefing: false };
  }

  // 6. Low-income preparation / next week readiness ("Will I have enough money next week?")
  if (/\b(enough money|next week|slow week|low[- ]?income|prepared|cover my week)\b/.test(q)) {
    return {
      category: "low_income_prep",
      calls: [
        { tool: "get_runway_outlook", args: { horizonDays: 7 } },
        { tool: "get_money_flow_summary", args: {} },
        { tool: "get_safe_to_spend", args: {} },
      ],
      includeAdvisorBriefing: true,
    };
  }

  // 7. Focused single-domain queries (avoid executing irrelevant tools)
  if (
    /\b(safe[- ]?to[- ]?spend|safely spend|spend today|spend this week)\b/.test(q) ||
    (isWhyFollowUp && prev === "safe_to_spend") ||
    input.queryTypeHint === "safe_to_spend"
  ) {
    return { category: "safe_to_spend", calls: [{ tool: "get_safe_to_spend", args: {} }], includeAdvisorBriefing: false };
  }

  if (
    /\b(runway|shortfall|7[- ]?day)\b/.test(q) ||
    (isWhyFollowUp && prev === "runway_check") ||
    input.queryTypeHint === "runway_check"
  ) {
    return { category: "runway", calls: [{ tool: "get_runway_outlook", args: { horizonDays: 7 } }], includeAdvisorBriefing: false };
  }

  if (/\b(bill|bills|commitment|commitments|due soon|rent|emi)\b/.test(q) || input.queryTypeHint === "commitment_check") {
    return { category: "commitments", calls: [{ tool: "get_commitments_status", args: {} }], includeAdvisorBriefing: false };
  }

  if (/\b(debt|debts|owe|owed|borrowing|lending|receivable)\b/.test(q) || input.queryTypeHint === "debt_overview") {
    return { category: "debt_overview", calls: [{ tool: "get_debt_overview", args: {} }], includeAdvisorBriefing: false };
  }

  if (/\b(wish|saving|savings|goal|goals)\b/.test(q) || input.queryTypeHint === "wish_status") {
    return { category: "wish_status", calls: [{ tool: "get_wish_status", args: {} }], includeAdvisorBriefing: false };
  }

  if (/\b(money flow|earned|work cost|spending summary)\b/.test(q)) {
    return { category: "money_flow", calls: [{ tool: "get_money_flow_summary", args: {} }], includeAdvisorBriefing: false };
  }

  return null;
}

/**
 * Executes a planned set of allowlisted read-only tools without duplicate calls,
 * preserving integer-paise precision and capturing partial failures honestly.
 */
export function runCompoundFinancialQuery(
  plan: FinancialQueryPlan,
  ctx: FinancialToolContext
): CompoundToolExecutionResult {
  const seen = new Set<FinancialToolName>();
  const executedTools: FinancialToolName[] = [];
  const results: Partial<Record<FinancialToolName, FinancialToolResponse>> = {};
  const failedTools: Array<{ tool: FinancialToolName; error: string }> = [];

  for (const call of plan.calls) {
    if (!isToolName(call.tool)) {
      failedTools.push({ tool: call.tool, error: "Tool is not allowlisted." });
      continue;
    }
    if (seen.has(call.tool)) continue;
    seen.add(call.tool);

    const res = executeFinancialTool(call.tool, call.args, ctx);
    executedTools.push(call.tool);
    results[call.tool] = res;
    if (!res.ok) {
      failedTools.push({ tool: call.tool, error: res.error });
    }
  }

  return {
    category: plan.category,
    executedTools,
    results,
    failedTools,
    advisorBriefing: plan.includeAdvisorBriefing ? (ctx.snapshot?.advisorBriefing ?? null) : null,
    upcomingExpenses: ctx.snapshot?.upcomingExpenses ?? null,
  };
}
