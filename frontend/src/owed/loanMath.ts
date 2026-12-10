// Loan interest math. Deterministic, no AI. Every amount in and out is integer paise.
//
// The kisht (EMI) the person really pays is the truth. With the amount borrowed and the
// total number of kisht, the interest is exact: kisht × total kisht − amount borrowed.
// From those FLOVA also works out the real yearly rate (reducing balance), which shows
// when a "10% flat" loan really costs about 18% a year.
// Working out an EMI from a quoted rate is only an estimate for people who do not know
// their EMI yet: lenders add fees and round, so the screen calls it "about".
import type { Paise } from "../types/contracts";

export type RateType = "flat" | "reducing";

export function periodsPerYear(every: "week" | "month"): number {
  return every === "week" ? 52 : 12;
}

/** Rounds to the nearest whole rupee, as lenders quote EMIs. */
function roundRupee(paise: number): Paise {
  return Math.round(paise / 100) * 100;
}

/** Estimated kisht for a quoted rate. 0% → amount ÷ kisht. */
export function estimateKisht(input: {
  principalPaise: Paise;
  rateBp: number;
  rateType: RateType;
  totalKisht: number;
  every: "week" | "month";
}): Paise {
  const { principalPaise: p, rateBp, rateType, totalKisht: n } = input;
  if (!(p > 0) || !(n > 0)) return 0;
  const ppy = periodsPerYear(input.every);
  if (rateBp <= 0) return roundRupee(p / n);
  if (rateType === "flat") {
    const interest = (p * rateBp * n) / (10000 * ppy);
    return roundRupee((p + interest) / n);
  }
  const r = rateBp / 10000 / ppy;
  const f = Math.pow(1 + r, n);
  return roundRupee((p * r * f) / (f - 1));
}

/** Present value of n equal kisht at rate r per period. */
function presentValue(kisht: number, r: number, n: number): number {
  if (r === 0) return kisht * n;
  return (kisht * (1 - Math.pow(1 + r, -n))) / r;
}

/** Per-period rate at which n kisht of this size repay exactly the amount borrowed (bisection). */
function impliedPeriodRate(principal: number, kisht: number, n: number): number {
  if (kisht * n <= principal) return 0;
  let lo = 0;
  let hi = 1; // 100% per period: far above any real loan
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (presentValue(kisht, mid, n) > principal) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface LoanInterest {
  /** Kisht × total kisht − amount borrowed. Exact. */
  totalInterestPaise: Paise;
  /** Interest still inside the kisht left (reducing-balance split). */
  interestLeftPaise: Paise;
  /** Real yearly rate on a reducing balance, in basis points (e.g. 2140 = 21.4%). */
  effectiveRateBp: number;
}

/**
 * Interest for a loan whose details are known. Returns null without the amount borrowed.
 * totalKisht defaults to kishtLeft (a loan added at its start).
 */
export function loanInterest(input: {
  kishtPaise: Paise;
  kishtLeft: number;
  principalPaise: Paise | null;
  totalKisht: number | null;
  every: "week" | "month";
}): LoanInterest | null {
  const p = input.principalPaise;
  if (p === null || !(p > 0) || !(input.kishtPaise > 0)) return null;
  const n = Math.max(input.totalKisht ?? input.kishtLeft, input.kishtLeft);
  const totalInterestPaise = Math.max(0, input.kishtPaise * n - p);
  const r = impliedPeriodRate(p, input.kishtPaise, n);
  const paid = n - input.kishtLeft;
  // Principal still owed after `paid` kisht; what is left in the kisht beyond it is interest.
  const owed =
    r === 0
      ? p - input.kishtPaise * paid
      : p * Math.pow(1 + r, paid) - (input.kishtPaise * (Math.pow(1 + r, paid) - 1)) / r;
  // An estimate (the lender's own split can differ slightly), so whole rupees.
  const interestLeft = roundRupee(input.kishtPaise * input.kishtLeft - Math.max(0, owed));
  return {
    totalInterestPaise,
    interestLeftPaise: Math.min(totalInterestPaise, Math.max(0, interestLeft)),
    effectiveRateBp: Math.round(r * periodsPerYear(input.every) * 10000),
  };
}

/** "21.4%" from basis points. */
export function formatRate(bp: number): string {
  const pct = bp / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
}
