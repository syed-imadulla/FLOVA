import { recordDebtSettlement } from "../services/peerDebts";
import type { DebtSettlement, Paise, PeerDebt, Person } from "../types/contracts";

export interface OwedDebtCandidate {
  debt: PeerDebt;
  personName: string;
}

export type DebtNameMatchResult =
  | { status: "owes_nobody"; candidates: [] }
  | { status: "matched"; match: OwedDebtCandidate; candidates: OwedDebtCandidate[] }
  | { status: "ambiguous"; candidates: OwedDebtCandidate[] }
  | { status: "no_match"; candidates: OwedDebtCandidate[] };

export interface DebtRepaymentOffer {
  debt: PeerDebt;
  personName: string;
  amountPaise: Paise;
  cappedFromPaise: Paise | null;
  /** Paid back in cash or from the bank (UPI = bank). Asked on the card before Record; never guessed. */
  method?: "cash" | "bank" | null;
}

function normName(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function matchOwedDebtByName(
  rawName: string | null | undefined,
  peerDebts: PeerDebt[],
  people: Person[]
): DebtNameMatchResult {
  const nameById = new Map<string, string>();
  for (const p of people) {
    nameById.set(p.id, p.name);
  }

  const candidates: OwedDebtCandidate[] = [];
  for (const d of peerDebts) {
    if (d.direction === "you_owe" && d.remaining_amount_paise > 0) {
      candidates.push({
        debt: d,
        personName: nameById.get(d.person_id) ?? "Contact",
      });
    }
  }

  if (candidates.length === 0) {
    return { status: "owes_nobody", candidates: [] };
  }

  const query = normName(rawName);
  if (!query) {
    return { status: "no_match", candidates };
  }

  const exact = candidates.filter((c) => normName(c.personName) === query);
  if (exact.length === 1) {
    return { status: "matched", match: exact[0], candidates };
  }
  if (exact.length > 1) {
    return { status: "ambiguous", candidates: exact };
  }

  const starts = candidates.filter((c) => normName(c.personName).startsWith(query));
  if (starts.length === 1) {
    return { status: "matched", match: starts[0], candidates };
  }
  if (starts.length > 1) {
    return { status: "ambiguous", candidates: starts };
  }

  return { status: "no_match", candidates };
}

export function prepareDebtRepaymentOffer(
  requestedPaise: Paise,
  debt: PeerDebt,
  personName: string
): DebtRepaymentOffer {
  const cap = Math.max(0, debt.remaining_amount_paise);
  const amountPaise = Math.min(Math.max(0, requestedPaise), cap);
  return {
    debt,
    personName,
    amountPaise,
    cappedFromPaise: requestedPaise > cap ? requestedPaise : null,
  };
}

export async function confirmDebtRepayment(
  offer: DebtRepaymentOffer,
  recorder: (
    debt: PeerDebt,
    input: {
      direction: "repayment_out";
      amountPaise: Paise;
      settledAt: string;
      notes: string;
      paymentMode?: string | null;
    }
  ) => Promise<DebtSettlement> = recordDebtSettlement
): Promise<DebtSettlement> {
  return recorder(offer.debt, {
    direction: "repayment_out",
    amountPaise: offer.amountPaise,
    settledAt: new Date().toISOString(),
    notes: "Recorded by voice",
    paymentMode: offer.method ?? null,
  });
}
