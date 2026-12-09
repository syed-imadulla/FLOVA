// One loader for the good-week / lean-week features, so Home, Ask FLOVA and voice all read
// the same 9 weeks of earnings and the same udhaar history.
import { useEffect, useState } from "react";
import { shiftISODate } from "../app/weekChartModel";
import { useDataVersion } from "../data/DataVersionProvider";
import { listTransactions } from "../services/data";
import { listDebtSettlements, listPeerDebts } from "../services/peerDebts";
import type { DebtSettlement, ISODate, PeerDebt, Transaction } from "../types/contracts";

/** 8 completed Mon–Sun weeks plus the current week. */
export const STABILITY_HISTORY_DAYS = 63;

export interface StabilityData {
  transactions: Transaction[];
  peerDebts: PeerDebt[];
  debtSettlements: DebtSettlement[];
  loaded: boolean;
}

const EMPTY: StabilityData = { transactions: [], peerDebts: [], debtSettlements: [], loaded: false };

export function useStabilityData(userId: string | null | undefined, todayISO: ISODate): StabilityData {
  const { version } = useDataVersion();
  const [state, setState] = useState<StabilityData>(EMPTY);

  useEffect(() => {
    let active = true;
    if (!userId) {
      setState(EMPTY);
      return;
    }
    Promise.all([
      listTransactions({ from: shiftISODate(todayISO, -STABILITY_HISTORY_DAYS), to: todayISO, limit: 1000 }),
      listPeerDebts().catch(() => [] as PeerDebt[]),
      listDebtSettlements().catch(() => [] as DebtSettlement[]),
    ])
      .then(([transactions, peerDebts, debtSettlements]) => {
        if (active) setState({ transactions, peerDebts, debtSettlements, loaded: true });
      })
      .catch(() => {
        if (active) setState({ ...EMPTY, loaded: true });
      });
    return () => {
      active = false;
    };
  }, [userId, todayISO, version]);

  return state;
}
