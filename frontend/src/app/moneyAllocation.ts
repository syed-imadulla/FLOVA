// =====================================================================
// FLOVA 2.0 | Phase 9.2: Deterministic Money Allocation Engine
// Pure, integer-paise waterfall allocator over FinancialIntelligenceSnapshot.
// Invariants:
//   - Never uses fixed percentages (no 50/30/20 or arbitrary rules).
//   - Never treats pending payouts or borrowing as earned/available cash.
//   - Never mutates DB, creates transactions, or moves money automatically.
//   - For complete allocations: sum(buckets) === allocatablePaise.
// =====================================================================

import { calculateAdaptiveBuffer } from "../engine/adaptiveBuffer";
import { formatINR } from "../lib/money";
import type { Paise } from "../types/contracts";
import type { FinancialIntelligenceSnapshot } from "./financialIntelligence";

export type AllocationBucketKey =
  | "essentials"
  | "upcoming_commitments"
  | "debt_repayment"
  | "low_income_reserve"
  | "flexible_money";

export type AllocationMoneySource = "existing_confirmed" | "hypothetical_incoming";

export type AllocationStatus =
  | "allocated"
  | "insufficient_data"
  | "pending_payout_blocked"
  | "ambiguous_source"
  | "invalid_input";

export type AllocationConfidence = "high" | "moderate" | "low";

export interface AllocationBucket {
  key: AllocationBucketKey;
  label: string;
  amountPaise: Paise;
  explanation: string;
  supportingFacts: string[];
  isOverridden: boolean;
}

export interface MoneyAllocationOptions {
  /** Whether the amount is already in confirmed cash or is hypothetical/unrecorded incoming money. */
  moneySource?: AllocationMoneySource;
  /** Planning horizon in days (defaults to snapshot's planningHorizonDays or 7). */
  horizonDays?: number;
  /** Set true if the amount refers to an unsettled/pending payout (blocked from allocation). */
  isPendingPayout?: boolean;
  /** Set true if the amount is borrowed money (flagged so it is never treated as earned income). */
  isBorrowedMoney?: boolean;
  /** Optional unexpected or job-specific extra expense (e.g., medical bill or repair materials). */
  extraExpensePaise?: Paise;
  /** Set true if extraExpensePaise was already recorded in confirmed cash (prevents double deduction). */
  extraExpenseAlreadyRecorded?: boolean;
  extraExpenseLabel?: string;
  /** Optional user overrides in paise for hypothetical recalculation. */
  customOverridesPaise?: Partial<Record<AllocationBucketKey, Paise>>;
}

export interface MoneyAllocationResult {
  status: AllocationStatus;
  moneySource: AllocationMoneySource | null;
  isProjection: boolean;
  requestedAmountPaise: Paise;
  allocatablePaise: Paise;
  horizonDays: number;
  confidence: AllocationConfidence;
  missingInputs: string[];
  warnings: string[];
  buckets: Record<AllocationBucketKey, AllocationBucket>;
  orderedBuckets: AllocationBucket[];
  optionalWishSuggestion: {
    goalTitle: string;
    suggestedPaise: Paise;
    note: string;
  } | null;
  summary: string;
  supportingFacts: string[];
}

const BUCKET_LABELS: Record<AllocationBucketKey, string> = {
  essentials: "Essentials (living & work)",
  upcoming_commitments: "Upcoming commitments",
  debt_repayment: "Affordable debt repayment",
  low_income_reserve: "Low-income safety reserve",
  flexible_money: "Flexible money",
};

const WATERFALL_ORDER: AllocationBucketKey[] = [
  "essentials",
  "upcoming_commitments",
  "debt_repayment",
  "low_income_reserve",
  "flexible_money",
];

function emptyBuckets(): Record<AllocationBucketKey, AllocationBucket> {
  return {
    essentials: {
      key: "essentials",
      label: BUCKET_LABELS.essentials,
      amountPaise: 0,
      explanation: "No allocation computed.",
      supportingFacts: [],
      isOverridden: false,
    },
    upcoming_commitments: {
      key: "upcoming_commitments",
      label: BUCKET_LABELS.upcoming_commitments,
      amountPaise: 0,
      explanation: "No allocation computed.",
      supportingFacts: [],
      isOverridden: false,
    },
    debt_repayment: {
      key: "debt_repayment",
      label: BUCKET_LABELS.debt_repayment,
      amountPaise: 0,
      explanation: "No allocation computed.",
      supportingFacts: [],
      isOverridden: false,
    },
    low_income_reserve: {
      key: "low_income_reserve",
      label: BUCKET_LABELS.low_income_reserve,
      amountPaise: 0,
      explanation: "No allocation computed.",
      supportingFacts: [],
      isOverridden: false,
    },
    flexible_money: {
      key: "flexible_money",
      label: BUCKET_LABELS.flexible_money,
      amountPaise: 0,
      explanation: "No allocation computed.",
      supportingFacts: [],
      isOverridden: false,
    },
  };
}

function makeNonAllocatedResult(params: {
  status: Exclude<AllocationStatus, "allocated">;
  moneySource: AllocationMoneySource | null;
  requestedAmountPaise: Paise;
  horizonDays: number;
  missingInputs?: string[];
  warnings?: string[];
  summary: string;
  supportingFacts?: string[];
}): MoneyAllocationResult {
  const buckets = emptyBuckets();
  return {
    status: params.status,
    moneySource: params.moneySource,
    isProjection: params.moneySource === "hypothetical_incoming",
    requestedAmountPaise: params.requestedAmountPaise,
    allocatablePaise: 0,
    horizonDays: params.horizonDays,
    confidence: "low",
    missingInputs: params.missingInputs ?? [],
    warnings: params.warnings ?? [],
    buckets,
    orderedBuckets: WATERFALL_ORDER.map((k) => buckets[k]),
    optionalWishSuggestion: null,
    summary: params.summary,
    supportingFacts: params.supportingFacts ?? [],
  };
}

/**
 * Deterministically allocates incoming or existing confirmed money across 5 adaptive
 * stability buckets without fixed percentages or database mutations.
 */
export function allocateIncomingMoney(
  amountPaise: Paise,
  snapshot: FinancialIntelligenceSnapshot,
  options: MoneyAllocationOptions = {}
): MoneyAllocationResult {
  const horizonDays = Math.max(
    1,
    Math.floor(options.horizonDays ?? snapshot.safeToSpend?.planningHorizonDays ?? 7)
  );

  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    return makeNonAllocatedResult({
      status: "invalid_input",
      moneySource: options.moneySource ?? null,
      requestedAmountPaise: Number.isFinite(amountPaise) ? Math.floor(amountPaise) : 0,
      horizonDays,
      warnings: ["Provide a positive whole-paise amount to allocate."],
      summary: "Enter a valid positive amount to plan your allocation.",
    });
  }

  if (options.isPendingPayout) {
    return makeNonAllocatedResult({
      status: "pending_payout_blocked",
      moneySource: options.moneySource ?? null,
      requestedAmountPaise: amountPaise,
      horizonDays,
      warnings: [
        "Pending payouts are not confirmed cash yet and cannot be allocated until received.",
      ],
      summary: `Your ${formatINR(amountPaise)} pending payout is not confirmed cash yet. Wait until it arrives before allocating it.`,
    });
  }

  if (!options.moneySource) {
    return makeNonAllocatedResult({
      status: "ambiguous_source",
      moneySource: null,
      requestedAmountPaise: amountPaise,
      horizonDays,
      warnings: [
        "Specify whether this amount is already in your confirmed cash or is newly received money not yet recorded.",
      ],
      summary: `Is this ${formatINR(amountPaise)} already included in your confirmed cash, or is it new money not yet recorded?`,
    });
  }

  const dailyEssentialPaise = snapshot.runway.dailyEssentialExpensePaise;
  if (
    snapshot.status !== "ready" ||
    snapshot.confirmedCashPaise === null ||
    dailyEssentialPaise === null
  ) {
    const missing = snapshot.missingInputs.length
      ? snapshot.missingInputs
      : ["Balance check-in", "Daily essential estimates"];
    return makeNonAllocatedResult({
      status: "insufficient_data",
      moneySource: options.moneySource,
      requestedAmountPaise: amountPaise,
      horizonDays,
      missingInputs: missing,
      warnings: [
        `Missing required baseline: ${missing.join(", ")}.`,
      ],
      summary: `FLOVA needs ${missing.join(", ")} before recommending a reliable allocation for ${formatINR(amountPaise)}.`,
    });
  }

  const warnings: string[] = [];
  const isProjection = options.moneySource === "hypothetical_incoming";

  if (options.isBorrowedMoney) {
    warnings.push(
      "Borrowed money is a liability to repay, not earned income. Protect essentials and plan repayment carefully."
    );
  }

  let allocatablePaise: Paise;
  let priorCashPaise: Paise;

  if (options.moneySource === "existing_confirmed") {
    const confirmed = Math.max(0, snapshot.confirmedCashPaise);
    allocatablePaise = Math.min(amountPaise, confirmed);
    priorCashPaise = Math.max(0, confirmed - allocatablePaise);
    if (confirmed === 0) {
      warnings.push("Your confirmed cash is currently ₹0, so ₹0 is available to allocate.");
    } else if (amountPaise > confirmed) {
      warnings.push(
        `You requested ${formatINR(amountPaise)}, but only ${formatINR(confirmed)} is confirmed cash. Allocation is capped at ${formatINR(confirmed)}.`
      );
    }
    warnings.push(
      "This is a plan for your current confirmed available cash, not deposit-level tracking."
    );
  } else {
    allocatablePaise = amountPaise;
    priorCashPaise = Math.max(0, snapshot.confirmedCashPaise);
  }

  // Account for optional extra expense (e.g., medical or mechanic materials) exactly once
  const validExtraExpense =
    !options.extraExpenseAlreadyRecorded &&
    options.extraExpensePaise !== undefined &&
    Number.isSafeInteger(options.extraExpensePaise) &&
    options.extraExpensePaise > 0
      ? options.extraExpensePaise
      : 0;

  if (options.extraExpenseAlreadyRecorded && (options.extraExpensePaise ?? 0) > 0) {
    warnings.push(
      "Your extra expense is already reflected in confirmed cash, so it was not deducted a second time."
    );
  }

  // 1. Essentials need (living + work over horizon + unrecorded extra expense)
  const baseEssentialsNeed = dailyEssentialPaise * horizonDays;
  const totalEssentialsNeed = baseEssentialsNeed + validExtraExpense;
  const priorCoveredEssentials = Math.min(priorCashPaise, totalEssentialsNeed);
  let priorLeft = priorCashPaise - priorCoveredEssentials;
  const uncoveredEssentialsNeed = totalEssentialsNeed - priorCoveredEssentials;

  // 2. Commitments need (overdue < today + upcoming within horizon, strictly disjoint)
  const overdueCommitments = snapshot.obligations.overdueCommitmentsPaise;
  const upcomingCommitments = snapshot.obligations.upcomingCommitmentsUntilIncomePaise;
  const totalCommitmentsNeed = overdueCommitments + upcomingCommitments;
  const priorCoveredCommitments = Math.min(priorLeft, totalCommitmentsNeed);
  priorLeft -= priorCoveredCommitments;
  const uncoveredCommitmentsNeed = totalCommitmentsNeed - priorCoveredCommitments;

  // 3. Urgent & affordable debt target (never treats entire debt as immediately payable unless urgent & small)
  const debtPlan = snapshot.debtPlan;
  let debtTargetPaise = 0;
  if (debtPlan && debtPlan.totalOwedPaise > 0) {
    const urgentDebtPaise = debtPlan.obligations
      .filter((o) => o.urgency === "overdue" || o.urgency === "due_soon")
      .reduce((sum, o) => sum + o.remainingAmountPaise, 0);
    const horizonSetAside = debtPlan.recommendedDailySetAsidePaise * horizonDays;
    debtTargetPaise = Math.min(
      debtPlan.totalOwedPaise,
      urgentDebtPaise > 0 ? urgentDebtPaise : horizonSetAside
    );
  }

  // 4. Low-income safety reserve (cushion gap + conservative weak-week / variability increment, never double-counting essentials/bills)
  const adaptive = calculateAdaptiveBuffer({
    dailyLivingEstimatePaise: dailyEssentialPaise,
    dailyWorkEstimatePaise: 0,
    commitments: [],
    horizonDaysOverride: horizonDays,
  });
  const weakWeekGap =
    snapshot.incomeForecast?.hasSufficientData &&
    snapshot.incomeForecast.netConservativePaise < dailyEssentialPaise * 7
      ? Math.max(0, dailyEssentialPaise * 7 - Math.max(0, snapshot.incomeForecast.netConservativePaise))
      : 0;
  const variabilityIncrement =
    weakWeekGap === 0 && snapshot.safetyCushionPaise === 0
      ? Math.max(0, adaptive.essentialDailyCostPaise * 2) // 2-day precautionary increment when no cushion is set
      : 0;
  const reserveTargetPaise = Math.max(
    snapshot.safetyCushionPaise,
    weakWeekGap + variabilityIncrement
  );
  const priorCoveredReserve = Math.min(priorLeft, reserveTargetPaise);
  const uncoveredReserveNeed = Math.max(0, reserveTargetPaise - priorCoveredReserve);

  // Baseline waterfall allocation
  let rem = allocatablePaise;
  const baseAmounts: Record<AllocationBucketKey, Paise> = {
    essentials: 0,
    upcoming_commitments: 0,
    debt_repayment: 0,
    low_income_reserve: 0,
    flexible_money: 0,
  };

  baseAmounts.essentials = Math.min(rem, uncoveredEssentialsNeed);
  rem -= baseAmounts.essentials;

  baseAmounts.upcoming_commitments = Math.min(rem, uncoveredCommitmentsNeed);
  rem -= baseAmounts.upcoming_commitments;

  baseAmounts.debt_repayment = Math.min(rem, debtTargetPaise);
  rem -= baseAmounts.debt_repayment;

  baseAmounts.low_income_reserve = Math.min(rem, uncoveredReserveNeed);
  rem -= baseAmounts.low_income_reserve;

  baseAmounts.flexible_money = rem;

  // Apply user overrides deterministically (if any)
  const finalAmounts: Record<AllocationBucketKey, Paise> = { ...baseAmounts };
  const overriddenKeys = new Set<AllocationBucketKey>();

  if (options.customOverridesPaise) {
    let overrideSum = 0;
    for (const key of WATERFALL_ORDER) {
      const val = options.customOverridesPaise[key];
      if (val !== undefined) {
        if (!Number.isSafeInteger(val) || val < 0) {
          warnings.push(`Ignored invalid override for ${BUCKET_LABELS[key]}.`);
          continue;
        }
        const clamped = Math.min(val, Math.max(0, allocatablePaise - overrideSum));
        if (clamped < val) {
          warnings.push(
            `Override for ${BUCKET_LABELS[key]} (${formatINR(val)}) exceeded remaining pool and was capped at ${formatINR(clamped)}.`
          );
        }
        finalAmounts[key] = clamped;
        overriddenKeys.add(key);
        overrideSum += clamped;
      }
    }

    let poolLeft = Math.max(0, allocatablePaise - overrideSum);
    const nonOverridden = WATERFALL_ORDER.filter((k) => !overriddenKeys.has(k));

    // Refill non-overridden buckets in priority order
    const targets: Record<AllocationBucketKey, Paise> = {
      essentials: uncoveredEssentialsNeed,
      upcoming_commitments: uncoveredCommitmentsNeed,
      debt_repayment: debtTargetPaise,
      low_income_reserve: uncoveredReserveNeed,
      flexible_money: poolLeft,
    };

    for (let i = 0; i < nonOverridden.length; i++) {
      const k = nonOverridden[i];
      if (i === nonOverridden.length - 1) {
        finalAmounts[k] = poolLeft;
        poolLeft = 0;
      } else {
        const take = Math.min(poolLeft, targets[k]);
        finalAmounts[k] = take;
        poolLeft -= take;
      }
    }

    // Safety warnings if overrides compromised essentials or commitments
    if (finalAmounts.essentials < baseAmounts.essentials) {
      warnings.push(
        `Warning: Your override leaves a ${formatINR(baseAmounts.essentials - finalAmounts.essentials)} shortfall in essential living and work expenses.`
      );
    }
    if (finalAmounts.upcoming_commitments < baseAmounts.upcoming_commitments) {
      warnings.push(
        `Warning: Your override leaves a ${formatINR(baseAmounts.upcoming_commitments - finalAmounts.upcoming_commitments)} shortfall for upcoming commitments.`
      );
    }
  }

  // Build bucket explanations and supporting facts
  const extraLabel = options.extraExpenseLabel?.trim() || "extra expense";
  const buckets: Record<AllocationBucketKey, AllocationBucket> = {
    essentials: {
      key: "essentials",
      label: BUCKET_LABELS.essentials,
      amountPaise: finalAmounts.essentials,
      isOverridden: overriddenKeys.has("essentials"),
      explanation:
        finalAmounts.essentials > 0
          ? `Protects ${horizonDays}-day essential living and work costs${validExtraExpense > 0 ? ` plus ${formatINR(validExtraExpense)} for ${extraLabel}` : ""}.`
          : "Your existing confirmed cash already covers essential expenses for this horizon.",
      supportingFacts: [
        `Daily essential rate: ${formatINR(dailyEssentialPaise)}/day (${horizonDays}d = ${formatINR(baseEssentialsNeed)})`,
        ...(validExtraExpense > 0 ? [`Unrecorded ${extraLabel}: ${formatINR(validExtraExpense)}`] : []),
      ],
    },
    upcoming_commitments: {
      key: "upcoming_commitments",
      label: BUCKET_LABELS.upcoming_commitments,
      amountPaise: finalAmounts.upcoming_commitments,
      isOverridden: overriddenKeys.has("upcoming_commitments"),
      explanation:
        finalAmounts.upcoming_commitments > 0
          ? `Reserves cash for ${overdueCommitments > 0 ? "overdue and " : ""}upcoming bills due in this window.`
          : totalCommitmentsNeed > 0
            ? "Existing confirmed cash covers your upcoming commitments."
            : "No overdue or upcoming commitments due in this horizon.",
      supportingFacts: [
        ...(overdueCommitments > 0 ? [`Overdue commitments: ${formatINR(overdueCommitments)}`] : []),
        ...(upcomingCommitments > 0 ? [`Upcoming commitments: ${formatINR(upcomingCommitments)}`] : []),
      ],
    },
    debt_repayment: {
      key: "debt_repayment",
      label: BUCKET_LABELS.debt_repayment,
      amountPaise: finalAmounts.debt_repayment,
      isOverridden: overriddenKeys.has("debt_repayment"),
      explanation:
        finalAmounts.debt_repayment > 0
          ? "Affordable debt repayment after protecting essentials and dated bills."
          : debtPlan && debtPlan.totalOwedPaise > 0
            ? "Paused so essentials and upcoming commitments stay protected first."
            : "No active debt obligations recorded.",
      supportingFacts: [
        ...(debtPlan && debtPlan.totalOwedPaise > 0
          ? [`Total owed: ${formatINR(debtPlan.totalOwedPaise)}`]
          : []),
      ],
    },
    low_income_reserve: {
      key: "low_income_reserve",
      label: BUCKET_LABELS.low_income_reserve,
      amountPaise: finalAmounts.low_income_reserve,
      isOverridden: overriddenKeys.has("low_income_reserve"),
      explanation:
        finalAmounts.low_income_reserve > 0
          ? weakWeekGap > 0
            ? "Builds a buffer for a projected weaker earning week."
            : "Builds your safety cushion for irregular income days."
          : "Your safety cushion is already covered or more urgent needs took priority.",
      supportingFacts: [
        `Target cushion: ${formatINR(reserveTargetPaise)}`,
        ...(weakWeekGap > 0 ? [`Conservative weak-week gap: ${formatINR(weakWeekGap)}`] : []),
      ],
    },
    flexible_money: {
      key: "flexible_money",
      label: BUCKET_LABELS.flexible_money,
      amountPaise: finalAmounts.flexible_money,
      isOverridden: overriddenKeys.has("flexible_money"),
      explanation:
        finalAmounts.flexible_money > 0
          ? "Remaining unencumbered money after essentials, bills, debt, and reserve."
          : "All available money is needed for essentials, commitments, debt, or reserve.",
      supportingFacts: [],
    },
  };

  // Optional WISH suggestion strictly from flexible_money (never locks or double-counts)
  const activeGoal =
    snapshot.wishReport.goalNeedingAttention ??
    snapshot.wishReport.goals.find((g) => g.isActive) ??
    null;
  const optionalWishSuggestion =
    activeGoal && finalAmounts.flexible_money > 0
      ? {
          goalTitle: activeGoal.title,
          suggestedPaise: Math.min(
            finalAmounts.flexible_money,
            activeGoal.requiredWeeklyPaise ?? Math.floor(finalAmounts.flexible_money / 2)
          ),
          note: `Optional: you can put part of your ${formatINR(finalAmounts.flexible_money)} flexible money toward "${activeGoal.title}".`,
        }
      : null;

  const confidence: AllocationConfidence =
    snapshot.incomeForecast?.hasSufficientData &&
    snapshot.moneyFlow &&
    !snapshot.moneyFlow.earnings.isIncompleteHistory
      ? "high"
      : "moderate";

  const summary = isProjection
    ? `Projected allocation for ${formatINR(allocatablePaise)} (not yet recorded as confirmed cash): ${formatINR(finalAmounts.essentials)} essentials, ${formatINR(finalAmounts.upcoming_commitments)} commitments, ${formatINR(finalAmounts.debt_repayment)} debt, ${formatINR(finalAmounts.low_income_reserve)} reserve, ${formatINR(finalAmounts.flexible_money)} flexible.`
    : `Allocation plan for ${formatINR(allocatablePaise)} of confirmed cash: ${formatINR(finalAmounts.essentials)} essentials, ${formatINR(finalAmounts.upcoming_commitments)} commitments, ${formatINR(finalAmounts.debt_repayment)} debt, ${formatINR(finalAmounts.low_income_reserve)} reserve, ${formatINR(finalAmounts.flexible_money)} flexible.`;

  return {
    status: "allocated",
    moneySource: options.moneySource,
    isProjection,
    requestedAmountPaise: amountPaise,
    allocatablePaise,
    horizonDays,
    confidence,
    missingInputs: [],
    warnings,
    buckets,
    orderedBuckets: WATERFALL_ORDER.map((k) => buckets[k]),
    optionalWishSuggestion,
    summary,
    supportingFacts: [
      `Confirmed cash baseline: ${formatINR(snapshot.confirmedCashPaise)}`,
      ...(snapshot.runway.expectedPayouts.length > 0
        ? [
            `Pending payouts (excluded): ${formatINR(
              snapshot.runway.expectedPayouts.reduce((s, p) => s + p.expected, 0)
            )}`,
          ]
        : []),
    ],
  };
}
