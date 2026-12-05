// =====================================================================
// FLOVA Statistical Income Forecasting Engine (Owner: M3 / Phase 15 & Phase 2)
// Projects future earnings based on historical confirmed income, actual
// observation period, work-related expenses, and earning variability.
// Invariant: Expected payouts and predicted earnings remain strictly separate.
// =====================================================================

import type { Paise, Transaction, Payout } from "../types/contracts";
import { toPaise } from "../lib/money";

export interface IncomeForecastInput {
  transactions: Array<
    Partial<Transaction> & {
      id: string;
      type: "income" | "expense";
      amountPaise: Paise;
      date: string;
      inflowCategory?: Transaction["inflow_category"];
    }
  >;
  payouts?: Payout[];
  forecastHorizonDays?: 7 | 14 | 30;
  /** Optional fallback daily work expense (paise) when historical work expenses are absent. */
  dailyWorkEstimatePaise?: Paise | null;
}

export interface IncomeForecastResult {
  hasSufficientData: boolean;
  forecastPeriodDays: number;
  expectedPaise: Paise;
  conservativePaise: Paise;
  realisticPaise: Paise;
  estimatedWorkExpensePaise: Paise;
  netConservativePaise: number;
  netRealisticPaise: number;
  lowerBoundPaise: Paise;
  upperBoundPaise: Paise;
  confidence: "high" | "moderate" | "low" | "insufficient";
  averageDailyIncomePaise: Paise;
  historicalSampleCount: number;
  observationDays: number;
  assumptions: string[];
  dataSummary: string;
}

function diffDaysInclusive(minISO: string, maxISO: string): number {
  const a = Date.parse(`${minISO}T00:00:00Z`);
  const b = Date.parse(`${maxISO}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 1;
  return Math.max(1, Math.round((b - a) / 86400000) + 1);
}

/**
 * Projects future earnings using historical confirmed income records.
 */
export function generateIncomeForecast(input: IncomeForecastInput): IncomeForecastResult {
  const { transactions, forecastHorizonDays = 7 } = input;

  // Filter only personal confirmed EARNED income transactions.
  // Non-earned inflows (family_support, pocket_money, gift, donation) are excluded.
  const incomeRecords = transactions.filter((t) => {
    if (t.type !== "income") return false;
    if (t.ownership && t.ownership !== "mine") return false;
    const inflowCat = t.inflowCategory ?? t.inflow_category ?? "earned";
    return inflowCat === "earned";
  });

  // Historical work-related expenses for net earnings projection
  const workExpenses = transactions.filter(
    (t) =>
      t.type === "expense" &&
      (!t.ownership || t.ownership === "mine") &&
      (t.expense_type === "work")
  );
  const totalWorkExpensePaise = workExpenses.reduce(
    (acc, t) => acc + (t.amountPaise ?? (t.amount ? toPaise(t.amount) : 0)),
    0
  );

  if (incomeRecords.length < 3) {
    const estWork =
      totalWorkExpensePaise > 0
        ? totalWorkExpensePaise
        : input.dailyWorkEstimatePaise && input.dailyWorkEstimatePaise > 0
          ? input.dailyWorkEstimatePaise * forecastHorizonDays
          : 0;
    return {
      hasSufficientData: false,
      forecastPeriodDays: forecastHorizonDays,
      expectedPaise: 0,
      conservativePaise: 0,
      realisticPaise: 0,
      estimatedWorkExpensePaise: estWork,
      netConservativePaise: -estWork,
      netRealisticPaise: -estWork,
      lowerBoundPaise: 0,
      upperBoundPaise: 0,
      confidence: "insufficient",
      averageDailyIncomePaise: 0,
      historicalSampleCount: incomeRecords.length,
      observationDays: 0,
      assumptions: [
        "At least 3 confirmed earned-income entries are required before projecting earnings.",
        "Non-earned inflows (gifts, family support) and borrowing are excluded.",
      ],
      dataSummary: "Need at least 3 confirmed income entries to generate a realistic earning forecast.",
    };
  }

  // Group by date to find daily averages and actual observation span
  const dateTotals: Record<string, number> = {};
  const allDates: string[] = [];
  let totalHistoricalIncomePaise = 0;

  for (const t of incomeRecords) {
    const d = t.date || t.transaction_date || "unknown";
    const amt = t.amountPaise ?? (t.amount ? toPaise(t.amount) : 0);
    totalHistoricalIncomePaise += amt;
    dateTotals[d] = (dateTotals[d] || 0) + amt;
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) allDates.push(d);
  }
  for (const w of workExpenses) {
    const d = w.date || w.transaction_date || "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) allDates.push(d);
  }

  allDates.sort();
  const observationDays =
    allDates.length >= 2
      ? diffDaysInclusive(allDates[0], allDates[allDates.length - 1])
      : Math.max(1, Object.keys(dateTotals).length);

  const dailyAmounts = Object.values(dateTotals).sort((a, b) => a - b);
  const activeDaysCount = dailyAmounts.length;
  const meanDailyPaise = Math.round(totalHistoricalIncomePaise / Math.max(1, activeDaysCount));

  // Conservative low-income daily rate: 25th percentile of active earning days (never assumes peak week repeats)
  const p25Index = Math.floor((dailyAmounts.length - 1) * 0.25);
  const conservativeDailyPaise = dailyAmounts[p25Index] ?? meanDailyPaise;

  // Variance and standard deviation across active earning days
  let varianceSum = 0;
  for (const amt of dailyAmounts) {
    varianceSum += Math.pow(amt - meanDailyPaise, 2);
  }
  const stdDevPaise = Math.round(Math.sqrt(varianceSum / Math.max(1, activeDaysCount)));

  // Active-days ratio uses actual observation period (bounded to [0.3, 1.0])
  const observedWindow = Math.max(observationDays, activeDaysCount);
  const rawRatio = observedWindow > 0 ? activeDaysCount / observedWindow : 0.7;
  const activeDaysRatio = Math.min(1.0, Math.max(0.3, rawRatio));
  const projectedActiveDays = Math.max(1, Math.round(forecastHorizonDays * activeDaysRatio));

  const expectedPaise = meanDailyPaise * projectedActiveDays;
  const marginPaise = Math.round(stdDevPaise * Math.sqrt(projectedActiveDays));

  const lowerBoundPaise = Math.max(0, expectedPaise - marginPaise);
  const upperBoundPaise = expectedPaise + marginPaise;

  // Conservative low-income forecast: minimum of p25-scaled week and lower statistical bound
  const p25Projected = conservativeDailyPaise * projectedActiveDays;
  const conservativePaise = Math.max(0, Math.min(p25Projected, lowerBoundPaise > 0 ? lowerBoundPaise : p25Projected));
  const realisticPaise = expectedPaise;

  // Work expense projection over the horizon
  const avgDailyWorkPaise =
    totalWorkExpensePaise > 0
      ? Math.round(totalWorkExpensePaise / Math.max(1, observationDays))
      : input.dailyWorkEstimatePaise && input.dailyWorkEstimatePaise > 0
        ? input.dailyWorkEstimatePaise
        : 0;
  const estimatedWorkExpensePaise = avgDailyWorkPaise * forecastHorizonDays;
  const netConservativePaise = conservativePaise - estimatedWorkExpensePaise;
  const netRealisticPaise = realisticPaise - estimatedWorkExpensePaise;

  const coefficientOfVariation = meanDailyPaise > 0 ? stdDevPaise / meanDailyPaise : 1.0;
  let confidence: "high" | "moderate" | "low" = "moderate";
  if (activeDaysCount >= 7 && coefficientOfVariation < 0.35) {
    confidence = "high";
  } else if (coefficientOfVariation > 0.75 || activeDaysCount < 4) {
    confidence = "low";
  }

  const assumptions = [
    `Observed ${incomeRecords.length} earned entries over ${observationDays} day(s) (${activeDaysCount} active earning day(s)).`,
    `Conservative scenario uses your lower-quartile earning rate rather than peak days.`,
    estimatedWorkExpensePaise > 0
      ? `Deducts estimated work expenses (₹${Math.round(estimatedWorkExpensePaise / 100).toLocaleString("en-IN")}) to show net earnings.`
      : `No historical work expenses found; net equals gross estimate.`,
    `Excludes family support, gifts, borrowing, and pending payouts from confirmed cash.`,
  ];

  return {
    hasSufficientData: true,
    forecastPeriodDays: forecastHorizonDays,
    expectedPaise,
    conservativePaise,
    realisticPaise,
    estimatedWorkExpensePaise,
    netConservativePaise,
    netRealisticPaise,
    lowerBoundPaise,
    upperBoundPaise,
    confidence,
    averageDailyIncomePaise: meanDailyPaise,
    historicalSampleCount: incomeRecords.length,
    observationDays,
    assumptions,
    dataSummary: `Based on ${incomeRecords.length} recorded payments across ${activeDaysCount} active earning days (${observationDays}-day span).`,
  };
}
