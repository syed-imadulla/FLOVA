// Pure weekly earnings stability model (Phase 1: Good week / lean week).
// Integer paise only, no React, no I/O. Weeks are Monday to Sunday in Asia/Kolkata.

import { isoTimestampToLocalDate } from "../data/dates";
import { toPaise } from "../lib/money";
import { isEarnedIncome } from "../app/weekChartModel";
import type { ISODate, Paise, Transaction, WishGoal } from "../types/contracts";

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
  /** Target for the slow-week pot = 1 week of essentials. */
  targetPaise: Paise;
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

function medianPaise(values: Paise[]): Paise {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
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

export function analyzeWeekPattern(input: WeekPatternInput): WeekPatternResult {
  const todayISO = input.todayISO.slice(0, 10);
  const thisWeekStart = mondayOfWeek(todayISO);
  const dailyCost = Math.max(0, Math.round(input.dailyEssentialCostPaise));
  const safeToSpend = Math.max(0, Math.round(input.safeToSpendThisWeekPaise));
  const shortfall = Math.max(0, Math.round(input.shortfallBeforeNextIncomePaise));
  const potBalance = Math.max(0, Math.round(input.slowWeekPotBalancePaise));

  const completedWeekTotalsPaise = new Array<Paise>(COMPLETED_WEEK_COUNT).fill(0);
  const weekStarts: ISODate[] = [];
  for (let i = 0; i < COMPLETED_WEEK_COUNT; i += 1) {
    weekStarts.push(shiftISODateUTC(thisWeekStart, -(COMPLETED_WEEK_COUNT - i) * 7));
  }
  const earliestStart = weekStarts[0];

  let thisWeekEarnedPaise = 0;

  for (const tx of input.transactions) {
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

  const weeksWithData = completedWeekTotalsPaise.filter((w) => w > 0);
  const status: "learning" | "ready" =
    weeksWithData.length < MIN_COMPLETED_WEEKS ? "learning" : "ready";

  const normalWeekPaise = medianPaise(weeksWithData);
  const weeklyEssentialsPaise = dailyCost * 7;
  const targetPaise = weeklyEssentialsPaise;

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
        ? `Median of ${weeksWithData.length} completed weeks with earnings.`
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
