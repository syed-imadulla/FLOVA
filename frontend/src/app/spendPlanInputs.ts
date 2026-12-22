// FLOVA | The extra inputs that make "You can spend" match the person's real life.
// One place, so Home, Ask FLOVA and reminders all get the same number:
// - when money usually comes (learned rhythm, or the onboarding payout answer)
// - udhaar you owe kept in full; later bills kept as a daily share until they are due
// - goals: money already saved into them, plus their per-day need
// - protection days learned from real gaps between earning days
import { usualDailyCostPaise } from "./dailyCost";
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
import { expectedDaysAhead, learnSlowPeriods, slowDayGaps, type SlowPeriodModel } from "../stability/slowPeriods";

export type SpendPlanInputs = Pick<
  SafeToSpendInput,
  "explicitReservedGoalsPaise" | "goalDailyPaise" | "goalRemainingPaise" | "expectedNextInflow" | "debtReserve" | "conservativeFallbackDays" | "slowDayGaps" | "billDailyShare" | "fixedDay"
> & { rhythm: InflowRhythm; slowPeriods: SlowPeriodModel };

export function buildSpendPlanInputs(params: {
  runwayInput: RunwayInput;
  /** Own transactions from the last ~9 weeks (rhythm and swing learning). */
  transactions: StabilityTx[];
  wishGoals: WishGoal[];
  todayISO: ISODate;
  /** Money-in history up to ~13 months, for slow days / weeks of the month / months. Defaults to `transactions`. */
  incomeHistory?: StabilityTx[];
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
    dailyEssentialCostPaise: usualDailyCostPaise(p) ?? 0,
    profileProtectionDays: deriveProtectionHorizon({ workProfile: p.workProfile, incomeVariability: p.incomeVariability }),
  });
  const goals = computeGoalReservations(params.wishGoals, params.todayISO);
  // Slow days ahead: their gap against usual daily spending (unknown spending keeps nothing).
  const slowPeriods = learnSlowPeriods(params.incomeHistory ?? params.transactions, params.todayISO);
  const usualDaily = usualDailyCostPaise(p);
  const gaps = slowDayGaps(expectedDaysAhead(slowPeriods, params.todayISO, 14), usualDaily);
  return {
    rhythm,
    slowPeriods,
    slowDayGaps: gaps,
    explicitReservedGoalsPaise: goals.savedPaise,
    goalDailyPaise: goals.dailyPaise,
    goalRemainingPaise: goals.remainingPaise,
    expectedNextInflow:
      rhythm.typicalGapDays !== null && rhythm.daysUntilNext !== null && rhythm.source !== null
        ? { daysUntil: rhythm.daysUntilNext, typicalGapDays: rhythm.typicalGapDays, overdue: rhythm.overdue, source: rhythm.source }
        : null,
    // Udhaar you owe: in full when due before money comes (or overdue, or no date); due later, a
    // daily share like bills, so "1,000 from Uday in a week" does not take all 1,000 from today.
    debtReserve: "share",
    // Later bills: a daily share now, so the money is there on the due day.
    billDailyShare: true,
    // Today's number is a limit for the day: spending counts it down, money coming in raises it.
    fixedDay: true,
    ...(swing.status === "ready" ? { conservativeFallbackDays: swing.learnedProtectionDays } : {}),
  };
}
