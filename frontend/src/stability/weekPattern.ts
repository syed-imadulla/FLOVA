// Pure weekly earnings stability model (Phase 1: Good week / lean week).
// Integer paise only, no React, no I/O. Weeks are Monday to Sunday in Asia/Kolkata.

import { isoTimestampToLocalDate } from "../data/dates";
import { toPaise } from "../lib/money";
import { isEarnedIncome } from "../app/weekChartModel";
import type { ISODate, Paise, Transaction, WishGoal } from "../types/contracts";
import { learnIncomeSwing, medianPaise, weeksSinceFirstEarning, type IncomeSwingResult } from "./incomeSwing";

const COMPLETED_WEEK_COUNT = 8;
const MIN_COMPLETED_WEEKS = 3;
const ROUND_STEP_PAISE = 5000; // ₹50
const MIN_GOOD_EXTRA_PAISE = 50000; // ₹500
const MIN_SUGGESTED_KEEP_PAISE = 10000; // ₹100

export type StabilityTx = Pick<
  Transaction,
  "type" | "amount" | "ownership" | "transaction_date" | "inflow_category"
> & {
  kind?: string;
  inflowCategory?: Transaction["inflow_category"];
  amountPaise?: Paise;
  date?: ISODate;
};

export interface WeekPatternInput {
  transactions: StabilityTx[];
  todayISO: ISODate;
  dailyEssentialCostPaise: Paise;
  safeToSpendThisWeekPaise: Paise;
  shortfallBeforeNextIncomePaise: Paise;
  slowWeekPotBalancePaise: Paise;
  /** Contributions to the slow-week pot in the current Mon–Sun week (paise). */
  keptThisWeekPaise?: Paise;
  /** Days of costs the work profile alone protects (engine deriveProtectionHorizon). Default 7. */
  profileProtectionDays?: number;
}

export interface WeekPatternReasons {
  status: string;
  normalWeek: string;
  thisWeek: string;
  goodWeek: string;
  leanWeek: string;
  coverDays: string;
}

export interface WeekPatternResult {
  /** Earned totals (paise) for the last 8 completed Mon–Sun weeks, oldest first. */
  completedWeekTotalsPaise: Paise[];
  /** Earned total (paise) for the current Mon–Sun week up to todayISO. */
  thisWeekEarnedPaise: Paise;
  /** "learning" when fewer than 3 completed weeks have earned data; else "ready". */
  status: "learning" | "ready";
  /** Median of completed weeks that have earned data (max 8). */
  normalWeekPaise: Paise;
  /** 7 × daily essential cost (living + work). */
  weeklyEssentialsPaise: Paise;
  /** True when this week's earned income exceeds normal by >= max(10% of normal, ₹500). */
  isGoodWeekEarnings: boolean;
  /** True when this week is ahead of normal by >= max(10% of normal, ₹500) and suggestedKeepPaise >= ₹100. */
  goodWeek: boolean;
  /** Amount above normalWeekPaise (0 if not above). */
  extraEarnedPaise: Paise;
  /** 50% of extra rounded down to ₹50, capped by safeToSpendThisWeekPaise (0 if < ₹100 or not goodWeek). */
  suggestedKeepPaise: Paise;
  /** True when shortfall > 0 and slow-week pot > 0. */
  leanWeek: boolean;
  /** min(pot balance, shortfall rounded up to ₹50); 0 if not leanWeek. */
  suggestedUsePaise: Paise;
  /** floor(pot balance / daily essential cost); 0 if daily cost <= 0. */
  coverDays: number;
  /** Target for the slow-week pot: learned from real swings (Phase 4); 1 week of costs while learning. */
  targetPaise: Paise;
  /** Phase 4: how much income really swings, and the protection days learned from it. */
  swing: IncomeSwingResult;
  /** Completed weeks with earnings so far (learning needs MIN_COMPLETED_WEEKS). */
  weeksLearned: number;
  weeksNeeded: number;
  /** Average days with earnings per completed week (0 when none yet). */
  earningDaysPerWeek: number;
  /** Plain-language English reasons for each number. */
  reasons: WeekPatternReasons;
}

function parseISOCalendarUTC(iso: ISODate): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

function formatUTCDate(ms: number): ISODate {
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shiftISODateUTC(iso: ISODate, deltaDays: number): ISODate {
  return formatUTCDate(parseISOCalendarUTC(iso) + deltaDays * 86_400_000);
}

export function mondayOfWeek(iso: ISODate): ISODate {
  const day = new Date(parseISOCalendarUTC(iso)).getUTCDay(); // 0=Sun, 1=Mon..6=Sat
  const offsetFromMonday = (day + 6) % 7;
  return shiftISODateUTC(iso, -offsetFromMonday);
}


function txDateISO(tx: StabilityTx): ISODate {
  const raw = tx.transaction_date || tx.date || "";
  if (raw.length > 10) return isoTimestampToLocalDate(raw);
  return raw.slice(0, 10);
}

function txAmountPaise(tx: StabilityTx): Paise {
  if (typeof tx.amountPaise === "number" && Number.isSafeInteger(tx.amountPaise)) {
    return tx.amountPaise;
  }
  return toPaise(tx.amount);
}

export interface EarnedIncomeBuckets {
  /** Earned totals for the last 8 completed Mon–Sun weeks, oldest first. */
  completedWeekTotalsPaise: Paise[];
  thisWeekEarnedPaise: Paise;
  /** Distinct IST dates with earned income in the window (up to today). */
  earningDatesISO: ISODate[];
}

/** Own earned income (no customer money, check-ins or expected payouts) bucketed by IST week. */
export function bucketEarnedIncome(transactions: StabilityTx[], todayInput: ISODate): EarnedIncomeBuckets {
  const todayISO = todayInput.slice(0, 10);
  const thisWeekStart = mondayOfWeek(todayISO);
  const completedWeekTotalsPaise = new Array<Paise>(COMPLETED_WEEK_COUNT).fill(0);
  const weekStarts: ISODate[] = [];
  for (let i = 0; i < COMPLETED_WEEK_COUNT; i += 1) {
    weekStarts.push(shiftISODateUTC(thisWeekStart, -(COMPLETED_WEEK_COUNT - i) * 7));
  }
  const earliestStart = weekStarts[0];

  let thisWeekEarnedPaise = 0;
  const earningDates = new Set<ISODate>();

  for (const tx of transactions) {
    if (tx.ownership === "not_mine") continue;
    if (tx.kind === "checkin" || tx.kind === "expected_payout") continue;
    const inflowCategory = tx.inflowCategory ?? tx.inflow_category;
    if (!isEarnedIncome({ type: tx.type, inflowCategory } as Parameters<typeof isEarnedIncome>[0])) {
      continue;
    }

    const d = txDateISO(tx);
    if (!d || d > todayISO || d < earliestStart) continue;

    const amt = txAmountPaise(tx);
    if (amt <= 0) continue;
    earningDates.add(d);

    if (d >= thisWeekStart) {
      thisWeekEarnedPaise += amt;
    } else {
      const daysSinceEarliest = Math.floor(
        (parseISOCalendarUTC(d) - parseISOCalendarUTC(earliestStart)) / 86_400_000
      );
      const weekIdx = Math.floor(daysSinceEarliest / 7);
      if (weekIdx >= 0 && weekIdx < COMPLETED_WEEK_COUNT) {
        completedWeekTotalsPaise[weekIdx] += amt;
      }
    }
  }

  return { completedWeekTotalsPaise, thisWeekEarnedPaise, earningDatesISO: [...earningDates] };
}

// ---------- Inflow rhythm: "when does money usually come?" ----------

/** Days of history the rhythm looks at. */
const RHYTHM_LOOKBACK_DAYS = 56;
/** Days with money coming in before history replaces the onboarding answer. */
const RHYTHM_MIN_INFLOW_DAYS = 4;
/** Regular money that pays for daily life: earnings, family support and pocket money (not one-off gifts). */
const RHYTHM_INFLOWS = new Set<string>(["earned", "family_support", "pocket_money"]);

export interface InflowRhythm {
  /** Usual days between money coming in; null when neither history nor the answer says. */
  typicalGapDays: number | null;
  /** "history" = learned from entries, "answer" = the onboarding payout answer, null = unknown. */
  source: "history" | "answer" | null;
  lastInflowISO: ISODate | null;
  /** Expected date of the next inflow (an expectation, never money). Null when unknown. */
  nextExpectedISO: ISODate | null;
  /** Days from today to nextExpectedISO (0 = today). */
  daysUntilNext: number | null;
  /** Money is later than usual: the expected date has passed with nothing in. */
  overdue: boolean;
  inflowDays: number;
}

/** Starting guess from "How do you get paid?". Per job / milestone / variable give no date. */
function payoutAnswerGapDays(payoutPattern: string | null | undefined): number | null {
  if (payoutPattern === "daily") return 1;
  if (payoutPattern === "weekly") return 7;
  return null;
}

/**
 * Learns how often own money arrives (median gap between days with earnings, family support or
 * pocket money over the last 8 weeks). Until there are 4 such days, the payout answer from
 * onboarding is the starting guess. Only dates are learned; expected money is never counted as cash.
 */
export function learnInflowRhythm(params: {
  transactions: StabilityTx[];
  todayISO: ISODate;
  payoutPattern?: string | null;
}): InflowRhythm {
  const todayISO = params.todayISO.slice(0, 10);
  const earliest = shiftISODateUTC(todayISO, -RHYTHM_LOOKBACK_DAYS);
  const dates = new Set<ISODate>();
  for (const tx of params.transactions) {
    if (tx.type !== "income" || tx.ownership === "not_mine") continue;
    if (tx.kind === "checkin" || tx.kind === "expected_payout") continue;
    const cat = tx.inflowCategory ?? tx.inflow_category ?? "earned";
    if (!RHYTHM_INFLOWS.has(cat)) continue;
    const d = txDateISO(tx);
    if (!d || d > todayISO || d < earliest) continue;
    if (txAmountPaise(tx) <= 0) continue;
    dates.add(d);
  }
  const sorted = [...dates].sort();
  const lastInflowISO = sorted.length > 0 ? sorted[sorted.length - 1] : null;

  let typicalGapDays: number | null = null;
  let source: InflowRhythm["source"] = null;
  if (sorted.length >= RHYTHM_MIN_INFLOW_DAYS) {
    const gaps: number[] = [];
    for (let i = 1; i < sorted.length; i += 1) {
      gaps.push(Math.round((parseISOCalendarUTC(sorted[i]) - parseISOCalendarUTC(sorted[i - 1])) / 86_400_000));
    }
    gaps.sort((a, b) => a - b);
    const mid = Math.floor(gaps.length / 2);
    // Upper middle on an even count, so the guess errs towards money coming later.
    typicalGapDays = gaps[mid];
    source = "history";
  } else {
    typicalGapDays = payoutAnswerGapDays(params.payoutPattern);
    source = typicalGapDays === null ? null : "answer";
  }

  let nextExpectedISO: ISODate | null = null;
  let daysUntilNext: number | null = null;
  let overdue = false;
  if (typicalGapDays !== null) {
    let next = shiftISODateUTC(lastInflowISO ?? todayISO, typicalGapDays);
    if (next < todayISO) {
      overdue = true;
      next = todayISO;
    }
    nextExpectedISO = next;
    daysUntilNext = Math.round((parseISOCalendarUTC(next) - parseISOCalendarUTC(todayISO)) / 86_400_000);
  }

  return { typicalGapDays, source, lastInflowISO, nextExpectedISO, daysUntilNext, overdue, inflowDays: sorted.length };
}

/** Phase 4: learn the income swing straight from transactions (no safe-to-spend needed). */
export function learnSwingFromTransactions(params: {
  transactions: StabilityTx[];
  todayISO: ISODate;
  dailyEssentialCostPaise: Paise;
  profileProtectionDays: number;
}): IncomeSwingResult {
  const buckets = bucketEarnedIncome(params.transactions, params.todayISO);
  return learnIncomeSwing({
    completedWeekTotalsPaise: buckets.completedWeekTotalsPaise,
    earningDatesISO: buckets.earningDatesISO,
    dailyEssentialCostPaise: params.dailyEssentialCostPaise,
    profileProtectionDays: params.profileProtectionDays,
  });
}

export function analyzeWeekPattern(input: WeekPatternInput): WeekPatternResult {
  const todayISO = input.todayISO.slice(0, 10);
  const thisWeekStart = mondayOfWeek(todayISO);
  const dailyCost = Math.max(0, Math.round(input.dailyEssentialCostPaise));
  const safeToSpend = Math.max(0, Math.round(input.safeToSpendThisWeekPaise));
  const shortfall = Math.max(0, Math.round(input.shortfallBeforeNextIncomePaise));
  const potBalance = Math.max(0, Math.round(input.slowWeekPotBalancePaise));

  const { completedWeekTotalsPaise, thisWeekEarnedPaise, earningDatesISO } = bucketEarnedIncome(
    input.transactions,
    todayISO
  );
  const earningDates = new Set<ISODate>(earningDatesISO);

  const weeksWithData = completedWeekTotalsPaise.filter((w) => w > 0);
  const status: "learning" | "ready" =
    weeksWithData.length < MIN_COMPLETED_WEEKS ? "learning" : "ready";

  // Quiet weeks after the first week with earnings are real slow weeks, so they count.
  const normalWeekPaise = medianPaise(weeksSinceFirstEarning(completedWeekTotalsPaise));
  const weeklyEssentialsPaise = dailyCost * 7;
  const swing = learnIncomeSwing({
    completedWeekTotalsPaise,
    earningDatesISO: [...earningDates],
    dailyEssentialCostPaise: dailyCost,
    profileProtectionDays: input.profileProtectionDays ?? 7,
  });
  const targetPaise = status === "ready" ? swing.slowWeekTargetPaise : weeklyEssentialsPaise;

  const extraEarnedPaise =
    status === "ready" ? Math.max(0, thisWeekEarnedPaise - normalWeekPaise) : 0;
  const goodThresholdPaise = Math.max(
    Math.round(normalWeekPaise * 0.1),
    MIN_GOOD_EXTRA_PAISE
  );

  const isGoodWeekEarnings = status === "ready" && extraEarnedPaise >= goodThresholdPaise;
  const keptThisWeek = Math.max(0, Math.round(input.keptThisWeekPaise ?? 0));
  let suggestedKeepPaise = 0;
  if (isGoodWeekEarnings) {
    const remainingToKeep = Math.max(0, Math.round(extraEarnedPaise * 0.5) - keptThisWeek);
    const halfFloored = Math.floor(remainingToKeep / ROUND_STEP_PAISE) * ROUND_STEP_PAISE;
    const capped = Math.min(halfFloored, safeToSpend);
    if (capped >= MIN_SUGGESTED_KEEP_PAISE) {
      suggestedKeepPaise = capped;
    }
  }
  const goodWeek = suggestedKeepPaise >= MIN_SUGGESTED_KEEP_PAISE;

  const leanWeek = shortfall > 0 && potBalance > 0;
  const shortfallRoundedUp =
    shortfall > 0 ? Math.ceil(shortfall / ROUND_STEP_PAISE) * ROUND_STEP_PAISE : 0;
  const suggestedUsePaise = leanWeek ? Math.min(potBalance, shortfallRoundedUp) : 0;

  const coverDays = dailyCost > 0 ? Math.floor(potBalance / dailyCost) : 0;

  const reasons: WeekPatternReasons = {
    status:
      status === "learning"
        ? `Only ${weeksWithData.length} of ${MIN_COMPLETED_WEEKS} completed weeks have earned income so far.`
        : `Normal week computed from ${weeksWithData.length} completed weeks.`,
    normalWeek:
      weeksWithData.length > 0
        ? `Median of ${swing.weeksCounted} completed weeks since your first earnings (quiet weeks count).`
        : "No completed weeks with earnings yet.",
    thisWeek: `Earned ${thisWeekEarnedPaise} paise from Monday ${thisWeekStart} through ${todayISO}.`,
    goodWeek: goodWeek
      ? `This week is ${extraEarnedPaise} paise above normal; keeping 50% rounded down to ₹50 and capped by safe-to-spend.`
      : status === "learning"
        ? "Still learning your normal week."
        : extraEarnedPaise < goodThresholdPaise
          ? "Earnings are within normal range for this week."
          : "Suggested keep is below ₹100 or limited by safe-to-spend.",
    leanWeek: leanWeek
      ? `Shortfall of ${shortfall} paise before next income; offering up to ${suggestedUsePaise} paise from slow-week money.`
      : shortfall > 0
        ? "Shortfall detected, but slow-week money pot is empty."
        : "No shortfall before next income.",
    coverDays:
      dailyCost > 0
        ? `Slow-week pot covers ${coverDays} full day(s) at ${dailyCost} paise/day.`
        : "Daily essential cost is not set yet.",
  };

  return {
    completedWeekTotalsPaise,
    thisWeekEarnedPaise,
    status,
    normalWeekPaise,
    weeklyEssentialsPaise,
    isGoodWeekEarnings,
    goodWeek,
    extraEarnedPaise,
    suggestedKeepPaise,
    leanWeek,
    suggestedUsePaise,
    coverDays,
    targetPaise,
    swing,
    weeksLearned: weeksWithData.length,
    weeksNeeded: MIN_COMPLETED_WEEKS,
    earningDaysPerWeek:
      swing.weeksCounted > 0
        ? Math.round(([...earningDates].filter((d) => d < thisWeekStart).length / swing.weeksCounted) * 10) / 10
        : 0,
    reasons,
  };
}

/** True when a wish goal is a live slow-week pot (active or completed, not paused/archived/cancelled). */
export function isSlowWeekPotLive(goal: Pick<WishGoal, "category" | "status">): boolean {
  return goal.category === "lean_week" && (goal.status === "active" || goal.status === "completed");
}

/** Returns the live slow-week pot, if any. Shared by HomeScreen and reserve calculation. */
export function findSlowWeekPot(wishGoals: WishGoal[]): WishGoal | null {
  return wishGoals.find(isSlowWeekPotLive) ?? null;
}

/** Sum of saved_amount (paise) of live (active or completed) "lean_week" pots. Other pots are never auto-reserved. */
export function computeLeanWeekReservedPaise(wishGoals: WishGoal[]): Paise {
  let total = 0;
  for (const g of wishGoals) {
    if (isSlowWeekPotLive(g)) {
      total += toPaise(g.saved_amount);
    }
  }
  return total;
}

export interface GoalReservations {
  /** Money already saved into goals and slow-week pots: still in cash/bank, but not for spending. */
  savedPaise: Paise;
  /** What dated active goals need per day to be reached on time. */
  dailyPaise: Paise;
  /** What those dated goals still need in total (caps dailyPaise × days). */
  remainingPaise: Paise;
}

/**
 * Money kept for goals in the spend number. Saved amounts of active or paused goals and live
 * slow-week pots are kept; completed or cancelled goals are not (that money is assumed used).
 * Dated active goals also keep their per-day need; an overdue date keeps nothing extra.
 */
export function computeGoalReservations(wishGoals: WishGoal[], todayISO: ISODate): GoalReservations {
  let savedPaise = 0;
  let dailyPaise = 0;
  let remainingPaise = 0;
  for (const g of wishGoals) {
    const saved = Math.max(0, toPaise(g.saved_amount));
    if (isSlowWeekPotLive(g)) {
      savedPaise += saved;
      continue;
    }
    if (g.status !== "active" && g.status !== "paused") continue;
    savedPaise += saved;
    if (g.status !== "active" || !g.target_date) continue;
    const remaining = Math.max(0, toPaise(g.target_amount) - saved);
    const days = Math.round((parseISOCalendarUTC(g.target_date) - parseISOCalendarUTC(todayISO)) / 86_400_000);
    if (remaining <= 0 || days <= 0) continue;
    dailyPaise += Math.ceil(remaining / days);
    remainingPaise += remaining;
  }
  return { savedPaise, dailyPaise, remainingPaise };
}

/** Sum of contributions to live slow-week pots during the current Mon–Sun week. */
export function sumKeptThisWeekPaise(wishGoals: WishGoal[], todayISO: ISODate): Paise {
  const today = todayISO.slice(0, 10);
  const thisWeekStart = mondayOfWeek(today);
  let total = 0;
  for (const g of wishGoals) {
    if (!isSlowWeekPotLive(g)) continue;
    for (const c of g.contributions ?? []) {
      const raw = c.contributed_at || "";
      const d = raw.length > 10 ? isoTimestampToLocalDate(raw) : raw.slice(0, 10);
      if (d >= thisWeekStart && d <= today) {
        total += toPaise(c.amount);
      }
    }
  }
  return total;
}
