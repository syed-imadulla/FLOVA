// =====================================================================
// FLOVA 2.0 | Phase 6A: Deterministic Financial Read-Tool Layer
// Pure, provider-agnostic, strictly read-only allowlisted tools backed by
// existing TypeScript financial engines. Never mutates DB or substitutes 0
// for missing data.
// =====================================================================

import type { FinancialIntelligenceSnapshot } from "../app/financialIntelligence";
import { composeFinancialIntelligence } from "../app/financialIntelligence";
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
import { toPaise } from "../lib/money";
import { processRunwayFeed } from "../runway/adapter";
import type { Commitment, ISODate, Paise, RunwayInput, Transaction } from "../types/contracts";

export const FINANCIAL_TOOL_NAMES = [
  "get_safe_to_spend",
  "get_runway_outlook",
  "get_money_flow_summary",
  "get_commitments_status",
  "get_debt_overview",
  "get_wish_status",
  "run_what_if_scenario",
] as const;

export type FinancialToolName = (typeof FINANCIAL_TOOL_NAMES)[number];

export interface FinancialToolContext {
  userId?: string | null;
  snapshot: FinancialIntelligenceSnapshot | null;
  runwayInput: RunwayInput | null;
  transactions?: Transaction[];
  commitments?: Commitment[];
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

      const txs = ctx.transactions ?? [];
      const flow = analyzeMoneyFlowIntelligence({
        transactions: txs,
        runwayInput: ctx.runwayInput,
        todayISO: today,
        wishReport: ctx.snapshot?.wishReport,
      });

      return {
        ok: true,
        tool: toolName,
        status: txs.length > 0 ? "ready" : "insufficient_data",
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
          transactionCount: txs.length,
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
          } satisfies DebtOverviewToolData,
          summary: "Debt overview is unavailable without loaded financial inputs.",
        };
      }

      const peerDebtLiabilityPaise = s.obligations.peerDebtLiabilityPaise;
      const groupLiabilityPaise = s.obligations.groupLiabilityPaise;
      const youOweTotalPaise = peerDebtLiabilityPaise + groupLiabilityPaise;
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
        } satisfies DebtOverviewToolData,
        summary: `You owe ${youOweTotalPaise} paise; ${totalReceivablesPaise} paise is owed to you (receivables are not cash).`,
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
          })),
        } satisfies WishStatusToolData,
        summary: s.wishReport.summary,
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
  }
}
