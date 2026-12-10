// Pure good-week udhaar repayment & monthly debt progress (Phase 2: Shrink debt).
// Integer paise only, no React, no I/O. Weeks Mon–Sun and months in Asia/Kolkata.

import { isoTimestampToLocalDate } from "../data/dates";
import type { DebtObligationItem } from "../engine/debtRepaymentPlanner";
import { summarizeLoans } from "../owed/loanSummary";
import { owedTotals } from "../owed/owedTotals";
import type { DebtSettlement, GroupExpenseSplit, ISODate, LoanWithKisht, Paise, PeerDebt } from "../types/contracts";
import { mondayOfWeek, type WeekPatternResult } from "./weekPattern";

const ROUND_STEP_PAISE = 5000; // ₹50
const MIN_SUGGESTED_REPAY_PAISE = 10000; // ₹100

export interface SuggestDebtPaymentInput {
  weekPattern: Pick<
    WeekPatternResult,
    "goodWeek" | "leanWeek" | "extraEarnedPaise" | "suggestedKeepPaise"
  > & { isGoodWeekEarnings?: boolean };
  obligations: DebtObligationItem[];
  peerDebts: PeerDebt[];
  settlements: DebtSettlement[];
  todayISO: ISODate;
  safeToSpendThisWeekPaise: Paise;
}

export interface DebtPaymentSuggestion {
  debtId: string;
  creditorName: string;
  amountPaise: Paise;
  reason: string;
}

export interface MonthDebtProgressInput {
  peerDebts: PeerDebt[];
  settlements: DebtSettlement[];
  todayISO: ISODate;
  /** Open group shares; your share counts in "still to give", like on the Udhaar & loans hub. */
  groupSplits?: GroupExpenseSplit[];
  /** Loans with kisht: kisht left count in "still to give", kisht paid this month in "gave back",
   *  loans taken this month (taken_on) in "took". */
  loans?: LoanWithKisht[];
}

export interface MonthDebtProgressResult {
  borrowedPaise: Paise;
  repaidPaise: Paise;
  /** repaidPaise - borrowedPaise; positive means debt went down this month. */
  netChangePaise: number;
  /** Still to give: udhaar you took plus your open group shares (same as the hub and Home). */
  owedNowPaise: Paise;
}

function toLocalISODate(raw: string): ISODate {
  if (!raw) return "";
  return raw.length > 10 ? isoTimestampToLocalDate(raw) : raw.slice(0, 10);
}

export function suggestGoodWeekDebtPayment(
  input: SuggestDebtPaymentInput
): DebtPaymentSuggestion | null {
  const isGood = Boolean(
    input.weekPattern.goodWeek || input.weekPattern.isGoodWeekEarnings
  );
  if (!isGood || input.weekPattern.leanWeek) return null;

  const oweById = new Map<string, PeerDebt>();
  for (const d of input.peerDebts) {
    if (d.direction === "you_owe" && d.remaining_amount_paise > 0) {
      oweById.set(d.id, d);
    }
  }
  if (oweById.size === 0) return null;

  const eligible = input.obligations
    .filter(
      (o) =>
        o.source === "peer_debt" &&
        o.remainingAmountPaise > 0 &&
        oweById.has(o.id)
    )
    .sort((a, b) => a.priorityRank - b.priorityRank);

  if (eligible.length === 0) return null;
  const top = eligible[0];
  const debt = oweById.get(top.id)!;

  const isUrgent =
    top.urgency === "overdue" ||
    top.urgency === "due_soon" ||
    (top.daysUntilDue !== null && top.daysUntilDue <= 7);

  const extra = Math.max(0, Math.round(input.weekPattern.extraEarnedPaise));
  const basePaise = isUrgent ? Math.round(extra * 0.5) : Math.round(extra * 0.25);

  const today = input.todayISO.slice(0, 10);
  const weekStart = mondayOfWeek(today);
  let repaidThisWeekPaise = 0;
  for (const s of input.settlements) {
    if (s.direction !== "repayment_out") continue;
    const d = toLocalISODate(s.settled_at);
    if (d >= weekStart && d <= today) {
      repaidThisWeekPaise += s.amount_paise;
    }
  }

  const afterRepaid = Math.max(0, basePaise - repaidThisWeekPaise);
  const remainingCap = Math.min(
    afterRepaid,
    top.remainingAmountPaise,
    debt.remaining_amount_paise
  );
  const availableAfterKeep = Math.max(
    0,
    Math.round(input.safeToSpendThisWeekPaise) -
      Math.max(0, Math.round(input.weekPattern.suggestedKeepPaise))
  );
  const capped = Math.min(remainingCap, availableAfterKeep);
  const floored = Math.floor(capped / ROUND_STEP_PAISE) * ROUND_STEP_PAISE;

  if (floored < MIN_SUGGESTED_REPAY_PAISE) return null;

  return {
    debtId: top.id,
    creditorName: top.creditorName,
    amountPaise: floored,
    reason: isUrgent
      ? `Urgent debt (${top.urgency}) to ${top.creditorName}: using 50% of good-week extra minus repayments this week.`
      : `Top-priority debt to ${top.creditorName}: using 25% of good-week extra minus repayments this week.`,
  };
}

export function monthDebtProgress(
  input: MonthDebtProgressInput
): MonthDebtProgressResult {
  const monthPrefix = input.todayISO.slice(0, 7);
  let borrowedPaise = 0;
  let repaidPaise = 0;
  const owedNowPaise = owedTotals(input.peerDebts, input.groupSplits ?? [], input.loans ?? [], input.todayISO).givePaise;
  const loanMonth = summarizeLoans(input.loans ?? [], input.todayISO);
  borrowedPaise += loanMonth.takenThisMonthPaise;
  repaidPaise += loanMonth.paidThisMonthPaise;

  for (const d of input.peerDebts) {
    if (d.direction !== "you_owe") continue;
    // created_at carries the date the money was taken (the hub asks "When was it?").
    const createdMonth = toLocalISODate(d.created_at).slice(0, 7);
    if (createdMonth === monthPrefix) {
      borrowedPaise += d.total_amount_paise;
    }
  }

  for (const s of input.settlements) {
    if (s.direction !== "repayment_out") continue;
    const settledMonth = toLocalISODate(s.settled_at).slice(0, 7);
    if (settledMonth === monthPrefix) {
      repaidPaise += s.amount_paise;
    }
  }

  return {
    borrowedPaise,
    repaidPaise,
    netChangePaise: repaidPaise - borrowedPaise,
    owedNowPaise,
  };
}
