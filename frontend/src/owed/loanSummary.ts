// Loan numbers, derived from the loan's kisht rows (no stored counters): ₹ left, kisht left, next kisht,
// and what was paid this month. Integer paise only.
import { loanInterest, type LoanInterest } from "./loanMath";
import type { ISODate, LoanWithKisht, Paise } from "../types/contracts";

export interface LoanSummary {
  loanId: string;
  lenderName: string;
  title: string;
  leftPaise: Paise;
  kishtLeft: number;
  kishtPaid: number;
  nextDue: ISODate | null;
  nextKishtId: string | null;
  nextKishtPaise: Paise;
  paidThisMonthPaise: Paise;
  /** 0–100, share of kisht already paid (paid ÷ (paid + left)). */
  paidPercent: number;
  /** Interest, when the amount borrowed is known; otherwise null. */
  interest: LoanInterest | null;
}

export function summarizeLoan(loan: LoanWithKisht, todayISO: ISODate): LoanSummary {
  const month = todayISO.slice(0, 7);
  const upcoming = loan.kisht.filter((k) => k.status === "upcoming").sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const paid = loan.kisht.filter((k) => k.status === "paid");
  const leftPaise = upcoming.reduce((s, k) => s + k.amountPaise, 0);
  const paidThisMonthPaise = paid
    .filter((k) => (k.paidOn ?? "").slice(0, 7) === month)
    .reduce((s, k) => s + k.amountPaise, 0);
  const total = paid.length + upcoming.length;
  return {
    loanId: loan.id,
    lenderName: loan.lender_name,
    title: loan.title,
    leftPaise,
    kishtLeft: upcoming.length,
    kishtPaid: paid.length,
    nextDue: upcoming[0]?.dueDate ?? null,
    nextKishtId: upcoming[0]?.id ?? null,
    nextKishtPaise: upcoming[0]?.amountPaise ?? 0,
    paidThisMonthPaise,
    paidPercent: total > 0 ? Math.floor((paid.length * 100) / total) : 0,
    interest:
      upcoming.length > 0
        ? loanInterest({
            kishtPaise: upcoming[0].amountPaise,
            kishtLeft: upcoming.length,
            principalPaise: loan.principal_paise == null ? null : Number(loan.principal_paise),
            totalKisht: loan.total_kisht ?? null,
            every: loan.kisht_every,
          })
        : null,
  };
}

export interface LoansTotals {
  /** Everything still to pay on active loans. */
  leftPaise: Paise;
  activeCount: number;
  /** Kisht paid this calendar month (the month of todayISO). */
  paidThisMonthPaise: Paise;
  /** Loans taken this month (taken_on in this month); old loans typed in later are not counted. */
  takenThisMonthPaise: Paise;
}

export function summarizeLoans(loans: LoanWithKisht[], todayISO: ISODate): LoansTotals {
  const month = todayISO.slice(0, 7);
  let leftPaise = 0;
  let activeCount = 0;
  let paidThisMonthPaise = 0;
  let takenThisMonthPaise = 0;
  for (const loan of loans) {
    const s = summarizeLoan(loan, todayISO);
    paidThisMonthPaise += s.paidThisMonthPaise;
    if (loan.status === "active" && s.kishtLeft > 0) {
      leftPaise += s.leftPaise;
      activeCount += 1;
    }
    if (loan.taken_on && loan.taken_on.slice(0, 7) === month) {
      // A loan taken this month: what it adds to what you owe is every kisht not cancelled.
      takenThisMonthPaise += loan.kisht.filter((k) => k.status !== "cancelled").reduce((t, k) => t + k.amountPaise, 0);
    }
  }
  return { leftPaise, activeCount, paidThisMonthPaise, takenThisMonthPaise };
}
