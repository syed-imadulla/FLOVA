// =====================================================================
// FLOVA 2.0 | Safe-to-Spend & Daily/Monthly Allowance Engine (Sprint 5C)
// Deterministic integer-paise recommendations reusing calculateConfirmedBalance
// and adaptiveBuffer horizons without double-counting liabilities or bills.
// Invariant: Projected/expected income and receivables are NEVER treated as
// confirmed available cash.
// =====================================================================

import type { ISODate, Paise, RunwayInput } from "../types/contracts";
import { deriveProtectionHorizon } from "./adaptiveBuffer";
import { calculateConfirmedBalance, type ConfirmedBalanceStatus } from "./balance";
import { monthRange } from "./monthSummary";
import { addDays } from "./runway";
import { isValidISODate, isValidPaise, safeAdd, safeSub } from "./validation";

export interface SafeToSpendInput {
  runwayInput: RunwayInput;
  todayISO: ISODate;
  /** Optional explicit user-reserved savings/WISH goal paise (never auto-deducted). */
  explicitReservedGoalsPaise?: Paise;
  /** Optional fallback horizon days when no reliable future income date exists. */
  conservativeFallbackDays?: number;
  /**
   * When money usually comes next, learned from the person's own inflow rhythm (or their
   * onboarding payout answer). Used only for the planning horizon when no payout record has a
   * date; the expected money itself is never counted as cash.
   */
  expectedNextInflow?: {
    daysUntil: number;
    typicalGapDays: number;
    overdue: boolean;
    source: "history" | "answer";
  } | null;
  /**
   * "all" (default): everything owed to people is kept aside.
   * "due_soon": only debts due on or before the next expected money (overdue included).
   * "share": like bills. Udhaar due before the next money (or overdue, or with no date) is kept in
   * full; udhaar due later keeps a daily share (what is owed ÷ days until due) for each planning
   * day, so the full amount is there on the due day. Group shares are kept in full.
   */
  debtReserve?: "all" | "due_soon" | "share";
  /** Per-day amount active goals need to reach their dates; kept aside for each planning day. */
  goalDailyPaise?: Paise;
  /** Upper limit for goalDailyPaise × days (what the goals still need in total). */
  goalRemainingPaise?: Paise;
  /**
   * Learned slow days ahead and the gap on each (usual daily spending − what the day usually
   * brings). Only days after the planning window are kept aside: days inside it already assume
   * no money comes in. Kept at most half of what is left after bills and goals.
   */
  slowDayGaps?: Array<{ date: ISODate; gapPaise: Paise; reasons?: string[] }>;
  /**
   * Bills due after the planning window but within `billShareWindowDays`: keep a daily share
   * (what is left ÷ days until due, rounded up to the rupee) for each planning day, like goals.
   * Off by default; bills inside the window are always kept in full.
   */
  billDailyShare?: boolean;
  /** How far ahead bills get a daily share (default 31 days). */
  billShareWindowDays?: number;
  /**
   * A fixed limit for the day: today's number is worked out from the money there was before
   * today's own spending, and what was spent today is taken off it. Spending then lowers the
   * number by exactly what was spent, and money that comes in raises it. Paying a bill marked
   * paid today (runwayInput.billsPaidToday) is not counted as spending.
   */
  fixedDay?: boolean;
}

/** Today's fixed limit and what is left of it (set when fixedDay is on). */
export interface TodaySpend {
  /** What could be spent today before any of today's spending. */
  limitPaise: Paise;
  /** Own spending today taken off the limit (bill payments left out). */
  spentPaise: Paise;
  /** limit − spent, never below 0. */
  leftPaise: Paise;
  /** How far spending went past the limit (0 when within it). */
  overPaise: Paise;
  /** About how much lower tomorrow's number will be because of going over. */
  tomorrowLessPaise: Paise;
}

/** One later bill and what is kept for it now (daily share × planning days). */
export interface BillShareLine {
  title: string;
  dueDate: ISODate;
  amountPaise: Paise;
  perDayPaise: Paise;
  keptPaise: Paise;
  /** Set when the money has been filling up since this day (the bill's pot). */
  startDate?: ISODate;
}

/** One udhaar the person owes and what is kept for it now. */
export interface DebtKeptLine {
  name: string | null;
  dueDate: ISODate | null;
  keptPaise: Paise;
  /** Set when only a daily share is kept ("share" mode, due after the next money). */
  perDayPaise?: Paise;
  /** What is still owed on this udhaar (set with perDayPaise). */
  owedPaise?: Paise;
}

/** Shortest planning window when the next money date comes from the rhythm, by how much income changes. */
export function minRhythmPlanningDays(incomeVariability: string | null | undefined): number {
  if (incomeVariability === "regular") return 2;
  if (incomeVariability === "unpredictable" || incomeVariability === "intermittent") return 5;
  return 3;
}

/** What the spend number is made of, for the "How is this worked out?" sheet. */
export interface SafeToSpendBreakdown {
  confirmedCashPaise: Paise;
  billsPaise: Paise;
  debtKeptPaise: Paise;
  /** Owed in total but not due before the next money, so not kept aside. */
  debtNotDueYetPaise: Paise;
  goalSavedPaise: Paise;
  goalDaysPaise: Paise;
  bufferPaise: Paise;
  leftToSpendPaise: Paise;
  planningDays: number;
  horizonSource: "payout" | "rhythm" | "fallback";
  rhythmSource: "history" | "answer" | null;
  /** True when the smaller month-pace figure was used because the next money date is unknown. */
  usedMonthPace: boolean;
  /** Kept for learned slow days coming after the planning window. */
  slowDaysPaise: Paise;
  slowDaysCount: number;
  /** Why those days are slow ("Monday", "the end of the month"), without repeats. */
  slowDayReasons: string[];
  /** Kept now as daily shares of bills due after the planning window. */
  billSharePaise?: Paise;
  billShares?: BillShareLine[];
  /** Udhaar kept aside, one line per person (group splits are not listed). */
  debtLines?: DebtKeptLine[];
  /** What is kept is more than the money there is, by this much (0 when covered). */
  shortfallPaise?: Paise;
  /** Today's fixed limit (fixedDay). confirmedCashPaise is then the money before today's spending. */
  today?: TodaySpend;
}

export interface SafeToSpendResult {
  status: ConfirmedBalanceStatus;
  /** Confirmed liquid personal cash (cash + bank - not_mine + post-checkin deltas). */
  confirmedAvailableCashPaise: Paise | null;
  /** Available liquidity: max(0, C_owned - K_bills(H) - K_debt_due(H) - B). */
  availableLiquidityPaise: Paise | null;
  /** Unencumbered capital: max(0, confirmed - peer/group liabilities - safeBuffer). */
  sustainableCapitalPaise: Paise | null;
  /** Safe-to-spend until next expected income date (or conservative horizon). */
  safeToSpendUntilNextIncomePaise: Paise | null;
  /** Safe-to-spend for the next 7 days (today..today+6), deducting overdue + 7-day bills once. */
  safeToSpendThisWeekPaise: Paise | null;
  /** Recommended daily spending allowance over the active planning horizon. */
  dailySpendingAllowancePaise: Paise | null;
  /** Safe-to-spend remaining for the rest of the calendar month. */
  remainingMonthlyAllowancePaise: Paise | null;
  /** Shortfall if confirmed funds cannot cover liabilities, buffer, and due bills. */
  shortfallPaise: Paise;
  /** Plain parts of the spend number (null when cash is not confirmed). */
  breakdown?: SafeToSpendBreakdown;
  /** Today's fixed limit and what is left (fixedDay only). dailySpendingAllowancePaise is then what is left. */
  today?: TodaySpend;
  /** Expected date of the next money from the learned rhythm (never added to cash). */
  expectedInflowDate?: ISODate | null;
  /** True when no reliable future payout date is available (conservative mode). */
  isConservativeFallback: boolean;
  /** Next expected income date (informational; payout amount is NEVER added to cash). */
  nextExpectedIncomeDate: ISODate | null;
  /** Projected next payout amount (kept strictly separate from confirmed cash). */
  projectedNextIncomePaise: Paise;
  planningHorizonDays: number;
  remainingDaysInMonth: number;
  inputs: {
    totalLiabilitiesPaise: Paise;
    peerDebtLiabilityPaise: Paise;
    groupLiabilityPaise: Paise;
    totalReceivablesPaise: Paise;
    safeBufferPaise: Paise;
    overdueCommitmentsPaise: Paise;
    upcomingCommitmentsUntilIncomePaise: Paise;
    upcomingCommitmentsWeekPaise: Paise;
    upcomingCommitmentsMonthPaise: Paise;
    explicitReservedGoalsPaise: Paise;
  };
  explanation: string[];
  reason?: string;
}

function diffCalendarDays(fromISO: ISODate, toISO: ISODate): number {
  const [fy, fm, fd] = fromISO.split("-").map(Number);
  const [ty, tm, td] = toISO.split("-").map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86400000);
}

/**
 * Computes deterministic safe-to-spend, daily allowance, and remaining monthly allowance.
 * With fixedDay, the daily number is a limit for the day that spending counts down.
 */
export function calculateSafeToSpend(input: SafeToSpendInput): SafeToSpendResult {
  const now = computeSafeToSpend(input);
  if (!input.fixedDay || now.status !== "CONFIRMED" || now.dailySpendingAllowancePaise === null) return now;

  // The same money as it was before today's own spending: leave out today's own expenses,
  // except ones that paid a bill marked paid today (matched by amount, once each).
  const paidBills = (input.runwayInput.billsPaidToday ?? []).map((b) => b.amount).filter((a) => isValidPaise(a) && a > 0);
  const morningTx = input.runwayInput.transactionsSinceCheckin.filter((tx) => {
    if (tx.type !== "expense" || tx.ownership !== "mine" || tx.date !== input.todayISO) return true;
    const i = paidBills.indexOf(tx.amount);
    if (i >= 0) {
      paidBills.splice(i, 1);
      return true;
    }
    return false;
  });
  const morning =
    morningTx.length === input.runwayInput.transactionsSinceCheckin.length
      ? now
      : computeSafeToSpend({ ...input, runwayInput: { ...input.runwayInput, transactionsSinceCheckin: morningTx } });
  if (morning.status !== "CONFIRMED" || morning.dailySpendingAllowancePaise === null || morning.confirmedAvailableCashPaise === null) {
    return now;
  }
  // Spent = what the balance actually counted for those expenses (a check-in today already includes earlier ones).
  const spentPaise = Math.max(0, safeSub(morning.confirmedAvailableCashPaise, now.confirmedAvailableCashPaise ?? 0));
  const limitPaise = morning.dailySpendingAllowancePaise;
  const leftPaise = Math.max(0, safeSub(limitPaise, spentPaise));
  const overPaise = Math.max(0, safeSub(spentPaise, limitPaise));
  // Going over comes out of the coming days, shared over the same planning days.
  const tomorrowLessPaise = overPaise > 0 ? Math.ceil(overPaise / Math.max(1, morning.planningHorizonDays) / 100) * 100 : 0;
  const today: TodaySpend = { limitPaise, spentPaise, leftPaise, overPaise, tomorrowLessPaise };
  return {
    ...now,
    dailySpendingAllowancePaise: leftPaise,
    today,
    // The sheet explains the day's limit, so it shows the money before today's spending.
    breakdown: morning.breakdown ? { ...morning.breakdown, today } : now.breakdown,
  };
}

function computeSafeToSpend(input: SafeToSpendInput): SafeToSpendResult {
  const { runwayInput, todayISO } = input;

  if (!isValidISODate(todayISO)) {
    return {
      status: "INVALID_INPUT",
      confirmedAvailableCashPaise: null,
      availableLiquidityPaise: null,
      sustainableCapitalPaise: null,
      safeToSpendUntilNextIncomePaise: null,
      safeToSpendThisWeekPaise: null,
      dailySpendingAllowancePaise: null,
      remainingMonthlyAllowancePaise: null,
      shortfallPaise: 0,
      isConservativeFallback: true,
      nextExpectedIncomeDate: null,
      projectedNextIncomePaise: 0,
      planningHorizonDays: 0,
      remainingDaysInMonth: 0,
      inputs: {
        totalLiabilitiesPaise: 0,
        peerDebtLiabilityPaise: 0,
        groupLiabilityPaise: 0,
        totalReceivablesPaise: 0,
        safeBufferPaise: 0,
        overdueCommitmentsPaise: 0,
        upcomingCommitmentsUntilIncomePaise: 0,
        upcomingCommitmentsWeekPaise: 0,
        upcomingCommitmentsMonthPaise: 0,
        explicitReservedGoalsPaise: 0,
      },
      explanation: [],
      reason: `Invalid todayISO date: ${todayISO}. Expected YYYY-MM-DD.`,
    };
  }

  const balanceRes = calculateConfirmedBalance(runwayInput);
  if (balanceRes.status !== "CONFIRMED" || balanceRes.confirmedBalancePaise === null) {
    return {
      status: balanceRes.status,
      confirmedAvailableCashPaise: null,
      availableLiquidityPaise: null,
      sustainableCapitalPaise: null,
      safeToSpendUntilNextIncomePaise: null,
      safeToSpendThisWeekPaise: null,
      dailySpendingAllowancePaise: null,
      remainingMonthlyAllowancePaise: null,
      shortfallPaise: 0,
      isConservativeFallback: true,
      nextExpectedIncomeDate: null,
      projectedNextIncomePaise: 0,
      planningHorizonDays: 0,
      remainingDaysInMonth: 0,
      inputs: {
        totalLiabilitiesPaise: 0,
        peerDebtLiabilityPaise: 0,
        groupLiabilityPaise: 0,
        totalReceivablesPaise: 0,
        safeBufferPaise: 0,
        overdueCommitmentsPaise: 0,
        upcomingCommitmentsUntilIncomePaise: 0,
        upcomingCommitmentsWeekPaise: 0,
        upcomingCommitmentsMonthPaise: 0,
        explicitReservedGoalsPaise: 0,
      },
      explanation: [],
      reason: balanceRes.reason,
    };
  }

  const confirmedAvailableCashPaise = balanceRes.confirmedBalancePaise;
  // Note: balanceRes.peerLiabilityPaise already includes BOTH peer debts (you_owe) AND group splits (you_owe).
  const totalLiabilitiesPaise = balanceRes.peerLiabilityPaise ?? 0;
  const groupLiabilityPaise = balanceRes.groupLiabilityPaise ?? 0;
  const peerDebtLiabilityPaise = Math.max(0, totalLiabilitiesPaise - groupLiabilityPaise);
  const totalReceivablesPaise = balanceRes.peerReceivablePaise ?? 0;

  const safeBufferPaise: Paise =
    runwayInput.profile.safeRunwayBuffer !== null &&
    runwayInput.profile.safeRunwayBuffer !== undefined &&
    isValidPaise(runwayInput.profile.safeRunwayBuffer)
      ? runwayInput.profile.safeRunwayBuffer
      : 0;

  const explicitReservedGoalsPaise: Paise =
    input.explicitReservedGoalsPaise !== undefined && isValidPaise(input.explicitReservedGoalsPaise)
      ? input.explicitReservedGoalsPaise
      : 0;


  // Determine next reliable expected payout date (ONLY for planning horizon; payout money is NOT added to cash)
  const upcomingPayouts = (runwayInput.payouts ?? [])
    .filter((p) => {
      if (!p || p.status === "cancelled" || p.status === "settled" || p.status === "unearned") return false;
      const rem = Math.max(0, (p.expected ?? 0) - (p.received ?? 0));
      return rem > 0 && !!p.expectedDate && isValidISODate(p.expectedDate) && p.expectedDate >= todayISO;
    })
    .sort((a, b) => a.expectedDate!.localeCompare(b.expectedDate!));

  const nextPayout = upcomingPayouts[0] ?? null;
  const nextExpectedIncomeDate = nextPayout?.expectedDate ?? null;
  const projectedNextIncomePaise = nextPayout ? Math.max(0, nextPayout.expected - nextPayout.received) : 0;
  const rhythm = !nextExpectedIncomeDate && input.expectedNextInflow ? input.expectedNextInflow : null;
  const horizonSource: SafeToSpendBreakdown["horizonSource"] = nextExpectedIncomeDate ? "payout" : rhythm ? "rhythm" : "fallback";
  const isConservativeFallback = horizonSource === "fallback";

  const fallbackDays =
    input.conservativeFallbackDays && input.conservativeFallbackDays > 0
      ? Math.floor(input.conservativeFallbackDays)
      : deriveProtectionHorizon({
          workProfile: runwayInput.profile.workProfile,
          incomeVariability: runwayInput.profile.incomeVariability,
        });

  // Rhythm: days until money usually comes (the usual gap again when it is late), never shorter
  // than a small window that depends on how much income changes.
  const rhythmDays = rhythm
    ? Math.max(
        1,
        rhythm.overdue ? rhythm.typicalGapDays : rhythm.daysUntil,
        minRhythmPlanningDays(runwayInput.profile.incomeVariability)
      )
    : null;

  const planningHorizonDays = nextExpectedIncomeDate
    ? Math.max(1, diffCalendarDays(todayISO, nextExpectedIncomeDate))
    : rhythmDays ?? fallbackDays;

  // Bills due on the day money comes are kept too (it may arrive late in the day).
  const horizonEndDate =
    nextExpectedIncomeDate ?? (rhythmDays !== null ? addDays(todayISO, rhythmDays) : addDays(todayISO, planningHorizonDays - 1));
  const expectedInflowDate = rhythmDays !== null ? addDays(todayISO, rhythmDays) : null;

  const weekEndDate = addDays(todayISO, 6);
  const month = todayISO.slice(0, 7);
  const { to: monthEndDate, daysInMonth } = monthRange(month);
  const dayOfMonth = Number(todayISO.slice(8, 10));
  const remainingDaysInMonth = Math.max(1, daysInMonth - dayOfMonth + 1);

  // Partition upcoming & overdue non-peer commitments (never double-counting peer/group debts)
  let overdueCommitmentsPaise: Paise = 0;
  let upcomingCommitmentsUntilIncomePaise: Paise = 0;
  let upcomingCommitmentsWeekPaise: Paise = 0;
  let upcomingCommitmentsMonthPaise: Paise = 0;

  if (Array.isArray(runwayInput.commitments)) {
    for (const c of runwayInput.commitments) {
      if (!c || !isValidPaise(c.amount) || c.amount <= 0 || !isValidISODate(c.dueDate)) continue;
      if (c.dueDate < todayISO) {
        overdueCommitmentsPaise = safeAdd(overdueCommitmentsPaise, c.amount);
      } else {
        if (c.dueDate <= horizonEndDate) {
          upcomingCommitmentsUntilIncomePaise = safeAdd(upcomingCommitmentsUntilIncomePaise, c.amount);
        }
        if (c.dueDate <= weekEndDate) {
          upcomingCommitmentsWeekPaise = safeAdd(upcomingCommitmentsWeekPaise, c.amount);
        }
        if (c.dueDate <= monthEndDate) {
          upcomingCommitmentsMonthPaise = safeAdd(upcomingCommitmentsMonthPaise, c.amount);
        }
      }
    }
  }

  // Later bills: a daily share for each planning day (rounded up to the rupee), never more than
  // the bill. Bills due inside the window are already kept in full above.
  const billShares: BillShareLine[] = [];
  let billSharePaise: Paise = 0;
  let billShareWeekPaise: Paise = 0;
  if (input.billDailyShare && Array.isArray(runwayInput.commitments)) {
    const windowDays =
      input.billShareWindowDays && input.billShareWindowDays > 0 ? Math.floor(input.billShareWindowDays) : 31;
    const shareUntil = addDays(todayISO, windowDays);
    for (const c of runwayInput.commitments) {
      if (!c || !isValidPaise(c.amount) || c.amount <= 0 || !isValidISODate(c.dueDate)) continue;
      if (c.dueDate <= horizonEndDate || c.dueDate > shareUntil) continue;
      const daysLeft = Math.max(1, diffCalendarDays(todayISO, c.dueDate));
      const sharePerDay = Math.ceil(c.amount / daysLeft / 100) * 100;
      // The bill's pot: filling up a little each day since it was added, so the money builds up
      // over time instead of being needed all at once near the due day. Kept never less than the
      // plain daily share (which is what a bill added today gets).
      const start = c.startDate && isValidISODate(c.startDate) && c.startDate < todayISO && c.startDate < c.dueDate ? c.startDate : null;
      const potKept = (days: number): Paise => {
        if (!start) return 0;
        const totalDays = Math.max(1, diffCalendarDays(start, c.dueDate));
        const filledDays = Math.min(totalDays, diffCalendarDays(start, todayISO) + days);
        return Math.min(c.amount, Math.ceil((c.amount * filledDays) / totalDays / 100) * 100);
      };
      const shareKept = Math.min(c.amount, sharePerDay * planningHorizonDays);
      const fromPot = potKept(planningHorizonDays) > shareKept;
      const keptPaise = fromPot ? potKept(planningHorizonDays) : shareKept;
      const perDayPaise = fromPot ? Math.ceil(c.amount / Math.max(1, diffCalendarDays(start!, c.dueDate)) / 100) * 100 : sharePerDay;
      billSharePaise = safeAdd(billSharePaise, keptPaise);
      if (c.dueDate > weekEndDate) {
        billShareWeekPaise = safeAdd(billShareWeekPaise, Math.max(Math.min(c.amount, sharePerDay * 7), potKept(7)));
      }
      billShares.push({ title: c.title, dueDate: c.dueDate, amountPaise: c.amount, perDayPaise, keptPaise, ...(fromPot ? { startDate: start! } : {}) });
    }
    billShares.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }

  // Goals: money already saved into them (explicitReservedGoalsPaise) plus their per-day need
  // for each planning day, capped at what they still need.
  const goalDailyPaise = input.goalDailyPaise !== undefined && isValidPaise(input.goalDailyPaise) ? input.goalDailyPaise : 0;
  const goalCap = input.goalRemainingPaise !== undefined && isValidPaise(input.goalRemainingPaise) ? input.goalRemainingPaise : Number.MAX_SAFE_INTEGER;
  const goalDaysPaise = Math.min(goalCap, goalDailyPaise * planningHorizonDays);
  const goalsKeptPaise = safeAdd(explicitReservedGoalsPaise, goalDaysPaise);

  const reservedUntilIncome = safeAdd(
    safeAdd(safeAdd(overdueCommitmentsPaise, upcomingCommitmentsUntilIncomePaise), billSharePaise),
    goalsKeptPaise
  );
  // K_debt_due(H): unpaid you_owe peer debts due on or before horizonEndDate (including overdue)
  let dueDebtInHorizonPaise: Paise = 0;
  for (const d of runwayInput.peerDebts ?? []) {
    if (
      d &&
      d.direction === "you_owe" &&
      (d.status === "active" || d.status === "partially_settled") &&
      d.remainingAmountPaise > 0 &&
      d.dueDate &&
      isValidISODate(d.dueDate) &&
      d.dueDate <= horizonEndDate
    ) {
      dueDebtInHorizonPaise = safeAdd(dueDebtInHorizonPaise, d.remainingAmountPaise);
    }
  }
  // Per-person lines for the sheet: the udhaar actually kept under the chosen mode.
  const debtLines: DebtKeptLine[] = [];
  let peerKeptPaise: Paise = 0;
  let peerOwedPaise: Paise = 0;
  for (const d of runwayInput.peerDebts ?? []) {
    if (!d || d.direction !== "you_owe" || !(d.status === "active" || d.status === "partially_settled")) continue;
    if (!(d.remainingAmountPaise > 0)) continue;
    peerOwedPaise = safeAdd(peerOwedPaise, d.remainingAmountPaise);
    const due = d.dueDate && isValidISODate(d.dueDate) ? d.dueDate : null;
    if (input.debtReserve === "due_soon" && !(due && due <= horizonEndDate)) continue;
    if (input.debtReserve === "share" && due && due > horizonEndDate) {
      // Same rule as later bills: a daily share (rounded up to the rupee) for each planning day.
      const daysLeft = Math.max(1, diffCalendarDays(todayISO, due));
      const perDayPaise = Math.ceil(d.remainingAmountPaise / daysLeft / 100) * 100;
      const keptPaise = Math.min(d.remainingAmountPaise, perDayPaise * planningHorizonDays);
      peerKeptPaise = safeAdd(peerKeptPaise, keptPaise);
      debtLines.push({ name: d.personName ?? null, dueDate: due, keptPaise, perDayPaise, owedPaise: d.remainingAmountPaise });
      continue;
    }
    peerKeptPaise = safeAdd(peerKeptPaise, d.remainingAmountPaise);
    debtLines.push({ name: d.personName ?? null, dueDate: due, keptPaise: d.remainingAmountPaise });
  }
  // Debt kept aside: everything owed ("all"), only what is due before the next money ("due_soon"),
  // or udhaar due later as a daily share plus everything else in full ("share").
  const debtKeptPaise =
    input.debtReserve === "due_soon"
      ? Math.min(totalLiabilitiesPaise, dueDebtInHorizonPaise)
      : input.debtReserve === "share"
        ? Math.min(totalLiabilitiesPaise, safeAdd(peerKeptPaise, Math.max(0, totalLiabilitiesPaise - peerOwedPaise)))
        : totalLiabilitiesPaise;
  debtLines.sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
  const sustainableCapitalRaw = safeSub(safeSub(confirmedAvailableCashPaise, debtKeptPaise), safeBufferPaise);
  const sustainableCapitalPaise = Math.max(0, sustainableCapitalRaw);

  const availableLiquidityPaise = Math.max(
    0,
    safeSub(
      confirmedAvailableCashPaise,
      safeAdd(safeAdd(reservedUntilIncome, dueDebtInHorizonPaise), safeBufferPaise)
    )
  );
  const rawAfterCommitments = safeSub(sustainableCapitalRaw, reservedUntilIncome);
  const shortfallPaise = rawAfterCommitments < 0 ? Math.abs(rawAfterCommitments) : 0;

  // Slow days after the planning window: keep their gap now, capped at half of what is left.
  const leftBeforeSlow = Math.max(0, safeSub(sustainableCapitalPaise, reservedUntilIncome));
  let slowGapTotal = 0;
  let slowDaysCount = 0;
  const slowReasons: string[] = [];
  for (const g of input.slowDayGaps ?? []) {
    if (!g || !isValidISODate(g.date) || g.date <= horizonEndDate || !isValidPaise(g.gapPaise) || g.gapPaise <= 0) continue;
    slowGapTotal = safeAdd(slowGapTotal, g.gapPaise);
    slowDaysCount += 1;
    for (const r of g.reasons ?? []) if (!slowReasons.includes(r)) slowReasons.push(r);
  }
  const slowDaysPaise = Math.min(slowGapTotal, Math.floor(leftBeforeSlow / 2));
  const safeToSpendUntilNextIncomePaise = Math.max(0, safeSub(leftBeforeSlow, slowDaysPaise));
  const reservedForWeek = safeAdd(
    safeAdd(safeAdd(overdueCommitmentsPaise, upcomingCommitmentsWeekPaise), billShareWeekPaise),
    safeAdd(explicitReservedGoalsPaise, Math.min(goalCap, goalDailyPaise * 7))
  );
  const safeToSpendThisWeekPaise = Math.max(0, safeSub(sustainableCapitalPaise, reservedForWeek));
  const dailyAllowanceOverHorizon = Math.floor(safeToSpendUntilNextIncomePaise / planningHorizonDays);

  const reservedForMonth = safeAdd(
    safeAdd(overdueCommitmentsPaise, upcomingCommitmentsMonthPaise),
    safeAdd(explicitReservedGoalsPaise, Math.min(goalCap, goalDailyPaise * remainingDaysInMonth))
  );
  const remainingMonthlyAllowancePaise = Math.max(0, safeSub(sustainableCapitalPaise, reservedForMonth));
  const dailyMonthlyPace = Math.floor(remainingMonthlyAllowancePaise / remainingDaysInMonth);

  // Use the more conservative daily pace when next expected income is after month-end,
  // unknown, or on a 1-day same-day horizon (so a 1-day horizon never recommends spending
  // cash needed for tomorrow's bills).
  // A learned rhythm already keeps bills up to the day money comes and plans at least 2 days,
  // so the month pace is only needed when the next money date is truly unknown.
  const usedMonthPace = !(
    (nextExpectedIncomeDate && nextExpectedIncomeDate <= monthEndDate && planningHorizonDays > 1) ||
    rhythmDays !== null
  );
  const dailySpendingAllowancePaise = usedMonthPace
    ? Math.min(dailyAllowanceOverHorizon, dailyMonthlyPace)
    : dailyAllowanceOverHorizon;

  const explanation: string[] = [
    `Confirmed available cash: ₹${(confirmedAvailableCashPaise / 100).toLocaleString("en-IN")}.`,
  ];
  if (debtKeptPaise > 0) {
    explanation.push(
      `Reserved ₹${(debtKeptPaise / 100).toLocaleString("en-IN")} for outstanding peer & group liabilities.`
    );
  }
  if (safeBufferPaise > 0) {
    explanation.push(`Protected ₹${(safeBufferPaise / 100).toLocaleString("en-IN")} emergency safety buffer.`);
  }
  if (overdueCommitmentsPaise > 0) {
    explanation.push(
      `Included ₹${(overdueCommitmentsPaise / 100).toLocaleString("en-IN")} in overdue bills.`
    );
  }
  if (upcomingCommitmentsUntilIncomePaise > 0) {
    explanation.push(
      `Set aside ₹${(upcomingCommitmentsUntilIncomePaise / 100).toLocaleString("en-IN")} for bills due before ${horizonEndDate}.`
    );
  }
  if (billSharePaise > 0) {
    explanation.push(
      `Kept ₹${(billSharePaise / 100).toLocaleString("en-IN")} as a daily share of bills due later.`
    );
  }
  if (goalsKeptPaise > 0) {
    explanation.push(
      `Set aside ₹${(goalsKeptPaise / 100).toLocaleString("en-IN")} for explicitly reserved goals.`
    );
  }
  if (rhythm && rhythmDays !== null) {
    explanation.push(
      `Money usually comes again in about ${rhythmDays} day${rhythmDays === 1 ? "" : "s"} (${rhythm.source === "history" ? "learned from your entries" : "from how you said you get paid"}); expected money is not counted as cash.`
    );
  } else if (isConservativeFallback) {
    explanation.push(
      `No confirmed future payout date found; using a conservative ${planningHorizonDays}-day horizon based on confirmed funds only.`
    );
  } else {
    explanation.push(
      `Next expected payout on ${nextExpectedIncomeDate} (${planningHorizonDays} days away); projected payout is not counted as cash.`
    );
  }
  if (shortfallPaise > 0) {
    explanation.push(
      `Shortfall of ₹${(shortfallPaise / 100).toLocaleString("en-IN")} to cover all liabilities, buffer, and due bills.`
    );
  }

  return {
    status: "CONFIRMED",
    confirmedAvailableCashPaise,
    availableLiquidityPaise,
    sustainableCapitalPaise,
    safeToSpendUntilNextIncomePaise,
    safeToSpendThisWeekPaise,
    dailySpendingAllowancePaise,
    remainingMonthlyAllowancePaise,
    shortfallPaise,
    breakdown: {
      confirmedCashPaise: confirmedAvailableCashPaise,
      billsPaise: safeAdd(overdueCommitmentsPaise, upcomingCommitmentsUntilIncomePaise),
      debtKeptPaise,
      debtNotDueYetPaise: Math.max(0, totalLiabilitiesPaise - debtKeptPaise),
      goalSavedPaise: explicitReservedGoalsPaise,
      goalDaysPaise,
      bufferPaise: safeBufferPaise,
      leftToSpendPaise: safeToSpendUntilNextIncomePaise,
      planningDays: planningHorizonDays,
      horizonSource,
      rhythmSource: rhythm ? rhythm.source : null,
      usedMonthPace,
      slowDaysPaise,
      slowDaysCount: slowDaysPaise > 0 ? slowDaysCount : 0,
      slowDayReasons: slowDaysPaise > 0 ? slowReasons : [],
      billSharePaise,
      billShares,
      debtLines,
      shortfallPaise,
    },
    expectedInflowDate,
    isConservativeFallback,
    nextExpectedIncomeDate,
    projectedNextIncomePaise,
    planningHorizonDays,
    remainingDaysInMonth,
    inputs: {
      totalLiabilitiesPaise,
      peerDebtLiabilityPaise,
      groupLiabilityPaise,
      totalReceivablesPaise,
      safeBufferPaise,
      overdueCommitmentsPaise,
      upcomingCommitmentsUntilIncomePaise,
      upcomingCommitmentsWeekPaise,
      upcomingCommitmentsMonthPaise,
      explicitReservedGoalsPaise: goalsKeptPaise,
    },
    explanation,
  };
}
