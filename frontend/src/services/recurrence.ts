// =====================================================================
// FLOVA Phase C | Repeating bills: date rules and planning projection
// Mirrors public.commitment_next_due() in the database. Dates only; no money
// arithmetic. Projected occurrences are never written to the database.
// =====================================================================

import { isoTimestampToLocalDate } from "../data/dates";
import { toPaise } from "../lib/money";
import type { Commitment, ISODate, RepeatRule, RunwayInput } from "../types/contracts";

/** How far ahead later occurrences of a repeating bill are projected for planning. */
export const REPEAT_PLANNING_DAYS = 45;

function parse(iso: ISODate): [number, number, number] {
  const [y, m, d] = iso.split("-").map(Number);
  return [y, m, d];
}

function fmt(y: number, m: number, d: number): ISODate {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The n-th occurrence after the series start (n = 0 is the start), clamped to month end. */
export function occurrence(seriesStart: ISODate, rule: RepeatRule, n: number): ISODate {
  const [y, m, d] = parse(seriesStart);
  if (rule.unit === "week") {
    const t = Date.UTC(y, m - 1, d) + n * rule.every * 7 * 86_400_000;
    return new Date(t).toISOString().slice(0, 10);
  }
  const monthsToAdd = rule.unit === "month" ? n * rule.every : n * rule.every * 12;
  const total = (m - 1) + monthsToAdd;
  const ny = y + Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return fmt(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** First occurrence strictly after `after`, counted from the series start (no month-end drift). */
export function nextDue(seriesStart: ISODate, rule: RepeatRule, after: ISODate): ISODate {
  for (let n = 1; n < 5000; n++) {
    const next = occurrence(seriesStart, rule, n);
    if (next > after) return next;
  }
  throw new Error("Repeat rule did not reach a future date");
}

export function repeatRuleOf(c: Pick<Commitment, "repeat_unit" | "repeat_every">): RepeatRule | null {
  return c.repeat_unit && c.repeat_every ? { unit: c.repeat_unit, every: c.repeat_every } : null;
}

/** Plain label, e.g. "every month", "every 6 months", "every year". */
export function repeatLabel(rule: RepeatRule | null | undefined): string | null {
  if (!rule) return null;
  if (rule.every === 1) return `every ${rule.unit}`;
  return `every ${rule.every} ${rule.unit}s`;
}

function addDays(iso: ISODate, days: number): ISODate {
  const [y, m, d] = parse(iso);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Upcoming bills for planning: every stored upcoming row, plus later occurrences of repeating
 * bills up to `horizonDays` from today. A projected date that already exists as a stored row in
 * the same series is skipped, so nothing is counted twice.
 */
export function expandUpcomingCommitments(
  rows: Commitment[],
  todayISO: ISODate,
  horizonDays = REPEAT_PLANNING_DAYS
): RunwayInput["commitments"] {
  const upcoming = rows.filter((c) => c.status === "upcoming");
  const stored = new Set(upcoming.filter((c) => c.series_id).map((c) => `${c.series_id}|${c.due_date}`));
  const until = addDays(todayISO, horizonDays);
  const out: RunwayInput["commitments"] = [];

  for (const c of upcoming) {
    const rule = repeatRuleOf(c);
    const amount = toPaise(c.amount);
    // Money for the bill is set aside from the day it was added (never after it is due).
    const added = c.created_at ? isoTimestampToLocalDate(c.created_at) : null;
    const startDate = added && added < c.due_date ? added : null;
    out.push({ id: c.id, title: c.title, amount, dueDate: c.due_date, kind: c.kind, repeat: rule, startDate });
    if (!rule || !c.series_id) continue;
    const start = c.series_start ?? c.due_date;
    let after = c.due_date;
    for (let i = 0; i < 60; i++) {
      const next = nextDue(start, rule, after);
      if (next > until) break;
      if (!stored.has(`${c.series_id}|${next}`)) {
        // A later occurrence fills up from the previous due day.
        out.push({ id: `${c.id}::${next}`, title: c.title, amount, dueDate: next, kind: c.kind, repeat: rule, projected: true, startDate: after });
      }
      after = next;
    }
  }
  return out.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
}
