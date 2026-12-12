// =====================================================================
// FLOVA Smart Spending Intelligence Engine (Owner: M3 / Phase 15)
// Deterministic behavioral analysis of confirmed personal transactions.
// Identifies category distributions, living vs work splits, week-over-week velocity,
// and spending spikes.
// Invariant: Third-party money (not_mine) is strictly excluded from personal spending.
// =====================================================================

import type { Paise, Transaction } from "../types/contracts";
import { toPaise } from "../lib/money";
import { addDays } from "./runway";

export type TransactionRecord = Partial<Transaction> & {
  id: string;
  type: "income" | "expense";
  amountPaise: Paise;
  date: string;
  expenseType?: "work" | "living" | null;
  inflowCategory?: Transaction["inflow_category"];
};

export const PROTECTED_ESSENTIAL_CATEGORIES = new Set<string>([
  "food",
  "groceries",
  "rent",
  "medical",
  "healthcare",
  "family",
  "education",
  "school",
  "gift",
  "donation",
]);

export const SMALL_EXPENSE_MAX_PAISE = 20000; // ₹200
export const SMALL_EXPENSE_MIN_COUNT = 3;

export interface FrequentSmallExpense {
  category: string;
  count: number;
  totalPaise: Paise;
  avgPaise: Paise;
  isProtectedEssential: boolean;
}

export interface CategorySpending {
  category: string;
  totalPaise: Paise;
  percentage: number;
  transactionCount: number;
}

export const ANOMALY_THRESHOLDS = {
  MIN_EXPENSES_FOR_SPIKE: 3,
  MIN_SPIKE_PAISE: 100000, // ₹1,000
  SPIKE_MEAN_MULTIPLIER: 3,
  MIN_PRIOR_WEEK_FOR_WOW_PAISE: 50000, // ₹500
  WOW_SURGE_PERCENT: 40,
  MIN_PRIOR_CAT_PAISE: 30000, // ₹300
  CATEGORY_SURGE_MULTIPLIER: 2,
} as const;

export interface SpendingAnomaly {
  kind: "large_expense" | "category_spike" | "weekly_surge";
  category?: string;
  amountPaise: Paise;
  baselinePaise?: Paise;
  changePercent?: number;
  date?: string;
  message: string;
}

export interface SpendingIntelligenceReport {
  totalPersonalExpensesPaise: Paise;
  /** Total confirmed personal cash inflows (earned + non-earned). */
  totalPersonalIncomePaise: Paise;
  /** Confirmed earned income only (legacy null inflow_category falls back to 'earned'). */
  earnedIncomePaise: Paise;
  /** Confirmed non-earned inflows (family_support, pocket_money, gift, donation). */
  nonEarnedInflowPaise: Paise;
  livingPaise: Paise;
  workPaise: Paise;
  livingPercent: number;
  workPercent: number;
  topCategories: CategorySpending[];
  recentWeekExpensesPaise: Paise;
  previousWeekExpensesPaise: Paise;
  weekOverWeekChangePercent: number | null;
  highSpendingSpikes: Array<{ id: string; category: string; amountPaise: Paise; description?: string; date: string }>;
  frequentSmallExpenses: FrequentSmallExpense[];
  anomalies: SpendingAnomaly[];
  insights: string[];
}

/**
 * Computes deterministic spending intelligence metrics from confirmed transactions.
 */
export function analyzeSpendingIntelligence(
  transactions: TransactionRecord[],
  todayISO: string
): SpendingIntelligenceReport {
  // Filter only personal confirmed transactions (exclude third-party / not_mine)
  const personalTxs = transactions.filter(
    (t) => !t.ownership || t.ownership === "mine"
  );

  let totalPersonalExpensesPaise: Paise = 0;
  let totalPersonalIncomePaise: Paise = 0;
  let earnedIncomePaise: Paise = 0;
  let nonEarnedInflowPaise: Paise = 0;
  let livingPaise: Paise = 0;
  let workPaise: Paise = 0;

  const categoryMap: Record<string, { totalPaise: Paise; count: number }> = {};
  const smallExpenseMap: Record<string, { totalPaise: Paise; count: number }> = {};
  const expenseAmounts: number[] = [];

  // Pure UTC ISO calendar-date windows:
  // Recent 7-day window: [today - 6 .. today] (7 calendar days inclusive)
  // Prior 7-day window:  [today - 13 .. today - 7] (7 calendar days inclusive)
  const recentWindowStart = addDays(todayISO, -6);
  const priorWindowStart = addDays(todayISO, -13);
  const priorWindowEnd = addDays(todayISO, -7);

  let recentWeekExpensesPaise: Paise = 0;
  let previousWeekExpensesPaise: Paise = 0;
  const recentCatTotals: Record<string, Paise> = {};
  const priorCatTotals: Record<string, Paise> = {};

  for (const t of personalTxs) {
    const amt = t.amountPaise ?? (t.amount ? toPaise(t.amount) : 0);
    const date = t.date || t.transaction_date || "";

    if (t.type === "income") {
      totalPersonalIncomePaise += amt;
      const inflowCat = t.inflowCategory ?? t.inflow_category ?? "earned";
      if (inflowCat === "earned") {
        earnedIncomePaise += amt;
      } else {
        nonEarnedInflowPaise += amt;
      }
    } else if (t.type === "expense") {
      totalPersonalExpensesPaise += amt;
      expenseAmounts.push(amt);

      const expType = t.expenseType || t.expense_type;
      if (expType === "work") {
        workPaise += amt;
      } else {
        livingPaise += amt;
      }

      const cat = t.category || "other";
      if (!categoryMap[cat]) {
        categoryMap[cat] = { totalPaise: 0, count: 0 };
      }
      categoryMap[cat].totalPaise += amt;
      categoryMap[cat].count += 1;

      if (amt > 0 && amt <= SMALL_EXPENSE_MAX_PAISE) {
        if (!smallExpenseMap[cat]) {
          smallExpenseMap[cat] = { totalPaise: 0, count: 0 };
        }
        smallExpenseMap[cat].totalPaise += amt;
        smallExpenseMap[cat].count += 1;
      }

      // Week-over-week window using pure ISO date string comparison
      if (date && date >= recentWindowStart && date <= todayISO) {
        recentWeekExpensesPaise += amt;
        recentCatTotals[cat] = (recentCatTotals[cat] ?? 0) + amt;
      } else if (date && date >= priorWindowStart && date <= priorWindowEnd) {
        previousWeekExpensesPaise += amt;
        priorCatTotals[cat] = (priorCatTotals[cat] ?? 0) + amt;
      }
    }
  }

  // Percentages for living vs work
  const livingPercent = totalPersonalExpensesPaise > 0 ? Math.round((livingPaise / totalPersonalExpensesPaise) * 100) : 0;
  const workPercent = totalPersonalExpensesPaise > 0 ? Math.round((workPaise / totalPersonalExpensesPaise) * 100) : 0;

  // Top categories sorted by total spent
  const topCategories: CategorySpending[] = Object.entries(categoryMap)
    .map(([category, stats]) => ({
      category,
      totalPaise: stats.totalPaise,
      percentage: totalPersonalExpensesPaise > 0 ? Math.round((stats.totalPaise / totalPersonalExpensesPaise) * 100) : 0,
      transactionCount: stats.count,
    }))
    .sort((a, b) => b.totalPaise - a.totalPaise);

  // Week-over-week calculation
  let weekOverWeekChangePercent: number | null = null;
  if (previousWeekExpensesPaise > 0) {
    weekOverWeekChangePercent = Math.round(
      ((recentWeekExpensesPaise - previousWeekExpensesPaise) / previousWeekExpensesPaise) * 100
    );
  }

  // Detect high spending spikes (> 3x mean expense, guarded by minimum sample count)
  const meanExpensePaise = expenseAmounts.length > 0
    ? totalPersonalExpensesPaise / expenseAmounts.length
    : 0;
  const spikeThresholdPaise = Math.max(
    ANOMALY_THRESHOLDS.MIN_SPIKE_PAISE,
    meanExpensePaise * ANOMALY_THRESHOLDS.SPIKE_MEAN_MULTIPLIER
  );

  const highSpendingSpikes: Array<{ id: string; category: string; amountPaise: Paise; description?: string; date: string }> = [];
  const anomalies: SpendingAnomaly[] = [];

  if (expenseAmounts.length >= ANOMALY_THRESHOLDS.MIN_EXPENSES_FOR_SPIKE) {
    for (const t of personalTxs) {
      if (t.type === "expense") {
        const amt = t.amountPaise ?? (t.amount ? toPaise(t.amount) : 0);
        if (amt >= spikeThresholdPaise) {
          const cat = t.category || "other";
          const d = t.date || t.transaction_date || todayISO;
          highSpendingSpikes.push({
            id: t.id,
            category: cat,
            amountPaise: amt,
            description: t.description || undefined,
            date: d,
          });
          anomalies.push({
            kind: "large_expense",
            category: cat,
            amountPaise: amt,
            baselinePaise: Math.round(meanExpensePaise),
            date: d,
            message: `Large ${cat.replace(/_/g, " ")} expense of ₹${(amt / 100).toLocaleString("en-IN")} (>3× your ₹${(Math.round(meanExpensePaise) / 100).toLocaleString("en-IN")} average).`,
          });
        }
      }
    }
  }

  // Detect category spending surges (recent 7 days >= 2x prior 7 days with meaningful baseline)
  for (const [cat, recentAmt] of Object.entries(recentCatTotals)) {
    const priorAmt = priorCatTotals[cat] ?? 0;
    if (
      priorAmt >= ANOMALY_THRESHOLDS.MIN_PRIOR_CAT_PAISE &&
      recentAmt >= priorAmt * ANOMALY_THRESHOLDS.CATEGORY_SURGE_MULTIPLIER
    ) {
      const pct = Math.round(((recentAmt - priorAmt) / priorAmt) * 100);
      anomalies.push({
        kind: "category_spike",
        category: cat,
        amountPaise: recentAmt,
        baselinePaise: priorAmt,
        changePercent: pct,
        message: `${cat.replace(/_/g, " ")} spending jumped +${pct}% this week (₹${(recentAmt / 100).toLocaleString("en-IN")} vs ₹${(priorAmt / 100).toLocaleString("en-IN")} prior week).`,
      });
    }
  }

  // Detect significant overall week-over-week surge
  if (
    weekOverWeekChangePercent !== null &&
    previousWeekExpensesPaise >= ANOMALY_THRESHOLDS.MIN_PRIOR_WEEK_FOR_WOW_PAISE &&
    weekOverWeekChangePercent >= ANOMALY_THRESHOLDS.WOW_SURGE_PERCENT
  ) {
    anomalies.push({
      kind: "weekly_surge",
      amountPaise: recentWeekExpensesPaise,
      baselinePaise: previousWeekExpensesPaise,
      changePercent: weekOverWeekChangePercent,
      message: `Weekly spending rose +${weekOverWeekChangePercent}% (₹${(recentWeekExpensesPaise / 100).toLocaleString("en-IN")} vs ₹${(previousWeekExpensesPaise / 100).toLocaleString("en-IN")} prior week).`,
    });
  }

  // Generate grounded insights
  const insights: string[] = [];
  if (topCategories.length > 0) {
    const top = topCategories[0];
    const catLabel = top.category.replace(/_/g, " ");
    insights.push(`${catLabel.charAt(0).toUpperCase() + catLabel.slice(1)} is your top expense category (${top.percentage}% of all spending).`);
  }

  if (workPercent > 0 && livingPercent > 0) {
    insights.push(`Your spending is split ${workPercent}% work-related and ${livingPercent}% personal living.`);
  }

  if (weekOverWeekChangePercent !== null) {
    if (weekOverWeekChangePercent > 15) {
      insights.push(`Spending this week increased by ${weekOverWeekChangePercent}% compared to the prior 7 days.`);
    } else if (weekOverWeekChangePercent < -15) {
      insights.push(`Spending this week is ${Math.abs(weekOverWeekChangePercent)}% lower than the prior 7 days.`);
    }
  }

  if (highSpendingSpikes.length > 0) {
    insights.push(`Detected ${highSpendingSpikes.length} unusually large expense(s) exceeding normal daily range.`);
  }

  const frequentSmallExpenses: FrequentSmallExpense[] = Object.entries(smallExpenseMap)
    .filter(([, s]) => s.count >= SMALL_EXPENSE_MIN_COUNT)
    .map(([category, s]) => ({
      category,
      count: s.count,
      totalPaise: s.totalPaise,
      avgPaise: Math.round(s.totalPaise / s.count),
      isProtectedEssential: PROTECTED_ESSENTIAL_CATEGORIES.has(category),
    }))
    .sort((a, b) => b.totalPaise - a.totalPaise);

  return {
    totalPersonalExpensesPaise,
    totalPersonalIncomePaise,
    earnedIncomePaise,
    nonEarnedInflowPaise,
    livingPaise,
    workPaise,
    livingPercent,
    workPercent,
    topCategories,
    recentWeekExpensesPaise,
    previousWeekExpensesPaise,
    weekOverWeekChangePercent,
    highSpendingSpikes,
    frequentSmallExpenses,
    anomalies,
    insights,
  };
}

// =====================================================================
// Learned daily essentials (FLOVA 2.0 Phase 3)
// What a person really spends per day on home (living) and work, learned from their own
// confirmed entries. Used when onboarding was skipped ("not sure") and kept up to date even
// when they gave a number. The person's own answer is never overwritten.
// =====================================================================

/** Completed days looked at (today is excluded: it is not over yet). */
export const ESSENTIALS_WINDOW_DAYS = 30;
/** Days since the first entry before a learned value is trusted. */
export const ESSENTIALS_MIN_DAYS = 14;
/** Days with at least one entry; fewer means the person is not logging enough to learn from. */
export const ESSENTIALS_MIN_ACTIVE_DAYS = 7;
/** One unusually large day counts as at most this many normal days. */
export const ESSENTIALS_DAY_CAP_MULTIPLIER = 3;
/** Bills paid monthly; Bills already keeps money for them, so they are not daily costs. */
export const ESSENTIALS_EXCLUDED_CATEGORIES = new Set<string>(["rent", "emi", "interest"]);

export interface EssentialsTx {
  type: "income" | "expense";
  amountPaise: Paise;
  date: string;
  ownership?: "mine" | "not_mine" | null;
  expenseType?: "living" | "work" | null;
  category?: string | null;
}

export interface LearnedEssentials {
  /** True once there is enough history to trust the averages. */
  ready: boolean;
  /** Average per calendar day, including days with no spending. Null until ready. */
  livingPaise: Paise | null;
  workPaise: Paise | null;
  /** Calendar days the averages cover (first entry in the window → yesterday). */
  observedDays: number;
  /** Days with at least one entry. */
  activeDays: number;
}

function shiftDayISO(iso: string, delta: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d) + delta * 86_400_000);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

function dayDiff(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/** Average of per-day totals over `days` calendar days; an outlier day is capped at 3× the median spending day. */
function cappedDailyAverage(perDay: Map<string, Paise>, days: number): Paise {
  const values = [...perDay.values()].filter((v) => v > 0).sort((a, b) => a - b);
  if (values.length === 0 || days <= 0) return 0;
  const mid = Math.floor(values.length / 2);
  const median = values.length % 2 === 1 ? values[mid] : Math.round((values[mid - 1] + values[mid]) / 2);
  const cap = median * ESSENTIALS_DAY_CAP_MULTIPLIER;
  const total = values.reduce((s, v) => s + Math.min(v, cap), 0);
  return Math.round(total / days);
}

/**
 * Learns average daily home and work spending from the last 30 completed days.
 * Counts only own expenses (never customer money). Monthly bills (rent, EMI, interest) are left
 * out because Bills already reserves them. Transfers and udhaar are stored elsewhere and never
 * appear here. Not ready until 14 days have passed since the first entry and 7 days have entries.
 */
export function learnDailyEssentials(transactions: EssentialsTx[], todayISO: string): LearnedEssentials {
  const today = todayISO.slice(0, 10);
  const lastDay = shiftDayISO(today, -1);
  const firstDay = shiftDayISO(today, -ESSENTIALS_WINDOW_DAYS);

  let firstSeen: string | null = null;
  const activeDates = new Set<string>();
  const living = new Map<string, Paise>();
  const work = new Map<string, Paise>();

  for (const tx of transactions) {
    const d = (tx.date ?? "").slice(0, 10);
    if (!d || d < firstDay || d > lastDay) continue;
    if (tx.ownership === "not_mine") continue;
    if (!Number.isSafeInteger(tx.amountPaise) || tx.amountPaise <= 0) continue;
    activeDates.add(d);
    if (firstSeen === null || d < firstSeen) firstSeen = d;
    if (tx.type !== "expense") continue;
    if (tx.category && ESSENTIALS_EXCLUDED_CATEGORIES.has(tx.category)) continue;
    const bucket = tx.expenseType === "work" ? work : living;
    bucket.set(d, (bucket.get(d) ?? 0) + tx.amountPaise);
  }

  const observedDays = firstSeen ? dayDiff(firstSeen, lastDay) + 1 : 0;
  const activeDays = activeDates.size;
  const ready = observedDays >= ESSENTIALS_MIN_DAYS && activeDays >= ESSENTIALS_MIN_ACTIVE_DAYS;
  return {
    ready,
    livingPaise: ready ? cappedDailyAverage(living, observedDays) : null,
    workPaise: ready ? cappedDailyAverage(work, observedDays) : null,
    observedDays,
    activeDays,
  };
}

/** "auto": the learned average once ready, else the person's own answer. "mine": always their own answer when they gave one. */
export type EssentialsPreference = "auto" | "mine";
export type EssentialsOrigin = "learned" | "stated" | null;

export interface EffectiveEssentials {
  livingPaise: Paise | null;
  workPaise: Paise | null;
  livingFrom: EssentialsOrigin;
  workFrom: EssentialsOrigin;
}

/** The one place that decides which daily cost the engines use. Never invents a value. */
export function resolveDailyEssentials(input: {
  stated: { livingPaise: Paise | null; workPaise: Paise | null };
  learned: { livingPaise: Paise | null; workPaise: Paise | null } | null;
  prefer: EssentialsPreference;
}): EffectiveEssentials {
  const pick = (stated: Paise | null, learned: Paise | null): [Paise | null, EssentialsOrigin] => {
    const first: [Paise | null, EssentialsOrigin] = input.prefer === "mine" ? [stated, "stated"] : [learned, "learned"];
    const second: [Paise | null, EssentialsOrigin] = input.prefer === "mine" ? [learned, "learned"] : [stated, "stated"];
    if (first[0] !== null) return first;
    if (second[0] !== null) return second;
    return [null, null];
  };
  const [livingPaise, livingFrom] = pick(input.stated.livingPaise, input.learned?.livingPaise ?? null);
  const [workPaise, workFrom] = pick(input.stated.workPaise, input.learned?.workPaise ?? null);
  return { livingPaise, workPaise, livingFrom, workFrom };
}

/** Store a new learned value only when it became ready/unready or moved by at least 5%. */
export function learnedEssentialsChanged(
  prev: { livingPaise: Paise | null; workPaise: Paise | null },
  next: { livingPaise: Paise | null; workPaise: Paise | null }
): boolean {
  const moved = (a: Paise | null, b: Paise | null) => {
    if (a === null || b === null) return a !== b;
    if (a === 0) return b !== 0;
    return Math.abs(b - a) * 20 >= a;
  };
  return moved(prev.livingPaise, next.livingPaise) || moved(prev.workPaise, next.workPaise);
}
