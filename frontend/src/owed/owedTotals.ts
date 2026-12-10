// One "still to give" / "will get" total for every screen: Home, the Udhaar & loans hub, the slow-week card
// and Ask FLOVA. People + group shares, never netted against each other (money you will get is not cash yet).
import { computeMoneyOverview } from "../services/peerDebts";
import { summarizeLoans } from "./loanSummary";
import type { GroupExpenseSplit, ISODate, LoanWithKisht, Paise, PeerDebt } from "../types/contracts";

export interface OwedTotals {
  /** Everything you still have to give back: udhaar you took + your open group shares + loan kisht left. */
  givePaise: Paise;
  /** Everything people still have to give you: udhaar you gave + group shares owed to you. */
  getPaise: Paise;
  groupGivePaise: Paise;
  groupGetPaise: Paise;
  /** Kisht still to pay on active loans (already included in givePaise). */
  loanGivePaise: Paise;
  activeLoanCount: number;
}

export function owedTotals(
  peerDebts: PeerDebt[],
  groupSplits: GroupExpenseSplit[] = [],
  loans: LoanWithKisht[] = [],
  todayISO: ISODate = "1970-01-01"
): OwedTotals {
  const o = computeMoneyOverview([], peerDebts, groupSplits);
  const l = summarizeLoans(loans, todayISO);
  return {
    givePaise: o.totalToRepayPaise + l.leftPaise,
    loanGivePaise: l.leftPaise,
    activeLoanCount: l.activeCount,
    getPaise: o.totalToReceivePaise,
    groupGivePaise: o.groupToRepayPaise,
    groupGetPaise: o.groupToReceivePaise,
  };
}
