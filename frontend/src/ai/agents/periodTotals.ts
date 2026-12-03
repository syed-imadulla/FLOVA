// =====================================================================
// FLOVA Phase A | Deterministic period totals (integer paise)
// Today / last 7 days / this calendar month, split into earned income,
// other money received, work spending and home/personal spending.
// Money that is not the user's (COD, ownership "not_mine") is excluded.
// =====================================================================

import { toPaise } from "../../lib/money";
import type { ISODate, Paise, RupeeString, Transaction } from "../../types/contracts";

export type Period = "today" | "week" | "month";

export interface PeriodTotals {
  period: Period;
  fromISO: ISODate;
  toISO: ISODate;
  earnedPaise: Paise;
  otherInPaise: Paise;
  workSpentPaise: Paise;
  homeSpentPaise: Paise;
  totalSpentPaise: Paise;
  /** earned + other in − total spent. Can be negative. */
  keptPaise: number;
  entryCount: number;
  /** Spending by category, largest first. */
  byCategory: Array<{ category: string; paise: Paise }>;
}

function shiftISO(iso: ISODate, days: number): ISODate {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function periodStartISO(period: Period, todayISO: ISODate): ISODate {
  if (period === "today") return todayISO;
  if (period === "week") return shiftISO(todayISO, -6);
  return `${todayISO.slice(0, 7)}-01`;
}

function safePaise(amount: RupeeString): Paise {
  try {
    return toPaise(amount);
  } catch {
    return 0;
  }
}

export function computePeriodTotals(transactions: Transaction[], period: Period, todayISO: ISODate): PeriodTotals {
  const fromISO = periodStartISO(period, todayISO);
  let earned = 0;
  let otherIn = 0;
  let work = 0;
  let home = 0;
  let count = 0;
  const cats = new Map<string, number>();

  for (const t of transactions) {
    const date = t.transaction_date;
    if (!date || date < fromISO || date > todayISO) continue;
    if (t.ownership !== "mine") continue;
    const p = safePaise(t.amount);
    if (p <= 0) continue;
    count += 1;
    if (t.type === "income") {
      const cat = t.inflow_category ?? "earned";
      if (cat === "earned") earned += p;
      else otherIn += p;
    } else {
      if (t.expense_type === "work") work += p;
      else home += p;
      const key = (t.category || "other").toLowerCase();
      cats.set(key, (cats.get(key) ?? 0) + p);
    }
  }

  const totalSpent = work + home;
  return {
    period,
    fromISO,
    toISO: todayISO,
    earnedPaise: earned,
    otherInPaise: otherIn,
    workSpentPaise: work,
    homeSpentPaise: home,
    totalSpentPaise: totalSpent,
    keptPaise: earned + otherIn - totalSpent,
    entryCount: count,
    byCategory: [...cats.entries()]
      .map(([category, paise]) => ({ category, paise }))
      .sort((a, b) => b.paise - a.paise || a.category.localeCompare(b.category)),
  };
}
