// =====================================================================
// FLOVA 2.0 | Phase 3: Money Flow Intelligence Engine
// Deterministic, integer-paise analysis connecting earnings, work costs,
// personal spending, debt/interest pressure, commitments, Money Flow Story,
// and non-judgmental actionable suggestions (1-3 max).
// =====================================================================

import { formatINR, toPaise } from "../lib/money";
import type {
  ISODate,
  Paise,
  RunwayInput,
  Transaction,
} from "../types/contracts";
import { addDays } from "./runway";
import { calculateSafeToSpend } from "./safeToSpend";
import {
  analyzeSpendingIntelligence,
  PROTECTED_ESSENTIAL_CATEGORIES,
  type FrequentSmallExpense,
  type SpendingIntelligenceReport,
  type TransactionRecord,
} from "./spendingIntelligence";
import type { SavingsRecommendationResult, WishIntelligenceReport } from "./wishIntelligence";

export interface MoneyFlowSummary {
  grossEarnedPaise: Paise;
  workExpensePaise: Paise;
  platformFeePaise: Paise;
  netEarningsPaise: number;
  personalExpensePaise: Paise;
  interestPaidPaise: Paise;
  nonEarnedInflowPaise: Paise;
  borrowedPaise: Paise;
  lentPaise: Paise;
  principalRepaidPaise: Paise;
  repaymentReceivedPaise: Paise;
  upcomingCommitmentsPaise: Paise;
  outstandingLiabilityPaise: Paise;
  receivablesPaise: Paise;
}

export interface EarningsIntelligence {
  grossEarnedPaise: Paise;
  workExpensePaise: Paise;
  platformFeePaise: Paise;
  netEarningsPaise: number;
  workCostRatioPercent: number | null;
  recentWeekEarnedPaise: Paise;
  priorWeekEarnedPaise: Paise;
  earningsChangePercent: number | null;
  activeEarningDays: number;
  bestEarningDay: { date: ISODate; amountPaise: Paise } | null;
  weakestEarningDay: { date: ISODate; amountPaise: Paise } | null;
  isIncompleteHistory: boolean;
}

export interface DebtPressureIntelligence {
  totalBorrowedPaise: Paise;
  totalLentPaise: Paise;
  principalRepaidPaise: Paise;
  interestPaidPaise: Paise;
  outstandingLiabilityPaise: Paise;
  receivablesPaise: Paise;
  repeatedBorrowingCount: number;
  upcomingDebtDuePaise: Paise;
}

export interface MoneyFlowStory {
  hasSufficientData: boolean;
  whatHappened: string;
  whyItHappened: string;
  stabilityImpact: string;
  nextConsideration: string;
}

export interface MoneyFlowSuggestion {
  id: string;
  title: string;
  detail: string;
  evidence: string;
  actionLabel: string;
  actionTo: string;
}

export interface MoneyFlowIntelligenceReport {
  todayISO: ISODate;
  isPartialHistory: boolean;
  flow: MoneyFlowSummary;
  earnings: EarningsIntelligence;
  spending: SpendingIntelligenceReport;
  frequentSmallExpenses: FrequentSmallExpense[];
  debtPressure: DebtPressureIntelligence;
  story: MoneyFlowStory;
  suggestions: MoneyFlowSuggestion[];
}

export type MoneyFlowTransactionInput =
  | Transaction
  | TransactionRecord;

export interface MoneyFlowIntelligenceInput {
  transactions: MoneyFlowTransactionInput[];
  runwayInput: RunwayInput | null;
  todayISO: ISODate;
  isPartialHistory?: boolean;
  wishReport?: WishIntelligenceReport | null;
  savingsRecommendation?: SavingsRecommendationResult | null;
}

/**
 * Computes complete deterministic Money Flow Intelligence in integer paise.
 * Preserves all accounting boundaries:
 * - Borrowing != earned income; lending != ordinary expense; receivables != cash.
 * - Principal repayments (debt_settlements) stay separate from interest (transactions).
 * - Protected essential categories never receive reduction suggestions.
 */
export function analyzeMoneyFlowIntelligence(
  input: MoneyFlowIntelligenceInput
): MoneyFlowIntelligenceReport {
  const { transactions, runwayInput, todayISO } = input;
  const personalTxs = transactions.filter((t) => t.ownership !== "not_mine");

  const recentStart = addDays(todayISO, -6);
  const priorStart = addDays(todayISO, -13);
  const priorEnd = addDays(todayISO, -7);

  let grossEarnedPaise: Paise = 0;
  let nonEarnedInflowPaise: Paise = 0;
  let workExpensePaise: Paise = 0;
  let platformFeePaise: Paise = 0;
  let personalExpensePaise: Paise = 0;
  let interestPaidPaise: Paise = 0;
  let recentWeekEarnedPaise: Paise = 0;
  let priorWeekEarnedPaise: Paise = 0;

  const earnedByDate: Record<string, Paise> = {};

  for (const t of personalTxs) {
    const amt = "amountPaise" in t && typeof t.amountPaise === "number" ? t.amountPaise : toPaise(t.amount);
    const d = ("date" in t && t.date) ? t.date : (t.transaction_date ?? "");
    const expType = ("expenseType" in t && t.expenseType !== undefined) ? t.expenseType : t.expense_type;
    const inflowCat = ("inflowCategory" in t && t.inflowCategory !== undefined) ? t.inflowCategory : t.inflow_category;

    if (t.type === "income") {
      const cat = inflowCat ?? "earned";
      if (cat === "earned") {
        grossEarnedPaise += amt;
        earnedByDate[d] = (earnedByDate[d] ?? 0) + amt;
        if (d >= recentStart && d <= todayISO) recentWeekEarnedPaise += amt;
        else if (d >= priorStart && d <= priorEnd) priorWeekEarnedPaise += amt;
      } else {
        nonEarnedInflowPaise += amt;
      }
    } else if (t.type === "expense") {
      if (t.category === "interest") {
        interestPaidPaise += amt;
      }
      if (expType === "work") {
        workExpensePaise += amt;
        if (t.category === "platform_fee") platformFeePaise += amt;
      } else {
        personalExpensePaise += amt;
      }
    }
  }

  const netEarningsPaise = grossEarnedPaise - workExpensePaise;
  const workCostRatioPercent =
    grossEarnedPaise > 0 ? Math.round((workExpensePaise * 100) / grossEarnedPaise) : null;

  const earningDays = Object.entries(earnedByDate)
    .map(([date, amountPaise]) => ({ date, amountPaise }))
    .sort((a, b) => a.amountPaise - b.amountPaise);
  const activeEarningDays = earningDays.length;
  const isIncompleteHistory = activeEarningDays < 3;

  const earningsChangePercent =
    !isIncompleteHistory && priorWeekEarnedPaise > 0 && recentWeekEarnedPaise > 0
      ? Math.round(((recentWeekEarnedPaise - priorWeekEarnedPaise) / priorWeekEarnedPaise) * 100)
      : null;

  const bestEarningDay = activeEarningDays >= 3 ? earningDays[earningDays.length - 1] : null;
  const weakestEarningDay = activeEarningDays >= 3 ? earningDays[0] : null;

  const spending = analyzeSpendingIntelligence(
    personalTxs.map((t) => ({
      ...t,
      amountPaise: "amountPaise" in t && typeof t.amountPaise === "number" ? t.amountPaise : toPaise(t.amount),
      date: ("date" in t && t.date) ? t.date : (t.transaction_date ?? ""),
      expenseType: ("expenseType" in t && t.expenseType !== undefined) ? t.expenseType : t.expense_type,
      inflowCategory: ("inflowCategory" in t && t.inflowCategory !== undefined) ? t.inflowCategory : t.inflow_category,
    })),
    todayISO
  );

  // Authoritative peer debt & settlement figures (never duplicated from transactions)
  const peerDebts = runwayInput?.peerDebts ?? [];
  const debtSettlements = runwayInput?.debtSettlements ?? [];
  const groupSplits = runwayInput?.groupSplits ?? [];

  let borrowedPaise: Paise = 0;
  let lentPaise: Paise = 0;
  let outstandingLiabilityPaise: Paise = 0;
  let receivablesPaise: Paise = 0;
  let repeatedBorrowingCount = 0;
  let upcomingDebtDuePaise: Paise = 0;
  const weekEnd = addDays(todayISO, 6);

  for (const d of peerDebts) {
    if (d.direction === "you_owe") {
      borrowedPaise += d.totalAmountPaise;
      repeatedBorrowingCount++;
      if (d.status === "active" || d.status === "partially_settled") {
        outstandingLiabilityPaise += d.remainingAmountPaise;
        if (d.dueDate && d.dueDate <= weekEnd) {
          upcomingDebtDuePaise += d.remainingAmountPaise;
        }
      }
    } else {
      lentPaise += d.totalAmountPaise;
      if (d.status === "active" || d.status === "partially_settled") {
        receivablesPaise += d.remainingAmountPaise;
      }
    }
  }
  for (const sp of groupSplits) {
    if (sp.status === "active" || sp.status === "partially_settled") {
      if (sp.direction === "you_owe") outstandingLiabilityPaise += sp.remainingAmountPaise;
      else if (sp.direction === "they_owe") receivablesPaise += sp.remainingAmountPaise;
    }
  }

  let principalRepaidPaise: Paise = 0;
  let repaymentReceivedPaise: Paise = 0;
  for (const s of debtSettlements) {
    if (s.direction === "repayment_out") principalRepaidPaise += s.amountPaise;
    else if (s.direction === "repayment_in") repaymentReceivedPaise += s.amountPaise;
  }

  const upcomingCommitmentsPaise = (runwayInput?.commitments ?? []).reduce(
    (sum, c) => sum + c.amount,
    0
  );

  const safeToSpend = runwayInput
    ? calculateSafeToSpend({ runwayInput, todayISO })
    : null;

  // Build deterministic 4-part Money Flow Story
  const hasSufficientData = personalTxs.length >= 2 || outstandingLiabilityPaise > 0 || upcomingCommitmentsPaise > 0;
  let whatHappened = "Not enough recorded activity yet to build your money flow story.";
  let whyItHappened = "Record a few days of earnings and expenses so FLOVA can trace where your money goes.";
  let stabilityImpact = "Your available cash and upcoming bills will appear here once you complete a balance check-in.";
  let nextConsideration = "Add your latest income, work costs, or upcoming bills to get tailored guidance.";

  if (hasSufficientData) {
    whatHappened =
      grossEarnedPaise > 0
        ? `You earned ${formatINR(grossEarnedPaise)} gross, spent ${formatINR(workExpensePaise)} on work costs, and kept ${formatINR(netEarningsPaise)} net.`
        : `You recorded ${formatINR(personalExpensePaise + workExpensePaise)} in expenses${nonEarnedInflowPaise > 0 ? ` and ${formatINR(nonEarnedInflowPaise)} in non-earned support/gifts` : ""}.`;

    if (workCostRatioPercent !== null && workCostRatioPercent >= 25) {
      whyItHappened = `Work costs took ${workCostRatioPercent}% of your gross earnings${platformFeePaise > 0 ? ` (including ${formatINR(platformFeePaise)} in platform fees)` : ""}.`;
    } else if (spending.anomalies.length > 0) {
      whyItHappened = spending.anomalies[0].message;
    } else if (interestPaidPaise > 0) {
      whyItHappened = `Interest payments of ${formatINR(interestPaidPaise)} reduced your cash separately from principal repayments.`;
    } else if (spending.topCategories.length > 0) {
      const top = spending.topCategories[0];
      whyItHappened = `${top.category.replace(/_/g, " ")} was your largest spending category (${formatINR(top.totalPaise)}, ${top.percentage}% of expenses).`;
    } else {
      whyItHappened = "Your inflows and outflows stayed steady without major spikes.";
    }

    if (safeToSpend && safeToSpend.status === "CONFIRMED") {
      if (safeToSpend.shortfallPaise > 0) {
        stabilityImpact = `Upcoming bills and obligations create a ${formatINR(safeToSpend.shortfallPaise)} shortfall against your confirmed cash (${formatINR(safeToSpend.confirmedAvailableCashPaise ?? 0)}).`;
      } else {
        stabilityImpact = `After upcoming obligations and safety cushion, you have ${formatINR(safeToSpend.safeToSpendThisWeekPaise ?? 0)} safe to spend this week.`;
      }
    } else if (upcomingCommitmentsPaise > 0 || outstandingLiabilityPaise > 0) {
      stabilityImpact = `You have ${formatINR(upcomingCommitmentsPaise)} in upcoming bills and ${formatINR(outstandingLiabilityPaise)} in outstanding debt.`;
    } else {
      stabilityImpact = "Complete a balance check-in to see how these flows affect your weekly safe-to-spend.";
    }

    nextConsideration =
      safeToSpend?.shortfallPaise && safeToSpend.shortfallPaise > 0
        ? "Review upcoming commitments due before your next payout and keep flexible spending paused."
        : workCostRatioPercent !== null && workCostRatioPercent >= 25
          ? "Track fuel, maintenance, and platform fees closely so net take-home stays predictable."
          : "Keep recording daily earnings and work costs to strengthen your 7-day forecast.";
  }

  // Generate 1-3 non-judgmental, evidence-backed suggestions (protecting essential categories)
  const suggestions: MoneyFlowSuggestion[] = [];

  if (upcomingCommitmentsPaise > 0 && safeToSpend?.status === "CONFIRMED" && safeToSpend.shortfallPaise > 0) {
    suggestions.push({
      id: "prepare-commitment",
      title: "Prepare for upcoming commitments",
      detail: `Upcoming bills (${formatINR(upcomingCommitmentsPaise)}) exceed your safe-to-spend cushion by ${formatINR(safeToSpend.shortfallPaise)}.`,
      evidence: `Confirmed cash ${formatINR(safeToSpend.confirmedAvailableCashPaise ?? 0)} vs obligations.`,
      actionLabel: "View bills",
      actionTo: "/commitments",
    });
  }

  if (workCostRatioPercent !== null && workCostRatioPercent >= 20 && suggestions.length < 3) {
    suggestions.push({
      id: "track-work-costs",
      title: "Monitor work-related costs",
      detail: `Work expenses (${formatINR(workExpensePaise)}) were ${workCostRatioPercent}% of gross earnings (${formatINR(grossEarnedPaise)}).`,
      evidence: `Net earnings: ${formatINR(netEarningsPaise)}.`,
      actionLabel: "View activity",
      actionTo: "/activity",
    });
  }

  const flexibleSurge = spending.anomalies.find(
    (a) => a.kind === "category_spike" && a.category && !PROTECTED_ESSENTIAL_CATEGORIES.has(a.category)
  );
  if (flexibleSurge && suggestions.length < 3) {
    suggestions.push({
      id: "review-flexible-surge",
      title: `Review ${flexibleSurge.category!.replace(/_/g, " ")} increase`,
      detail: flexibleSurge.message,
      evidence: `Recent 7-day spend ${formatINR(flexibleSurge.amountPaise)} vs prior ${formatINR(flexibleSurge.baselinePaise ?? 0)}.`,
      actionLabel: "Review spending",
      actionTo: "/activity",
    });
  }

  if (repeatedBorrowingCount >= 2 && outstandingLiabilityPaise > 0 && suggestions.length < 3) {
    suggestions.push({
      id: "review-debt-pressure",
      title: "Plan peer debt repayments",
      detail: `You have ${repeatedBorrowingCount} borrowing records totaling ${formatINR(outstandingLiabilityPaise)} still owed.`,
      evidence: interestPaidPaise > 0 ? `Interest paid: ${formatINR(interestPaidPaise)}.` : "Tracked in Money.",
      actionLabel: "Open Money",
      actionTo: "/money",
    });
  }

  if (input.savingsRecommendation && input.wishReport && input.wishReport.activeCount > 0 && suggestions.length < 3) {
    const rec = input.savingsRecommendation;
    if (rec.canAffordToSave && rec.recommendedWeeklyPaise > 0) {
      suggestions.push({
        id: "optional-savings",
        title: "Optional savings capacity available",
        detail: `You can optionally set aside up to ${formatINR(rec.recommendedWeeklyPaise)} this week without affecting upcoming bills.`,
        evidence: rec.explanation,
        actionLabel: "Open WISH",
        actionTo: "/wish",
      });
    } else if (rec.mode === "pause") {
      suggestions.push({
        id: "pause-savings",
        title: "Keep cash available for now",
        detail: rec.explanation,
        evidence: `${input.wishReport.activeCount} active goal(s) · ${formatINR(input.wishReport.totalSavedPaise)} saved so far.`,
        actionLabel: "View WISH",
        actionTo: "/wish",
      });
    }
  }

  if (suggestions.length === 0 && hasSufficientData) {
    suggestions.push({
      id: "steady-tracking",
      title: "Keep your baseline current",
      detail: "Your recent inflows and essential spending look balanced. Update your balance check-in after payouts arrive.",
      evidence: `Gross earned ${formatINR(grossEarnedPaise)} · Net ${formatINR(netEarningsPaise)}.`,
      actionLabel: "Check in",
      actionTo: "/checkin",
    });
  }

  return {
    todayISO,
    isPartialHistory: Boolean(input.isPartialHistory),
    flow: {
      grossEarnedPaise,
      workExpensePaise,
      platformFeePaise,
      netEarningsPaise,
      personalExpensePaise,
      interestPaidPaise,
      nonEarnedInflowPaise,
      borrowedPaise,
      lentPaise,
      principalRepaidPaise,
      repaymentReceivedPaise,
      upcomingCommitmentsPaise,
      outstandingLiabilityPaise,
      receivablesPaise,
    },
    earnings: {
      grossEarnedPaise,
      workExpensePaise,
      platformFeePaise,
      netEarningsPaise,
      workCostRatioPercent,
      recentWeekEarnedPaise,
      priorWeekEarnedPaise,
      earningsChangePercent,
      activeEarningDays,
      bestEarningDay,
      weakestEarningDay,
      isIncompleteHistory,
    },
    spending,
    frequentSmallExpenses: spending.frequentSmallExpenses,
    debtPressure: {
      totalBorrowedPaise: borrowedPaise,
      totalLentPaise: lentPaise,
      principalRepaidPaise,
      interestPaidPaise,
      outstandingLiabilityPaise,
      receivablesPaise,
      repeatedBorrowingCount,
      upcomingDebtDuePaise,
    },
    story: {
      hasSufficientData,
      whatHappened,
      whyItHappened,
      stabilityImpact,
      nextConsideration,
    },
    suggestions: suggestions.slice(0, 3),
  };
}
