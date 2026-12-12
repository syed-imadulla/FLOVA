// =====================================================================
// FLOVA | Paying an open bill by voice
// "Paid rent 3000" is spending AND the rent bill being paid. Without a link the
// money leaves the balance and stays reserved for the bill, so it is counted
// twice. This finds the open bill a payment most likely belongs to; the person
// is always asked ("Is this your Rent bill?") before the bill is marked paid.
// Pure rules only.
// =====================================================================

import type { ISODate, Paise, RunwayInput } from "../types/contracts";

export interface OpenBillMatch {
  id: string;
  title: string;
  dueDate: ISODate;
  amountPaise: Paise;
}

type Commitment = RunwayInput["commitments"][number];

/** Bills due within this many days ahead (or already overdue) can be the one being paid now. */
export const BILL_MATCH_DAYS_AHEAD = 10;

const STOP = new Set(["bill", "the", "my", "of", "for", "and", "fee", "fees", "payment", "monthly"]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !STOP.has(w));
}

function addDaysISO(iso: ISODate, days: number): ISODate {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Within ±10% (a bill paid with a small change in amount is still that bill). */
function closeAmount(a: Paise, b: Paise): boolean {
  return Math.abs(a - b) * 10 <= b;
}

/**
 * The open bill an expense most likely pays, or null. Only real stored bills (not projected
 * repeats), only bills due soon or overdue, and only when the name matches with a close amount,
 * or exactly one such bill has exactly this amount. Never decides alone: the caller asks.
 */
export function findOpenBillForPayment(
  item: { type?: string | null; amountPaise?: number | null; amount_paise?: number | null; ownership?: string | null; category?: string | null; description?: string | null },
  heard: string,
  commitments: Commitment[] | null | undefined,
  todayISO: ISODate
): OpenBillMatch | null {
  if (item.type !== "expense") return null;
  if (item.ownership && item.ownership !== "mine") return null;
  const amount = item.amountPaise ?? item.amount_paise ?? 0;
  if (!amount || amount <= 0) return null;

  const until = addDaysISO(todayISO, BILL_MATCH_DAYS_AHEAD);
  const open = (commitments ?? []).filter((c) => !c.projected && c.amount > 0 && c.dueDate <= until);
  if (open.length === 0) return null;

  const said = new Set(words(`${heard} ${item.description ?? ""} ${item.category ?? ""}`));
  const named = open.filter((c) => words(c.title).some((w) => said.has(w)) && closeAmount(amount, c.amount));
  const pick = (list: Commitment[]) =>
    [...list].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  if (named.length > 0) {
    const c = pick(named);
    return { id: c.id, title: c.title, dueDate: c.dueDate, amountPaise: c.amount };
  }
  const exact = open.filter((c) => c.amount === amount);
  if (exact.length === 1) {
    const c = exact[0];
    return { id: c.id, title: c.title, dueDate: c.dueDate, amountPaise: c.amount };
  }
  return null;
}

/** "Yes, that's the bill" / "no, something else" from a short reply; null when unclear. */
export function readBillAnswer(reply: string): boolean | null {
  const t = reply.trim().toLowerCase();
  const no = /\b(no|nope|nahi|nahin|not|different|other|something else|alag)\b|नहीं|ಇಲ್ಲ|இல்லை|కాదు/iu.test(t);
  const yes = /\b(yes|yeah|yep|haan|han|ha|ji|right|correct|same|that one|that bill|it is|paid it)\b|हाँ|हां|जी|ಹೌದು|ஆமாம்|ஆம்|అవును/iu.test(t);
  if (yes === no) return null;
  return yes;
}
