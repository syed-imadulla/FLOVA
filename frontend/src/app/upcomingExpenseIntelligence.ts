// =====================================================================
// FLOVA 2.0 | Phase 10.2: Deterministic Upcoming Expense Intelligence
// Pure, read-only obligation timeline, confirmed-cash coverage, and
// conflict detection over FinancialIntelligenceSnapshot.
// Invariants:
//   - Integer paise only; never fabricates recurring bills or due dates.
//   - Never counts pending payouts, hypothetical money, or borrowing as cash.
//   - Never mutates DB, sends alerts, or duplicates obligations across windows.
// =====================================================================

import { isValidISODate, isValidPaise } from "../engine/validation";
import { formatINR } from "../lib/money";
import type { ISODate, Paise } from "../types/contracts";
import type { FinancialIntelligenceSnapshot } from "./financialIntelligence";

export type UpcomingTimeWindow =
  | "overdue"
  | "due_today"
  | "due_within_3_days"
  | "due_within_7_days"
  | "due_within_30_days"
  | "later"
  | "unknown_date";

export type UpcomingExpenseSource = "commitment" | "peer_debt" | "group_split";

export type CoverageStatus =
  | "covered"
  | "partially_covered"
  | "not_covered"
  | "insufficient_data";

export interface UpcomingExpenseItem {
  id: string;
  source: UpcomingExpenseSource;
  category: string;
  title: string;
  amountPaise: Paise | null;
  dueDate: ISODate | null;
  window: UpcomingTimeWindow;
  daysDelta: number | null; // negative = overdue, 0 = today, positive = days remaining
  status: string;
  isDateReliable: boolean;
  isAmountReliable: boolean;
  isConfirmed: boolean;
  coveredByConfirmedCash: boolean | null;
}

export interface HorizonCoverage {
  requiredPaise: Paise;
  confirmedCashPaise: Paise | null;
  status: CoverageStatus;
  shortfallPaise: Paise;
}

export type ExpenseConflictKind =
  | "same_day_cluster"
  | "before_next_income_crunch"
  | "overdue_debt_with_upcoming_bills"
  | "group_vs_commitment";

export interface UpcomingExpenseConflict {
  id: string;
  kind: ExpenseConflictKind;
  title: string;
  description: string;
  relatedDate?: ISODate;
  totalAmountPaise: Paise;
  itemIds: string[];
}

export interface UpcomingExpenseAssessment {
  assessedAt: ISODate;
  confirmedCashPaise: Paise | null;
  nextExpectedIncomeDate: ISODate | null;
  items: UpcomingExpenseItem[];
  windows: Record<UpcomingTimeWindow, UpcomingExpenseItem[]>;
  totals: {
    overduePaise: Paise;
    dueTodayPaise: Paise;
    dueWithin3DaysPaise: Paise;
    dueWithin7DaysPaise: Paise;
    dueWithin30DaysPaise: Paise;
    laterPaise: Paise;
    unknownDatePaise: Paise;
    totalOutstandingPaise: Paise;
  };
  coverage: {
    overdue: HorizonCoverage;
    within7Days: HorizonCoverage;
    within30Days: HorizonCoverage;
    allOutstanding: HorizonCoverage;
  };
  conflicts: UpcomingExpenseConflict[];
  deduplicatedCount: number;
  missingInputs: string[];
  summary: string;
}

export interface UpcomingExpenseOptions {
  /** Optional raw commitments with status/category if available (paid/cancelled are excluded). */
  rawCommitments?: Array<{
    id: string;
    title: string;
    amount: Paise;
    dueDate: ISODate;
    category?: string;
    kind?: "bill" | "debt";
    status?: "upcoming" | "paid" | "cancelled";
  }>;
}

function diffCalendarDays(fromISO: ISODate, toISO: ISODate): number {
  const [fy, fm, fd] = fromISO.split("-").map(Number);
  const [ty, tm, td] = toISO.split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

function classifyWindow(daysDelta: number | null): UpcomingTimeWindow {
  if (daysDelta === null) return "unknown_date";
  if (daysDelta < 0) return "overdue";
  if (daysDelta === 0) return "due_today";
  if (daysDelta <= 3) return "due_within_3_days";
  if (daysDelta <= 7) return "due_within_7_days";
  if (daysDelta <= 30) return "due_within_30_days";
  return "later";
}

function computeCoverage(
  requiredPaise: Paise,
  confirmedCashPaise: Paise | null
): HorizonCoverage {
  if (confirmedCashPaise === null) {
    return {
      requiredPaise,
      confirmedCashPaise: null,
      status: "insufficient_data",
      shortfallPaise: 0,
    };
  }
  if (requiredPaise <= 0 || confirmedCashPaise >= requiredPaise) {
    return {
      requiredPaise,
      confirmedCashPaise,
      status: "covered",
      shortfallPaise: 0,
    };
  }
  if (confirmedCashPaise > 0) {
    return {
      requiredPaise,
      confirmedCashPaise,
      status: "partially_covered",
      shortfallPaise: requiredPaise - confirmedCashPaise,
    };
  }
  return {
    requiredPaise,
    confirmedCashPaise,
    status: "not_covered",
    shortfallPaise: requiredPaise,
  };
}

function emptyWindows(): Record<UpcomingTimeWindow, UpcomingExpenseItem[]> {
  return {
    overdue: [],
    due_today: [],
    due_within_3_days: [],
    due_within_7_days: [],
    due_within_30_days: [],
    later: [],
    unknown_date: [],
  };
}

/**
 * Deterministically builds an UpcomingExpenseAssessment from FinancialIntelligenceSnapshot.
 */
export function assessUpcomingExpenses(
  snapshot: FinancialIntelligenceSnapshot,
  options: UpcomingExpenseOptions = {}
): UpcomingExpenseAssessment {
  const assessedAt = snapshot.todayISO;
  const confirmedCash = snapshot.confirmedCashPaise;
  const nextExpectedIncomeDate = snapshot.safeToSpend?.nextExpectedIncomeDate ?? null;
  const missingInputs: string[] = [];

  if (confirmedCash === null) {
    missingInputs.push("Confirmed balance check-in");
  }

  const rawItems: UpcomingExpenseItem[] = [];
  const seenSourceIds = new Set<string>();
  const commitmentSignatures = new Set<string>();
  let deduplicatedCount = 0;

  // 1. Collect commitments (prefer rawCommitments if provided so paid/cancelled are filtered)
  const commitmentsList = options.rawCommitments
    ? options.rawCommitments.filter((c) => !c.status || c.status === "upcoming")
    : snapshot.runway.upcomingCommitments.map((c) => ({
        id: c.id,
        title: c.title,
        amount: c.amount,
        dueDate: c.dueDate,
        category: undefined as string | undefined,
        kind: undefined as "bill" | "debt" | undefined,
        status: "upcoming" as const,
      }));

  for (const c of commitmentsList) {
    const key = `commitment:${c.id}`;
    if (seenSourceIds.has(key)) {
      deduplicatedCount++;
      continue;
    }
    seenSourceIds.add(key);

    const isAmountReliable = isValidPaise(c.amount) && c.amount > 0;
    const isDateReliable = Boolean(c.dueDate && isValidISODate(c.dueDate));
    const daysDelta = isDateReliable ? diffCalendarDays(assessedAt, c.dueDate) : null;
    const amountPaise = isAmountReliable ? c.amount : null;

    if (!isAmountReliable) missingInputs.push(`Amount for "${c.title}"`);
    if (isAmountReliable && isDateReliable) {
      commitmentSignatures.add(`${c.amount}:${c.dueDate}`);
    }

    rawItems.push({
      id: c.id,
      source: "commitment",
      category: c.category ?? (c.kind === "debt" ? "debt" : "bill"),
      title: c.title,
      amountPaise,
      dueDate: isDateReliable ? c.dueDate : null,
      window: classifyWindow(daysDelta),
      daysDelta,
      status: c.status ?? "upcoming",
      isDateReliable,
      isAmountReliable,
      isConfirmed: isAmountReliable && isDateReliable,
      coveredByConfirmedCash:
        confirmedCash !== null && amountPaise !== null
          ? confirmedCash >= amountPaise
          : null,
    });
  }

  // 2. Collect peer debts & group splits from snapshot.debtPlan (already excludes settled/forgiven)
  for (const d of snapshot.debtPlan?.obligations ?? []) {
    const key = `${d.source}:${d.id}`;
    if (seenSourceIds.has(key)) {
      deduplicatedCount++;
      continue;
    }
    // Cross-source deduplication: skip if an identical amount + dueDate commitment already exists
    if (
      d.dueDate &&
      isValidISODate(d.dueDate) &&
      commitmentSignatures.has(`${d.remainingAmountPaise}:${d.dueDate}`)
    ) {
      deduplicatedCount++;
      continue;
    }
    seenSourceIds.add(key);

    const isAmountReliable = isValidPaise(d.remainingAmountPaise) && d.remainingAmountPaise > 0;
    const isDateReliable = Boolean(d.dueDate && isValidISODate(d.dueDate));
    const daysDelta = isDateReliable ? diffCalendarDays(assessedAt, d.dueDate!) : null;
    const amountPaise = isAmountReliable ? d.remainingAmountPaise : null;

    rawItems.push({
      id: d.id,
      source: d.source,
      category: d.source === "group_split" ? "group_contribution" : "peer_debt",
      title: d.title || `Repayment to ${d.creditorName}`,
      amountPaise,
      dueDate: isDateReliable ? d.dueDate : null,
      window: classifyWindow(daysDelta),
      daysDelta,
      status: d.urgency,
      isDateReliable,
      isAmountReliable,
      isConfirmed: isAmountReliable,
      coveredByConfirmedCash:
        confirmedCash !== null && amountPaise !== null
          ? confirmedCash >= amountPaise
          : null,
    });
  }

  // Sort deterministically: overdue -> today -> dated ascending -> unknown_date
  const items = [...rawItems].sort((a, b) => {
    if (a.daysDelta !== null && b.daysDelta !== null) {
      if (a.daysDelta !== b.daysDelta) return a.daysDelta - b.daysDelta;
      return (b.amountPaise ?? 0) - (a.amountPaise ?? 0);
    }
    if (a.daysDelta !== null) return -1;
    if (b.daysDelta !== null) return 1;
    return a.id.localeCompare(b.id);
  });

  const windows = emptyWindows();
  for (const it of items) {
    windows[it.window].push(it);
  }

  const sumWindow = (w: UpcomingTimeWindow) =>
    windows[w].reduce((s, it) => s + (it.amountPaise ?? 0), 0);

  const overduePaise = sumWindow("overdue");
  const dueTodayPaise = sumWindow("due_today");
  const dueWithin3DaysPaise = sumWindow("due_within_3_days");
  const dueWithin7DaysPaise = sumWindow("due_within_7_days");
  const dueWithin30DaysPaise = sumWindow("due_within_30_days");
  const laterPaise = sumWindow("later");
  const unknownDatePaise = sumWindow("unknown_date");

  const cumulative7d = overduePaise + dueTodayPaise + dueWithin3DaysPaise + dueWithin7DaysPaise;
  const cumulative30d = cumulative7d + dueWithin30DaysPaise;
  const totalOutstandingPaise = cumulative30d + laterPaise + unknownDatePaise;

  const coverage = {
    overdue: computeCoverage(overduePaise, confirmedCash),
    within7Days: computeCoverage(cumulative7d, confirmedCash),
    within30Days: computeCoverage(cumulative30d, confirmedCash),
    allOutstanding: computeCoverage(totalOutstandingPaise, confirmedCash),
  };

  // Conflict detection (only when underlying data supports it)
  const conflicts: UpcomingExpenseConflict[] = [];

  // 1. Same-day clusters (>= 2 items on the same date exceeding confirmedCash or tightening cash)
  const byDate = new Map<ISODate, UpcomingExpenseItem[]>();
  for (const it of items) {
    if (!it.dueDate || it.amountPaise === null) continue;
    const list = byDate.get(it.dueDate) ?? [];
    list.push(it);
    byDate.set(it.dueDate, list);
  }
  for (const [date, list] of byDate.entries()) {
    if (list.length < 2) continue;
    const total = list.reduce((s, it) => s + (it.amountPaise ?? 0), 0);
    if (confirmedCash === null || total > confirmedCash) {
      conflicts.push({
        id: `conflict-same-day-${date}`,
        kind: "same_day_cluster",
        title: `Multiple payments due on ${date}`,
        description: `${list.length} obligations totaling ${formatINR(total)} fall due on ${date}.`,
        relatedDate: date,
        totalAmountPaise: total,
        itemIds: list.map((i) => i.id),
      });
    }
  }

  // 2. Obligations due before next confirmed income exceeding confirmedCash
  if (nextExpectedIncomeDate && confirmedCash !== null) {
    const beforeIncome = items.filter(
      (it) => it.dueDate !== null && it.dueDate <= nextExpectedIncomeDate && it.amountPaise !== null
    );
    const totalBefore = beforeIncome.reduce((s, it) => s + (it.amountPaise ?? 0), 0);
    if (beforeIncome.length >= 2 && totalBefore > confirmedCash) {
      conflicts.push({
        id: "conflict-before-next-income",
        kind: "before_next_income_crunch",
        title: `Obligations before ${nextExpectedIncomeDate} exceed confirmed cash`,
        description: `${beforeIncome.length} payments (${formatINR(totalBefore)}) are due before your next expected income, exceeding confirmed cash (${formatINR(confirmedCash)}).`,
        relatedDate: nextExpectedIncomeDate,
        totalAmountPaise: totalBefore,
        itemIds: beforeIncome.map((i) => i.id),
      });
    }
  }

  // 3. Overdue debt alongside upcoming 7-day bills when confirmedCash cannot cover both
  const overdueDebts = windows.overdue.filter(
    (it) => it.source === "peer_debt" || it.source === "group_split"
  );
  const bills7d = [...windows.due_today, ...windows.due_within_3_days, ...windows.due_within_7_days].filter(
    (it) => it.source === "commitment"
  );
  if (overdueDebts.length > 0 && bills7d.length > 0 && confirmedCash !== null) {
    const combined =
      overdueDebts.reduce((s, i) => s + (i.amountPaise ?? 0), 0) +
      bills7d.reduce((s, i) => s + (i.amountPaise ?? 0), 0);
    if (combined > confirmedCash) {
      conflicts.push({
        id: "conflict-overdue-debt-bills",
        kind: "overdue_debt_with_upcoming_bills",
        title: "Overdue debt competes with upcoming bills",
        description: `Overdue repayments and upcoming 7-day bills total ${formatINR(combined)}, above your confirmed cash (${formatINR(confirmedCash)}).`,
        totalAmountPaise: combined,
        itemIds: [...overdueDebts, ...bills7d].map((i) => i.id),
      });
    }
  }

  // 4. Group contribution competing with a dated commitment
  const groupItems = items.filter((it) => it.source === "group_split" && it.amountPaise !== null);
  const commitmentItems = items.filter((it) => it.source === "commitment" && it.amountPaise !== null);
  if (groupItems.length > 0 && commitmentItems.length > 0 && confirmedCash !== null) {
    const combined =
      groupItems.reduce((s, i) => s + (i.amountPaise ?? 0), 0) +
      commitmentItems.reduce((s, i) => s + (i.amountPaise ?? 0), 0);
    if (combined > confirmedCash) {
      conflicts.push({
        id: "conflict-group-vs-commitment",
        kind: "group_vs_commitment",
        title: "Group contributions compete with scheduled bills",
        description: `Shared group obligations and scheduled bills total ${formatINR(combined)}, exceeding confirmed cash (${formatINR(confirmedCash)}).`,
        totalAmountPaise: combined,
        itemIds: [...groupItems, ...commitmentItems].map((i) => i.id),
      });
    }
  }

  const summary =
    confirmedCash === null
      ? `Found ${items.length} upcoming obligation(s) totaling ${formatINR(totalOutstandingPaise)}, but a balance check-in is needed to check coverage.`
      : items.length === 0
        ? "No upcoming bills, debt repayments, or group contributions are currently recorded."
        : `${items.length} obligation(s) totaling ${formatINR(totalOutstandingPaise)} (${formatINR(cumulative7d)} due within 7 days including overdue). Coverage for 7 days: ${coverage.within7Days.status.replace("_", " ")}.`;

  return {
    assessedAt,
    confirmedCashPaise: confirmedCash,
    nextExpectedIncomeDate,
    items,
    windows,
    totals: {
      overduePaise,
      dueTodayPaise,
      dueWithin3DaysPaise,
      dueWithin7DaysPaise,
      dueWithin30DaysPaise,
      laterPaise,
      unknownDatePaise,
      totalOutstandingPaise,
    },
    coverage,
    conflicts,
    deduplicatedCount,
    missingInputs,
    summary,
  };
}
