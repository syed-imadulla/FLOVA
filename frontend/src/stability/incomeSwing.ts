// Phase 4: learn how much this person's income really swings, instead of guessing from the
// profile. Pure, deterministic, integer paise. Nothing here moves money; it only sizes
// (a) the slow-week money target and (b) how many days of costs safe-to-spend protects when
// no payout date is known. The learned protection can only ADD days to the profile's
// default, never remove them, and stays inside the engine's 18-day maximum.
import type { ISODate, Paise } from "../types/contracts";

export const MAX_PROTECTION_DAYS = 18;
const MIN_WEEKS_FOR_LEARNING = 3;
const MIN_EARNING_DAYS_FOR_GAPS = 6;
const ROUND_UP_STEP_PAISE = 10000; // ₹100

export type SwingLevel = "steady" | "swings" | "swings_a_lot";

export interface IncomeSwingInput {
  /** Earned totals for completed Mon–Sun weeks, oldest first (zeros allowed). */
  completedWeekTotalsPaise: Paise[];
  /** Distinct IST dates with earned income, any order. */
  earningDatesISO: ISODate[];
  dailyEssentialCostPaise: Paise;
  /** Days the profile alone would protect (engine's deriveProtectionHorizon). */
  profileProtectionDays: number;
}

export interface IncomeSwingResult {
  status: "learning" | "ready";
  /** Completed weeks counted: from the first week with earnings up to last week (zeros included). */
  weeksCounted: number;
  normalWeekPaise: Paise;
  /** A typical slow week: the lowest week (fewer than 5 weeks) or the 2nd lowest. */
  slowWeekPaise: Paise;
  /** (normal − slow) / normal, in whole percent. */
  swingPercent: number;
  swingLevel: SwingLevel;
  /** Worst run of back-to-back weeks that earned less than a week of costs: total short. */
  worstShortRunPaise: Paise;
  worstShortRunWeeks: number;
  /** Learned target for slow-week money (1–3 weeks of costs). */
  slowWeekTargetPaise: Paise;
  /** Typical longest stretch between earning days (2nd longest gap). */
  typicalLongGapDays: number;
  /** Days safe-to-spend should protect when no payout date is known. */
  learnedProtectionDays: number;
  reasons: string[];
}

/** Completed weeks from the first week that has earnings; quiet weeks after that count as real. */
export function weeksSinceFirstEarning(completedWeekTotalsPaise: Paise[]): Paise[] {
  const first = completedWeekTotalsPaise.findIndex((w) => w > 0);
  return first < 0 ? [] : completedWeekTotalsPaise.slice(first);
}

export function medianPaise(values: Paise[]): Paise {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function dayNumber(iso: ISODate): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Math.round(Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000);
}

function roundUpTo(value: Paise, step: Paise): Paise {
  return value <= 0 ? 0 : Math.ceil(value / step) * step;
}

export function learnIncomeSwing(input: IncomeSwingInput): IncomeSwingResult {
  const dailyCost = Math.max(0, Math.round(input.dailyEssentialCostPaise));
  const weeklyCost = dailyCost * 7;
  const profileDays = Math.max(1, Math.min(MAX_PROTECTION_DAYS, Math.floor(input.profileProtectionDays || 7)));
  const weeks = weeksSinceFirstEarning(input.completedWeekTotalsPaise.map((w) => Math.max(0, Math.round(w))));
  const weeksWithEarnings = weeks.filter((w) => w > 0).length;
  const reasons: string[] = [];

  const learning: IncomeSwingResult = {
    status: "learning",
    weeksCounted: weeks.length,
    normalWeekPaise: medianPaise(weeks),
    slowWeekPaise: 0,
    swingPercent: 0,
    swingLevel: "steady",
    worstShortRunPaise: 0,
    worstShortRunWeeks: 0,
    slowWeekTargetPaise: weeklyCost, // before learning: one week of costs (Phase 1 default)
    typicalLongGapDays: 0,
    learnedProtectionDays: profileDays,
    reasons: [`Need ${MIN_WEEKS_FOR_LEARNING} weeks with earnings; have ${weeksWithEarnings}.`],
  };
  if (weeksWithEarnings < MIN_WEEKS_FOR_LEARNING) return learning;

  const normal = medianPaise(weeks);
  const ascending = [...weeks].sort((a, b) => a - b);
  const slow = ascending.length >= 5 ? ascending[1] : ascending[0];
  const swingPercent = normal > 0 ? Math.max(0, Math.round(((normal - slow) * 100) / normal)) : 0;
  const swingLevel: SwingLevel = swingPercent >= 50 ? "swings_a_lot" : swingPercent >= 20 ? "swings" : "steady";
  reasons.push(`Normal week is the median of ${weeks.length} weeks; a slow week is ${slow} paise.`);

  // Worst back-to-back run of weeks that did not cover a week of costs.
  let worstRun = 0;
  let worstRunWeeks = 0;
  let run = 0;
  let runWeeks = 0;
  if (weeklyCost > 0) {
    for (const w of weeks) {
      if (w < weeklyCost) {
        run += weeklyCost - w;
        runWeeks += 1;
        if (run > worstRun) {
          worstRun = run;
          worstRunWeeks = runWeeks;
        }
      } else {
        run = 0;
        runWeeks = 0;
      }
    }
  }

  // Slow-week money target: cover the worst short run seen, never less than the Phase 1 default
  // of one week of costs (learning only ever ADDS protection) and at most 3 weeks of costs.
  let target = 0;
  if (weeklyCost > 0) {
    const floor = weeklyCost;
    const ceiling = weeklyCost * 3;
    target = roundUpTo(Math.min(ceiling, Math.max(floor, worstRun)), ROUND_UP_STEP_PAISE);
    reasons.push(
      worstRun > 0
        ? `Worst stretch: ${worstRunWeeks} week(s) short by ${worstRun} paise in total.`
        : "Earnings covered a week of costs every week; target stays at one week of costs."
    );
  }

  // Stretches with no earnings: the 2nd longest gap between earning days (ignores one odd gap).
  const days = Array.from(new Set(input.earningDatesISO.map((d) => d.slice(0, 10))))
    .map(dayNumber)
    .sort((a, b) => a - b);
  let typicalLongGap = 0;
  if (days.length >= MIN_EARNING_DAYS_FOR_GAPS) {
    const gaps: number[] = [];
    for (let i = 1; i < days.length; i += 1) gaps.push(days[i] - days[i - 1]);
    gaps.sort((a, b) => b - a);
    typicalLongGap = gaps.length >= 2 ? gaps[1] : gaps[0] ?? 0;
  }
  const learnedProtectionDays = Math.min(MAX_PROTECTION_DAYS, Math.max(profileDays, typicalLongGap));
  reasons.push(
    learnedProtectionDays > profileDays
      ? `Income often stops for ${typicalLongGap} days, so ${learnedProtectionDays} days of costs are protected.`
      : `Protection stays at ${profileDays} days from your work profile.`
  );

  return {
    status: "ready",
    weeksCounted: weeks.length,
    normalWeekPaise: normal,
    slowWeekPaise: slow,
    swingPercent,
    swingLevel,
    worstShortRunPaise: worstRun,
    worstShortRunWeeks: worstRunWeeks,
    slowWeekTargetPaise: target,
    typicalLongGapDays: typicalLongGap,
    learnedProtectionDays,
    reasons,
  };
}
