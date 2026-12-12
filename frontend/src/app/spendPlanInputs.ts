// FLOVA | The extra inputs that make "You can spend" match the person's real life.
// One place, so Home, Ask FLOVA and reminders all get the same number:
// - when money usually comes (learned rhythm, or the onboarding payout answer)
// - debt kept aside only when due before that money (the person's choice)
// - goals: money already saved into them, plus their per-day need
// - protection days learned from real gaps between earning days
import { deriveProtectionHorizon } from "../engine/adaptiveBuffer";
import type { SafeToSpendInput } from "../engine/safeToSpend";
import {
  computeGoalReservations,
  learnInflowRhythm,
  learnSwingFromTransactions,
  type InflowRhythm,
  type StabilityTx,
} from "../stability/weekPattern";
import type { ISODate, RunwayInput, WishGoal } from "../types/contracts";

export type SpendPlanInputs = Pick<
  SafeToSpendInput,
  "explicitReservedGoalsPaise" | "goalDailyPaise" | "goalRemainingPaise" | "expectedNextInflow" | "debtReserve" | "conservativeFallbackDays"
> & { rhythm: InflowRhythm };

export function buildSpendPlanInputs(params: {
  runwayInput: RunwayInput;
  /** Own transactions from the last ~9 weeks (rhythm and swing learning). */
  transactions: StabilityTx[];
  wishGoals: WishGoal[];
  todayISO: ISODate;
}): SpendPlanInputs {
  const p = params.runwayInput.profile;
  const rhythm = learnInflowRhythm({
    transactions: params.transactions,
    todayISO: params.todayISO,
    payoutPattern: p.payoutPattern,
  });
  const swing = learnSwingFromTransactions({
    transactions: params.transactions,
    todayISO: params.todayISO,
    dailyEssentialCostPaise: (p.dailyLivingEstimate ?? 0) + (p.dailyWorkEstimate ?? 0),
    profileProtectionDays: deriveProtectionHorizon({ workProfile: p.workProfile, incomeVariability: p.incomeVariability }),
  });
  const goals = computeGoalReservations(params.wishGoals, params.todayISO);
  return {
    rhythm,
    explicitReservedGoalsPaise: goals.savedPaise,
    goalDailyPaise: goals.dailyPaise,
    goalRemainingPaise: goals.remainingPaise,
    expectedNextInflow:
      rhythm.typicalGapDays !== null && rhythm.daysUntilNext !== null && rhythm.source !== null
        ? { daysUntil: rhythm.daysUntilNext, typicalGapDays: rhythm.typicalGapDays, overdue: rhythm.overdue, source: rhythm.source }
        : null,
    debtReserve: "due_soon",
    ...(swing.status === "ready" ? { conservativeFallbackDays: swing.learnedProtectionDays } : {}),
  };
}
