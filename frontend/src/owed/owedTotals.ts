// One "still to give" / "will get" total for every screen: Home, the Udhaar & loans hub, the slow-week card
// and Ask FLOVA. People + group shares, never netted against each other (money you will get is not cash yet).
import { computeMoneyOverview } from "../services/peerDebts";
import type { GroupExpenseSplit, Paise, PeerDebt } from "../types/contracts";

export interface OwedTotals {
  /** Everything you still have to give back: udhaar you took + your open group shares. */
  givePaise: Paise;
  /** Everything people still have to give you: udhaar you gave + group shares owed to you. */
  getPaise: Paise;
  groupGivePaise: Paise;
  groupGetPaise: Paise;
}

export function owedTotals(peerDebts: PeerDebt[], groupSplits: GroupExpenseSplit[] = []): OwedTotals {
  const o = computeMoneyOverview([], peerDebts, groupSplits);
  return {
    givePaise: o.totalToRepayPaise,
    getPaise: o.totalToReceivePaise,
    groupGivePaise: o.groupToRepayPaise,
    groupGetPaise: o.groupToReceivePaise,
  };
}
