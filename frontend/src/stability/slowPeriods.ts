// FLOVA | Slow days, slow weeks of the month and slow months, learned from the person's own
// money coming in. Pure and deterministic. Each pattern is used only after enough history:
// weekdays after 4 weeks, weeks of the month after ~3 months, months after a year.
// Only dates and typical amounts are learned; expected money is never counted as cash.
import type { ISODate, Paise } from "../types/contracts";
import type { StabilityTx } from "./weekPattern";

export const SLOW_LOOKBACK_DAYS = 400;
const MIN_DAYS_WEEKDAY = 28;
const MIN_DAYS_WEEK_OF_MONTH = 90;
const MIN_DAYS_MONTH = 365;
/** A day is slow when it usually brings less than this share of a normal day. */
export const SLOW_SHARE = 0.6;
/** Regular money that pays for daily life (gifts are one-off and do not count). */
const RHYTHM_INFLOWS = new Set<string>(["earned", "family_support", "pocket_money"]);

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK_OF_MONTH_NAMES = ["the first week of the month", "the second week of the month", "the third week of the month", "the end of the month"];

function utc(iso: ISODate): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}
function iso(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}
function shift(isoDate: ISODate, days: number): ISODate {
  return iso(utc(isoDate) + days * 86_400_000);
}
/** 0: days 1–7, 1: 8–14, 2: 15–21, 3: 22 to month end. */
export function weekOfMonth(isoDate: ISODate): number {
  return Math.min(3, Math.floor((Number(isoDate.slice(8, 10)) - 1) / 7));
}

export interface SlowPeriodModel {
  /** Average money in per calendar day over the history (0 when none). */
  baseDailyPaise: Paise;
  observedDays: number;
  /** Share of a normal day each weekday brings (Sunday first); null until 4 weeks of history. */
  weekdayFactors: number[] | null;
  /** Share for each week of the month; null until ~3 months. */
  weekOfMonthFactors: number[] | null;
  /** Share for each month (January first; null for months not seen); null until a year. */
  monthFactors: Array<number | null> | null;
}

function amountOf(tx: StabilityTx): Paise {
  if (typeof tx.amountPaise === "number" && Number.isSafeInteger(tx.amountPaise)) return tx.amountPaise;
  const n = Number(tx.amount);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** Learns which days, weeks of the month and months usually bring less money. */
export function learnSlowPeriods(transactions: StabilityTx[], todayISO: ISODate): SlowPeriodModel {
  const today = todayISO.slice(0, 10);
  const last = shift(today, -1); // only completed days
  const earliest = shift(today, -SLOW_LOOKBACK_DAYS);
  const byDate = new Map<ISODate, Paise>();
  for (const tx of transactions) {
    if (tx.type !== "income" || tx.ownership === "not_mine") continue;
    if (tx.kind === "checkin" || tx.kind === "expected_payout") continue;
    const cat = tx.inflowCategory ?? tx.inflow_category ?? "earned";
    if (!RHYTHM_INFLOWS.has(cat)) continue;
    const d = (tx.transaction_date || tx.date || "").slice(0, 10);
    if (!d || d < earliest || d > last) continue;
    const a = amountOf(tx);
    if (a <= 0) continue;
    byDate.set(d, (byDate.get(d) ?? 0) + a);
  }
  const empty: SlowPeriodModel = { baseDailyPaise: 0, observedDays: 0, weekdayFactors: null, weekOfMonthFactors: null, monthFactors: null };
  if (byDate.size === 0) return empty;

  const first = [...byDate.keys()].sort()[0];
  const observedDays = Math.round((utc(last) - utc(first)) / 86_400_000) + 1;
  let total = 0;
  for (const v of byDate.values()) total += v;
  const base = total / observedDays;
  if (base <= 0) return empty;

  // Sum and count of calendar days per bucket (days with nothing count as 0).
  const wdSum = new Array(7).fill(0), wdN = new Array(7).fill(0);
  const womSum = new Array(4).fill(0), womN = new Array(4).fill(0);
  const mSum = new Array(12).fill(0), mN = new Array(12).fill(0);
  for (let t = utc(first); t <= utc(last); t += 86_400_000) {
    const d = iso(t);
    const v = byDate.get(d) ?? 0;
    const wd = new Date(t).getUTCDay();
    const wom = weekOfMonth(d);
    const mo = new Date(t).getUTCMonth();
    wdSum[wd] += v; wdN[wd] += 1;
    womSum[wom] += v; womN[wom] += 1;
    mSum[mo] += v; mN[mo] += 1;
  }
  const factor = (sum: number, n: number) => (n > 0 ? Math.round((sum / n / base) * 100) / 100 : 1);
  return {
    baseDailyPaise: Math.round(base),
    observedDays,
    weekdayFactors: observedDays >= MIN_DAYS_WEEKDAY ? wdSum.map((s, i) => factor(s, wdN[i])) : null,
    weekOfMonthFactors: observedDays >= MIN_DAYS_WEEK_OF_MONTH ? womSum.map((s, i) => factor(s, womN[i])) : null,
    monthFactors: observedDays >= MIN_DAYS_MONTH ? mSum.map((s, i) => (mN[i] >= 14 ? factor(s, mN[i]) : null)) : null,
  };
}

export interface ExpectedDay {
  date: ISODate;
  /** What the day usually brings (an expectation only). */
  typicalPaise: Paise;
  slow: boolean;
  /** Why it is slow, in words ("Monday", "the end of the month", "June"). */
  reasons: string[];
}

/** Typical money in for each of the next `days` days (tomorrow first), from the learned factors. */
export function expectedDaysAhead(model: SlowPeriodModel, todayISO: ISODate, days = 14): ExpectedDay[] {
  if (model.baseDailyPaise <= 0 || (!model.weekdayFactors && !model.weekOfMonthFactors && !model.monthFactors)) return [];
  const out: ExpectedDay[] = [];
  for (let i = 1; i <= days; i += 1) {
    const d = shift(todayISO.slice(0, 10), i);
    const t = utc(d);
    let f = 1;
    const reasons: string[] = [];
    const wd = new Date(t).getUTCDay();
    const wom = weekOfMonth(d);
    const mo = new Date(t).getUTCMonth();
    if (model.weekdayFactors) {
      f *= model.weekdayFactors[wd];
      if (model.weekdayFactors[wd] < SLOW_SHARE) reasons.push(WEEKDAY_NAMES[wd]);
    }
    if (model.weekOfMonthFactors) {
      f *= model.weekOfMonthFactors[wom];
      if (model.weekOfMonthFactors[wom] < SLOW_SHARE) reasons.push(WEEK_OF_MONTH_NAMES[wom]);
    }
    const mf = model.monthFactors?.[mo];
    if (mf !== null && mf !== undefined) {
      f *= mf;
      if (mf < SLOW_SHARE) reasons.push(MONTH_NAMES[mo]);
    }
    f = Math.max(0, Math.min(3, f));
    const typical = Math.round(model.baseDailyPaise * f);
    out.push({ date: d, typicalPaise: typical, slow: f < SLOW_SHARE, reasons });
  }
  return out;
}

/** Gap on each slow day ahead: usual daily spending minus what that day usually brings. */
export function slowDayGaps(ahead: ExpectedDay[], usualDailySpendPaise: Paise | null): Array<{ date: ISODate; gapPaise: Paise; reasons: string[] }> {
  if (!usualDailySpendPaise || usualDailySpendPaise <= 0) return [];
  return ahead
    .filter((d) => d.slow)
    .map((d) => ({ date: d.date, gapPaise: Math.max(0, usualDailySpendPaise - d.typicalPaise), reasons: d.reasons }))
    .filter((g) => g.gapPaise > 0);
}
