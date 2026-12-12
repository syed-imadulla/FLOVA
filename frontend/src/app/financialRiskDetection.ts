// =====================================================================
// FLOVA 2.0 | Phase 10.1: Deterministic Financial Risk Detection
// Pure, read-only risk assessment over FinancialIntelligenceSnapshot.
// Invariants:
//   - Never duplicates balance, runway, forecast, or debt calculations.
//   - Never fabricates risks from missing data.
//   - Never treats pending payouts or hypothetical money as confirmed cash.
//   - Never uses fixed percentage rules or shames the user.
// =====================================================================

import { formatINR } from "../lib/money";
import type { IncomeVariability, ISODate, Paise } from "../types/contracts";
import type { FinancialIntelligenceSnapshot } from "./financialIntelligence";

export type RiskCategory =
  | "cash_shortage"
  | "upcoming_commitment"
  | "income_instability"
  | "debt_pressure"
  | "low_buffer";

export type RiskSeverity = "critical" | "high" | "moderate" | "low";

export type OverallRiskLevel =
  | "critical"
  | "high"
  | "moderate"
  | "low"
  | "none"
  | "insufficient_data";

export type RiskConfidence = "high" | "moderate" | "low";

export interface DetectedFinancialRisk {
  id: string;
  category: RiskCategory;
  severity: RiskSeverity;
  title: string;
  description: string;
  evidence: string[];
  recommendedAction: string;
  confidence: RiskConfidence;
  relatedDate?: ISODate;
  relatedAmountPaise?: Paise;
}

export interface FinancialRiskAssessment {
  overallStatus: "healthy" | "watch" | "attention" | "insufficient_data";
  riskLevel: OverallRiskLevel;
  risks: DetectedFinancialRisk[];
  confidence: RiskConfidence;
  assessedAt: ISODate;
  missingInputs: string[];
  summary: string;
}

export interface RiskDetectionOptions {
  incomeVariability?: IncomeVariability;
}

const SEVERITY_RANK: Record<RiskSeverity, number> = {
  critical: 0,
  high: 1,
  moderate: 2,
  low: 3,
};

const CATEGORY_RANK: Record<RiskCategory, number> = {
  cash_shortage: 0,
  upcoming_commitment: 1,
  debt_pressure: 2,
  income_instability: 3,
  low_buffer: 4,
};

function diffDays(fromISO: ISODate, toISO: ISODate): number {
  const a = Date.parse(`${fromISO}T00:00:00Z`);
  const b = Date.parse(`${toISO}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
}

/**
 * Deterministically identifies, deduplicates, and prioritizes financial risks
 * exclusively from FinancialIntelligenceSnapshot and existing advisor intelligence.
 */
export function detectFinancialRisks(
  snapshot: FinancialIntelligenceSnapshot,
  options: RiskDetectionOptions = {}
): FinancialRiskAssessment {
  const assessedAt = snapshot.todayISO;

  if (
    snapshot.status === "unavailable" ||
    snapshot.status === "invalid_input" ||
    snapshot.confirmedCashPaise === null
  ) {
    const missing = snapshot.missingInputs.length
      ? snapshot.missingInputs
      : ["Balance check-in", "Daily essential estimates"];
    return {
      overallStatus: "insufficient_data",
      riskLevel: "insufficient_data",
      risks: [],
      confidence: "low",
      assessedAt,
      missingInputs: missing,
      summary: `Cannot assess financial risks reliably without: ${missing.join(", ")}.`,
    };
  }

  const confirmedCash = snapshot.confirmedCashPaise;
  const baseConfidence: RiskConfidence = snapshot.advisorBriefing.dataConfidence;
  const risks: DetectedFinancialRisk[] = [];

  const pendingPayoutsTotal = snapshot.runway.expectedPayouts.reduce(
    (s, p) => s + p.expected,
    0
  );

  // A. Cash Shortage Risk (deduplicated: confirmed shortage OR projected runway shortage)
  const stsShortfall = snapshot.safeToSpend?.shortfallPaise ?? 0;
  const firstShortfallDate = snapshot.runway.firstShortfallDate;
  const hasExistingCashShortage =
    confirmedCash <= 0 &&
    (snapshot.obligations.overdueCommitmentsPaise > 0 ||
      snapshot.obligations.upcomingCommitmentsUntilIncomePaise > 0);

  let hasCashShortageRisk = false;

  if (hasExistingCashShortage) {
    hasCashShortageRisk = true;
    const dueTotal =
      snapshot.obligations.overdueCommitmentsPaise +
      snapshot.obligations.upcomingCommitmentsUntilIncomePaise;
    risks.push({
      id: "cash-shortage-confirmed",
      category: "cash_shortage",
      severity: "critical",
      title: "Confirmed cash does not cover immediate obligations",
      description:
        "Your confirmed cash is ₹0 while bills or essential costs are due.",
      evidence: [
        `Confirmed cash: ${formatINR(confirmedCash)}`,
        `Due commitments: ${formatINR(dueTotal)}`,
        ...(pendingPayoutsTotal > 0
          ? [`Pending payouts (${formatINR(pendingPayoutsTotal)}) are excluded until received.`]
          : []),
      ],
      recommendedAction:
        "Protect essential daily living and work costs first, and pause discretionary spending until confirmed cash arrives.",
      confidence: baseConfidence,
      relatedAmountPaise: dueTotal,
    });
  } else if (firstShortfallDate !== null) {
    hasCashShortageRisk = true;
    const proj = snapshot.runway.projections.find((p) => p.date === firstShortfallDate);
    const deficitPaise = proj ? Math.abs(proj.closingBalancePaise) : stsShortfall;
    const daysAway = diffDays(assessedAt, firstShortfallDate);
    risks.push({
      id: "cash-shortage-projected",
      category: "cash_shortage",
      severity: daysAway <= 3 ? "critical" : "high",
      title: `Projected cash shortfall on ${firstShortfallDate}`,
      description:
        "At your current daily essential rate and scheduled bills, confirmed cash is projected to run out before new income is confirmed.",
      evidence: [
        `Confirmed cash: ${formatINR(confirmedCash)}`,
        ...(deficitPaise > 0 ? [`Projected shortfall: ${formatINR(deficitPaise)}`] : []),
        ...(snapshot.runway.runwayDays !== null
          ? [`Confirmed runway: ${snapshot.runway.runwayDays} day(s)`]
          : []),
        ...(pendingPayoutsTotal > 0
          ? [`Pending payouts (${formatINR(pendingPayoutsTotal)}) are not counted as cash.`]
          : []),
      ],
      recommendedAction:
        "Hold off on non-essential outflows and keep cash reserved for daily essentials and work costs.",
      confidence: baseConfidence,
      relatedDate: firstShortfallDate,
      ...(deficitPaise > 0 ? { relatedAmountPaise: deficitPaise } : {}),
    });
  } else if (stsShortfall > 0 && snapshot.safeToSpend?.status === "CONFIRMED") {
    hasCashShortageRisk = true;
    risks.push({
      id: "cash-shortage-horizon",
      category: "cash_shortage",
      severity: "high",
      title: "Tight cash before next expected income",
      description:
        "Confirmed cash is below the combined total of upcoming obligations and your safety cushion.",
      evidence: [
        `Confirmed cash: ${formatINR(confirmedCash)}`,
        `Safe-to-Spend gap: ${formatINR(stsShortfall)}`,
      ],
      recommendedAction:
        "Keep spending focused on essentials and upcoming bills until your next confirmed income arrives.",
      confidence: baseConfidence,
      relatedAmountPaise: stsShortfall,
    });
  }

  // B. Upcoming Commitment Risk (overdue bills OR uncovered imminent bills not already captured as sole cause)
  const overdueBills = snapshot.obligations.overdueCommitmentsPaise;
  const upcoming7d = snapshot.runway.upcomingCommitments
    .filter((c) => {
      const d = diffDays(assessedAt, c.dueDate);
      return d >= 0 && d <= 7;
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const upcoming7dTotal = upcoming7d.reduce((s, c) => s + c.amount, 0);

  if (overdueBills > 0) {
    risks.push({
      id: "upcoming-commitment-overdue",
      category: "upcoming_commitment",
      severity: "high",
      title: "Overdue commitments need attention",
      description: `You have ${formatINR(overdueBills)} in overdue bills or commitments.`,
      evidence: [
        `Overdue commitments: ${formatINR(overdueBills)}`,
        `Confirmed cash: ${formatINR(confirmedCash)}`,
      ],
      recommendedAction:
        "Review your overdue bills in Commitments and settle or reschedule them without compromising daily essentials.",
      confidence: baseConfidence,
      relatedAmountPaise: overdueBills,
    });
  } else if (
    upcoming7d.length > 0 &&
    !hasCashShortageRisk &&
    (confirmedCash < upcoming7dTotal || (snapshot.safeToSpendPaise ?? 0) <= upcoming7dTotal)
  ) {
    const nextBill = upcoming7d[0];
    risks.push({
      id: "upcoming-commitment-coverage",
      category: "upcoming_commitment",
      severity: confirmedCash < upcoming7dTotal ? "high" : "moderate",
      title: `Upcoming ${nextBill.title} due ${nextBill.dueDate}`,
      description:
        "Upcoming bills in the next 7 days take up most or all of your remaining Safe-to-Spend.",
      evidence: [
        `7-day commitments: ${formatINR(upcoming7dTotal)}`,
        `Next due: ${nextBill.title} (${formatINR(nextBill.amount)}) on ${nextBill.dueDate}`,
      ],
      recommendedAction: `Set aside ${formatINR(nextBill.amount)} for ${nextBill.title} before discretionary spending.`,
      confidence: baseConfidence,
      relatedDate: nextBill.dueDate,
      relatedAmountPaise: upcoming7dTotal,
    });
  }

  // C. Income Instability Risk (only when forecast or variability evidence exists; missing forecast is NOT a risk)
  const dailyEssentials = snapshot.runway.dailyEssentialExpensePaise ?? 0;
  const forecast = snapshot.incomeForecast;
  const weakForecast =
    Boolean(forecast?.hasSufficientData) &&
    dailyEssentials > 0 &&
    (forecast?.netConservativePaise ?? 0) < dailyEssentials * 7;

  const variability = options.incomeVariability;
  const highVariability =
    variability === "unpredictable" ||
    variability === "intermittent" ||
    variability === "seasonal" ||
    (variability === "variable" &&
      snapshot.moneyFlow?.earnings.earningsChangePercent !== null &&
      snapshot.moneyFlow?.earnings.earningsChangePercent !== undefined &&
      snapshot.moneyFlow.earnings.earningsChangePercent <= -20);

  if (weakForecast || highVariability) {
    const gapPaise =
      weakForecast && forecast
        ? Math.max(0, dailyEssentials * 7 - Math.max(0, forecast.netConservativePaise))
        : undefined;
    const evidence: string[] = [];
    if (weakForecast && forecast) {
      evidence.push(
        `Conservative 7-day net forecast: ${formatINR(forecast.netConservativePaise)} vs. 7-day essentials ${formatINR(dailyEssentials * 7)}`
      );
    }
    if (variability && variability !== "regular") {
      evidence.push(`Income pattern: ${variability}`);
    }
    if (
      snapshot.moneyFlow?.earnings.earningsChangePercent !== null &&
      snapshot.moneyFlow?.earnings.earningsChangePercent !== undefined
    ) {
      evidence.push(
        `Recent vs. prior week earnings: ${snapshot.moneyFlow.earnings.earningsChangePercent}%`
      );
    }

    risks.push({
      id: "income-instability",
      category: "income_instability",
      severity: weakForecast && (hasCashShortageRisk || upcoming7dTotal > 0) ? "high" : "moderate",
      title: "Irregular or softer income period ahead",
      description:
        "Your recent earning pattern or conservative forecast suggests lower or uneven cash inflow relative to weekly essentials.",
      evidence,
      recommendedAction:
        "Keep a conservative cushion during stronger days and avoid committing to non-essential outflows.",
      confidence: forecast?.hasSufficientData ? "high" : "moderate",
      ...(gapPaise !== undefined && gapPaise > 0 ? { relatedAmountPaise: gapPaise } : {}),
    });
  }

  // D. Debt Pressure Risk (reuses debtPlan & advisorBriefing.repeatedBorrowing; never recommends unsafe repayments)
  const debtPlan = snapshot.debtPlan;
  const repeated = snapshot.advisorBriefing.repeatedBorrowing;

  if (repeated.status === "detected") {
    risks.push({
      id: "debt-repeated-borrowing",
      category: "debt_pressure",
      severity: "high",
      title: "Repeated borrowing pattern detected",
      description: repeated.summary,
      evidence: [
        `New borrowings in last 30 days: ${repeated.newBorrowingCount30d}`,
        ...(repeated.borrowedDuringShortfall ? ["Borrowing occurred alongside a cash shortfall."] : []),
        ...(repeated.borrowedAfterRepayment ? ["New borrowing followed an earlier repayment."] : []),
      ],
      recommendedAction:
        "Focus on stabilizing essential cash flow and building a small reserve before increasing debt repayments.",
      confidence: baseConfidence,
      ...(debtPlan && debtPlan.totalOwedPaise > 0
        ? { relatedAmountPaise: debtPlan.totalOwedPaise }
        : {}),
    });
  }

  if (
    debtPlan &&
    debtPlan.totalOwedPaise > 0 &&
    (debtPlan.hasInsufficientFunds ||
      debtPlan.overdueTotalPaise > 0 ||
      snapshot.obligations.debtPressureLevel === "high")
  ) {
    risks.push({
      id: "debt-repayment-pressure",
      category: "debt_pressure",
      severity:
        debtPlan.overdueTotalPaise > 0 || debtPlan.hasInsufficientFunds
          ? "high"
          : "moderate",
      title: "Debt obligations are pressuring available liquidity",
      description: debtPlan.hasInsufficientFunds
        ? "Your current confirmed cash cannot safely cover full debt repayment alongside essential expenses."
        : "Overdue or high-ratio debt obligations require careful pacing so essentials stay protected.",
      evidence: [
        `Total debt owed: ${formatINR(debtPlan.totalOwedPaise)}`,
        ...(debtPlan.overdueTotalPaise > 0
          ? [`Overdue debt: ${formatINR(debtPlan.overdueTotalPaise)}`]
          : []),
        `Debt pressure: ${snapshot.obligations.debtPressureLevel}`,
      ],
      recommendedAction: debtPlan.hasInsufficientFunds
        ? "Protect essential living and work expenses first; repay only what remains safely affordable."
        : `Consider pacing repayments at around ${formatINR(debtPlan.recommendedDailySetAsidePaise)}/day while keeping essentials covered.`,
      confidence: baseConfidence,
      relatedAmountPaise: debtPlan.totalOwedPaise,
    });
  }

  // E. Low Financial Buffer Risk (strictly uses configured safetyCushionPaise / firstBufferShortfallDate / financialHealth)
  const cushion = snapshot.safetyCushionPaise;
  const bufferDipDate = snapshot.runway.firstBufferShortfallDate;
  const bufferIndicator = snapshot.financialHealth?.indicators.find(
    (i) => i.id === "buffer_adequacy"
  );

  if (bufferDipDate !== null && !hasCashShortageRisk) {
    risks.push({
      id: "low-buffer-dip",
      category: "low_buffer",
      severity: "moderate",
      title: `Projected to dip into safety cushion on ${bufferDipDate}`,
      description:
        "Confirmed cash stays above ₹0, but upcoming essentials and bills are projected to reduce your configured safety cushion.",
      evidence: [
        `Configured safety cushion: ${formatINR(cushion)}`,
        `Confirmed cash: ${formatINR(confirmedCash)}`,
      ],
      recommendedAction:
        "Try keeping discretionary spending light until your next confirmed earning rebuilds your cushion.",
      confidence: baseConfidence,
      relatedDate: bufferDipDate,
      relatedAmountPaise: cushion,
    });
  } else if (cushion > 0 && confirmedCash < cushion && !hasCashShortageRisk) {
    risks.push({
      id: "low-buffer-below-cushion",
      category: "low_buffer",
      severity: "moderate",
      title: "Confirmed cash is below your safety cushion",
      description:
        "Your confirmed cash is currently below the emergency cushion you configured.",
      evidence: [
        `Confirmed cash: ${formatINR(confirmedCash)}`,
        `Safety cushion target: ${formatINR(cushion)}`,
      ],
      recommendedAction:
        "Gradually rebuild your cushion from surplus earnings once essentials and dated bills are covered.",
      confidence: baseConfidence,
      relatedAmountPaise: cushion - confirmedCash,
    });
  } else if (
    cushion === 0 &&
    bufferIndicator?.status === "attention" &&
    !hasCashShortageRisk
  ) {
    risks.push({
      id: "low-buffer-unconfigured",
      category: "low_buffer",
      severity: "low",
      title: "No safety cushion configured yet",
      description: bufferIndicator.explanation,
      evidence: [`Safety cushion: ${formatINR(0)}`],
      recommendedAction:
        (snapshot.runway.dailyEssentialExpensePaise ?? 0) > 0
          ? `Start safety money from Home: a first goal of ${formatINR((snapshot.runway.dailyEssentialExpensePaise ?? 0) * 7)} (one week of your usual spending). Keep a little from each good day.`
          : "Start safety money from Home. Log a few days of spending so FLOVA can work out how much you need.",
      confidence: baseConfidence,
    });
  }

  // Deterministic deduplication by id & prioritization
  const dedupedMap = new Map<string, DetectedFinancialRisk>();
  for (const r of risks) {
    if (!dedupedMap.has(r.id)) dedupedMap.set(r.id, r);
  }
  const sortedRisks = Array.from(dedupedMap.values()).sort((a, b) => {
    const sevDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sevDiff !== 0) return sevDiff;
    const catDiff = CATEGORY_RANK[a.category] - CATEGORY_RANK[b.category];
    if (catDiff !== 0) return catDiff;
    return a.id.localeCompare(b.id);
  });

  const riskLevel: OverallRiskLevel =
    sortedRisks.length === 0 ? "none" : sortedRisks[0].severity;

  const overallStatus: FinancialRiskAssessment["overallStatus"] =
    riskLevel === "critical" || riskLevel === "high"
      ? "attention"
      : riskLevel === "moderate" || riskLevel === "low"
        ? "watch"
        : "healthy";

  const summary =
    sortedRisks.length === 0
      ? "No immediate financial risks detected from your confirmed cash, bills, and obligations."
      : `${sortedRisks.length} financial risk${sortedRisks.length === 1 ? "" : "s"} identified; highest priority: ${sortedRisks[0].title}.`;

  return {
    overallStatus,
    riskLevel,
    risks: sortedRisks,
    confidence: baseConfidence,
    assessedAt,
    missingInputs: snapshot.missingInputs,
    summary,
  };
}
