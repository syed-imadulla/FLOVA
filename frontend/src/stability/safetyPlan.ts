// FLOVA | "Next week" and "safety money" in plain numbers. Pure: built only from the existing
// week pattern (learned weekly earnings, slow week, costs) and the slow-week pot balance.
// No new calculation engine: this only turns those numbers into a forward step.
import type { Paise } from "../types/contracts";
import type { WeekPatternResult } from "./weekPattern";

const STEP_PAISE = 1000; // ₹10
const ROUND_50 = 5000; // ₹50

const ceilTo = (v: Paise, step: Paise) => Math.ceil(v / step) * step;
const floorTo = (v: Paise, step: Paise) => Math.floor(v / step) * step;

export type NextWeekOutlook =
  | { status: "learning"; weeksLearned: number; weeksNeeded: number }
  | {
      status: "ready";
      /** A usual week's earnings (median of completed weeks). */
      usualWeekPaise: Paise;
      /** A typical slow week. */
      slowWeekPaise: Paise;
      /** A week of costs; null when daily costs are not known yet. */
      weeklyCostsPaise: Paise | null;
      /** Still to keep so a slow week's gap is covered (0 = already covered or no gap). */
      keepForSlowWeekPaise: Paise;
      /** A slow week would not cover a week of costs. */
      slowWeekShort: boolean;
    };

export type SafetyMoneyPlan =
  | { status: "need_costs" }
  | {
      status: "plan";
      targetPaise: Paise;
      savedPaise: Paise;
      remainingPaise: Paise;
      /** The target in days of usual spending. */
      goalDays: number;
      reached: boolean;
      /** Suggested amount to keep on each day with earnings; null when a usual week has nothing spare. */
      keepPerEarningDayPaise: Paise | null;
      keepPerWeekPaise: Paise | null;
      weeksToGoal: number | null;
    };

export function buildNextWeekOutlook(pattern: WeekPatternResult, potBalancePaise: Paise): NextWeekOutlook {
  if (pattern.status !== "ready") {
    return { status: "learning", weeksLearned: Math.min(pattern.weeksLearned, pattern.weeksNeeded), weeksNeeded: pattern.weeksNeeded };
  }
  const weekly = pattern.weeklyEssentialsPaise > 0 ? pattern.weeklyEssentialsPaise : null;
  const slow = pattern.swing.status === "ready" ? pattern.swing.slowWeekPaise : pattern.normalWeekPaise;
  const gap = weekly !== null ? Math.max(0, weekly - slow) : 0;
  return {
    status: "ready",
    usualWeekPaise: pattern.normalWeekPaise,
    slowWeekPaise: slow,
    weeklyCostsPaise: weekly,
    keepForSlowWeekPaise: gap > 0 ? ceilTo(Math.max(0, gap - Math.max(0, potBalancePaise)), ROUND_50) : 0,
    slowWeekShort: gap > 0,
  };
}

export function buildSafetyMoneyPlan(pattern: WeekPatternResult, potBalancePaise: Paise): SafetyMoneyPlan {
  const dailyCost = Math.round(pattern.weeklyEssentialsPaise / 7);
  if (dailyCost <= 0 || pattern.targetPaise <= 0) return { status: "need_costs" };
  const target = ceilTo(pattern.targetPaise, ROUND_50);
  const saved = Math.max(0, potBalancePaise);
  const remaining = Math.max(0, target - saved);
  const goalDays = Math.ceil(target / dailyCost);

  let keepPerWeek: Paise | null = null;
  let keepPerDay: Paise | null = null;
  let weeksToGoal: number | null = null;
  const spare = pattern.normalWeekPaise - pattern.weeklyEssentialsPaise;
  if (pattern.status === "ready" && spare > 0 && remaining > 0) {
    // Keep half of what a usual week leaves after costs.
    keepPerWeek = Math.max(STEP_PAISE, floorTo(Math.floor(spare / 2), STEP_PAISE));
    const days = Math.max(1, Math.round(pattern.earningDaysPerWeek));
    keepPerDay = ceilTo(Math.ceil(keepPerWeek / days), STEP_PAISE);
    weeksToGoal = Math.ceil(remaining / keepPerWeek);
  }
  return {
    status: "plan",
    targetPaise: target,
    savedPaise: saved,
    remainingPaise: remaining,
    goalDays,
    reached: remaining === 0,
    keepPerEarningDayPaise: keepPerDay,
    keepPerWeekPaise: keepPerWeek,
    weeksToGoal,
  };
}

/** Plain English lines for Home's "Next week" card. */
export function nextWeekLines(o: NextWeekOutlook, formatINR: (p: Paise) => string): string[] {
  if (o.status === "learning") {
    return [`Learning your weeks: ${o.weeksLearned} of ${o.weeksNeeded} done. Then FLOVA will tell you what next week may bring.`];
  }
  const lines = [`A usual week brings about ${formatINR(o.usualWeekPaise)}. A slow week could be ${formatINR(o.slowWeekPaise)}.`];
  if (o.weeklyCostsPaise === null) {
    lines.push("Add your daily spending to see whether a slow week is enough.");
  } else if (!o.slowWeekShort) {
    lines.push(`Even a slow week covers your usual costs (about ${formatINR(o.weeklyCostsPaise)} a week).`);
  } else if (o.keepForSlowWeekPaise > 0) {
    lines.push(`Your costs are about ${formatINR(o.weeklyCostsPaise)} a week. Keep ${formatINR(o.keepForSlowWeekPaise)} from this week to cover a slow week.`);
  } else {
    lines.push("Your safety money already covers a slow week.");
  }
  return lines;
}
