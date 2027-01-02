// =====================================================================
// Flova Phase A | The five read-only specialist agents
// Each agent reads the existing financial snapshot and tools and returns
// labelled facts. No new financial formulas beyond simple sums/divisions in
// integer paise; balances, runway, safe-to-spend and debt plans come from the
// frozen engines through executeFinancialTool and the snapshot.
// =====================================================================

import { addDailyCostAsk, missingDailyCost, usualDailyCostPaise } from "../../app/dailyCost";
import {
  executeFinancialTool,
  type CommitmentsStatusToolData,
  type DebtOverviewToolData,
  type RunwayOutlookToolData,
  type SafeToSpendToolData,
  type SlowWeekStatusToolData,
  type WishStatusToolData,
} from "../financialTools";
import { repeatLabel } from "../../services/recurrence";
import { potDailyAsidePaise, potKindOf, type PotKind } from "../../wish/pots";
import { computePeriodTotals, type Period } from "./periodTotals";
import type { AgentContext, AgentId, AgentReport, Fact } from "./types";

const POT_PURPOSE: Record<PotKind, string> = {
  kids_fees: "Kids' school fees",
  emergency: "Emergency money for sudden needs",
  festival: "A festival",
  lean_week: "Slow-week money for short weeks",
  general: "Something the user is saving for",
};

const PERIOD_WORDS: Record<Period, string> = { today: "today", week: "in the last 7 days", month: "this month so far" };
const MAX_LIST = 3;

function money(agent: AgentId, id: string, label: string, paise: number | null | undefined, notInHand = false): Fact | null {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) return null;
  return { id, agent, label, kind: "money", paise: Math.round(paise), ...(notInHand ? { notInHand: true } : {}) };
}

function num(agent: AgentId, id: string, label: string, kind: "days" | "count" | "percent", value: number | null | undefined): Fact | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return { id, agent, label, kind, value };
}

function date(agent: AgentId, id: string, label: string, iso: string | null | undefined): Fact | null {
  return iso ? { id, agent, label, kind: "date", date: iso } : null;
}

function text(agent: AgentId, id: string, label: string, value: string | null | undefined): Fact | null {
  return value ? { id, agent, label, kind: "text", text: value.slice(0, 60) } : null;
}

function compact(facts: Array<Fact | null>): Fact[] {
  return facts.filter((f): f is Fact => f !== null);
}

function toolCtx(ctx: AgentContext) {
  return {
    userId: "agent",
    snapshot: ctx.snapshot,
    runwayInput: ctx.runwayInput,
    todayISO: ctx.todayISO,
    ...(ctx.stability
      ? {
          transactions: ctx.stability.transactions,
          wishGoals: ctx.stability.wishGoals,
          peerDebts: ctx.stability.peerDebts,
          debtSettlements: ctx.stability.debtSettlements,
          groupSplits: ctx.stability.groupSplits ?? [],
          loans: ctx.stability.loans ?? [],
        }
      : {}),
  };
}

function daysBetween(fromISO: string, toISO: string): number {
  const a = Date.UTC(+fromISO.slice(0, 4), +fromISO.slice(5, 7) - 1, +fromISO.slice(8, 10));
  const b = Date.UTC(+toISO.slice(0, 4), +toISO.slice(5, 7) - 1, +toISO.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

// ---------------------------------------------------------------------
// 1. Money Flow agent: where money came from and where it went
// ---------------------------------------------------------------------
export function moneyFlowAgent(ctx: AgentContext): AgentReport {
  const A: AgentId = "money_flow";
  const facts: Array<Fact | null> = [];
  const missing: string[] = [];

  if (!ctx.transactions) {
    missing.push("Recent entries have not loaded yet.");
  } else {
    for (const period of ["today", "week", "month"] as Period[]) {
      const t = computePeriodTotals(ctx.transactions, period, ctx.todayISO);
      const w = PERIOD_WORDS[period];
      facts.push(
        money(A, `flow.${period}.earned`, `Money earned from work ${w}`, t.earnedPaise),
        money(A, `flow.${period}.other_in`, `Other money received ${w} (family, gifts), not work earnings`, t.otherInPaise),
        money(A, `flow.${period}.work_spent`, `Spent on work (fuel, repairs, phone) ${w}`, t.workSpentPaise),
        money(A, `flow.${period}.home_spent`, `Spent on home and personal needs ${w}`, t.homeSpentPaise),
        money(A, `flow.${period}.total_spent`, `Total spent ${w}`, t.totalSpentPaise),
        money(A, `flow.${period}.kept`, `Money kept ${w} (received minus spent; negative means more went out)`, t.keptPaise),
        num(A, `flow.${period}.entries`, `Number of entries recorded ${w}`, "count", t.entryCount)
      );
      t.byCategory.slice(0, MAX_LIST).forEach((c, i) => {
        facts.push(money(A, `flow.${period}.top${i + 1}`, `Spending ${w} on "${c.category}" (rank ${i + 1})`, c.paise));
      });
    }
    if (ctx.transactions.length === 0) missing.push("No entries recorded in the last 30 days.");
  }

  const earnings = ctx.snapshot?.moneyFlow?.earnings;
  if (earnings) {
    facts.push(
      num(A, "flow.earnings_change_pct", "Change in work earnings compared with the week before, in percent", "percent", earnings.earningsChangePercent),
      num(A, "flow.work_cost_pct", "Share of earnings spent on work costs, in percent", "percent", earnings.workCostRatioPercent),
      earnings.bestEarningDay ? date(A, "flow.best_day.date", "Best earning day recently", earnings.bestEarningDay.date) : null,
      earnings.bestEarningDay ? money(A, "flow.best_day.amount", "Amount earned on the best day", earnings.bestEarningDay.amountPaise) : null
    );
  }
  return { agent: A, facts: compact(facts), missing };
}

// ---------------------------------------------------------------------
// 2. Future agent: bills and fees coming, shortfalls, expected money
// ---------------------------------------------------------------------
export function futureAgent(ctx: AgentContext): AgentReport {
  const A: AgentId = "future";
  const facts: Array<Fact | null> = [];
  const missing: string[] = [];

  const c = executeFinancialTool("get_commitments_status", {}, toolCtx(ctx));
  const up = ctx.snapshot?.upcomingExpenses;
  let nextDue: Array<{ id?: string; title: string; amountPaise: number; dueDate: string }> = [];
  if (c.ok && c.status !== "unavailable") {
    const d = c.data as CommitmentsStatusToolData;
    facts.push(money(A, "future.bills.month", "Bills and payments due within this month", d.upcomingMonthPaise));
    nextDue = d.nextDue;
  }
  if (up) {
    // The full deduplicated list (bills, loan due dates, invoices), not only the next 7 days.
    const items = up.items
      .filter((i) => i.amountPaise !== null && i.dueDate !== null)
      .sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : a.dueDate! > b.dueDate! ? 1 : 0));
    nextDue = items.map((i) => ({ id: i.id, title: i.title, amountPaise: i.amountPaise!, dueDate: i.dueDate! }));
    facts.push(
      num(A, "future.bills.count", "Number of bills and payments coming", "count", up.items.length),
      money(A, "future.bills.total", "Total of all bills and payments still to pay", up.totals.totalOutstandingPaise),
      money(A, "future.bills.overdue", "Bills already late", up.totals.overduePaise),
      money(A, "future.due_7d", "Bills and payments due in the next 7 days", up.totals.dueWithin7DaysPaise),
      money(A, "future.due_30d", "Bills and payments due in the next 30 days", up.totals.dueWithin30DaysPaise)
    );
  }
  if (!(c.ok && c.status !== "unavailable") && !up) missing.push("Bills could not be loaded.");
  const byId = new Map((ctx.runwayInput?.commitments ?? []).map((c) => [c.id, c]));
  // What the spend number already keeps for each later bill (its pot), so the tip matches the sheet.
  const shareByBill = new Map((ctx.snapshot?.safeToSpend?.breakdown?.billShares ?? []).map((x) => [`${x.title}|${x.dueDate}`, x]));
  nextDue.slice(0, MAX_LIST).forEach((b, i) => {
    const n = i + 1;
    const late = b.dueDate < ctx.todayISO;
    const daysLeft = daysBetween(ctx.todayISO, b.dueDate);
    const stored = b.id ? byId.get(b.id) : undefined;
    const repeats = repeatLabel(stored?.repeat);
    const share = shareByBill.get(`${b.title}|${b.dueDate}`);
    facts.push(
      text(A, `future.next${n}.name`, `Name of bill number ${n} coming up`, b.title),
      money(A, `future.next${n}.amount`, `Amount of "${b.title}"`, b.amountPaise),
      date(A, `future.next${n}.due`, `Due date of "${b.title}"${late ? " (already late)" : ""}`, b.dueDate),
      num(A, `future.next${n}.days_left`, `Days left until "${b.title}" is due (negative means late)`, "days", daysLeft),
      repeats ? text(A, `future.next${n}.repeats`, `How often "${b.title}" comes back`, repeats) : null,
      // Plan to be ready: the same daily amount the spend number uses (the bill's pot), or else
      // the bill split over the days left (rounded up to the rupee).
      share
        ? money(A, `future.next${n}.daily_aside`, `Amount going into "${b.title}" each day so it is ready on time`, share.perDayPaise)
        : daysLeft > 1
          ? money(A, `future.next${n}.daily_aside`, `Keep this aside each day to have "${b.title}" ready on time`, Math.ceil(b.amountPaise / daysLeft / 100) * 100)
          : null,
      share ? money(A, `future.next${n}.kept_now`, `Already kept aside for "${b.title}" in today's spend number`, share.keptPaise) : null
    );
  });

  const r = executeFinancialTool("get_runway_outlook", { horizonDays: 30 }, toolCtx(ctx));
  if (r.ok && r.status === "ready") {
    const d = r.data as RunwayOutlookToolData;
    facts.push(
      num(A, "future.days_covered", "Days your money in hand can cover your usual needs and bills", "days", d.runwayDays),
      date(A, "future.short_date", "Date your money may run short", d.firstShortfallDate),
      d.firstShortfallDate ? num(A, "future.short_days_left", "Days left until money may run short", "days", daysBetween(ctx.todayISO, d.firstShortfallDate)) : null,
      d.additionalMoneyNeededPaise > 0 ? money(A, "future.short_amount", "Extra money needed to avoid running short", d.additionalMoneyNeededPaise) : null,
      money(A, "future.expected_in", "Money expected to come (not received yet, not counted as yours)", d.expectedPayoutsPaise, true),
      num(A, "future.expected_in.count", "Number of expected payments not yet received", "count", d.expectedPayoutsCount)
    );
  } else {
    const costAsk = addDailyCostAsk(missingDailyCost(ctx.runwayInput?.profile));
    missing.push(
      costAsk
        ? `Flova cannot see when money may run short yet. ${costAsk}`
        : "A balance check-in is missing, so Flova cannot see when money may run short."
    );
  }

  const topRisk = ctx.snapshot?.riskAssessment?.risks?.[0];
  if (topRisk) facts.push(text(A, "future.top_warning", "Most important warning right now", topRisk.title));

  return { agent: A, facts: compact(facts), missing };
}

// ---------------------------------------------------------------------
// 3. Savings & Safety agent: what can be used, what can be kept aside
// ---------------------------------------------------------------------
export function savingsAgent(ctx: AgentContext): AgentReport {
  const A: AgentId = "savings";
  const facts: Array<Fact | null> = [];
  const missing: string[] = [];

  const s = executeFinancialTool("get_safe_to_spend", {}, toolCtx(ctx));
  if (s.ok && s.status === "ready") {
    const d = s.data as SafeToSpendToolData;
    facts.push(
      money(A, "save.cash_in_hand", "Your confirmed money in cash and bank", d.confirmedCashPaise),
      money(A, "save.use_today", "Safe money for today (safe to spend): money you can use today without touching bills", d.dailyAllowancePaise),
      money(A, "save.use_week", "Money you can use this week without touching bills", d.safeToSpendThisWeekPaise),
      money(A, "save.use_total", "Money free to use after bills and safety money", d.safeToSpendPaise),
      money(A, "save.safety_money", "Emergency cushion kept aside for sudden needs (not the same as safe money for today)", d.safetyCushionPaise),
      money(A, "save.bills_before_pay", "Bills due before your next expected pay", d.upcomingCommitmentsUntilIncomePaise),
      date(A, "save.next_pay_date", "Date of your next expected pay", d.nextExpectedIncomeDate)
    );
    const slow = ctx.snapshot?.safeToSpend?.breakdown;
    if (slow && slow.slowDaysPaise > 0) {
      facts.push(
        money(A, "save.slow_days_kept", "Kept aside today for slow days coming up", slow.slowDaysPaise),
        text(A, "save.slow_days_why", "Which coming days are usually slow for you", slow.slowDayReasons.join(", ") || "some days ahead")
      );
    }
    // Today's limit and going over it: the extra is shared over the coming days (engine/safeToSpend.ts).
    const sts = ctx.snapshot?.safeToSpend;
    const today = sts?.today;
    const days = sts?.planningHorizonDays ?? null;
    if (today) {
      facts.push(
        money(A, "save.today_limit", "Today's spending limit, set at the start of the day", today.limitPaise),
        money(A, "save.today_spent", "Spent today from that limit (bill payments not counted)", today.spentPaise),
        money(A, "save.today_left", "Still left of today's limit", today.leftPaise)
      );
      if (today.overPaise === 0) {
        facts.push(text(A, "save.today_status", "Today so far", "Within today's limit, not over it. Correct the person kindly if they think they went over."));
      }
      if (today.overPaise > 0) {
        facts.push(
          money(A, "save.today_over", "Spent past today's limit", today.overPaise),
          money(A, "save.tomorrow_less", "About how much lower tomorrow's limit will be because of going over today", today.tomorrowLessPaise)
        );
      }
    }
    facts.push(
      text(
        A,
        "save.over_limit_rule",
        "How Flova plans the coming days when you spend more than today's limit (explain in your own words, never say \"the rule\")",
        "YES, going over today makes the coming days' limits lower. NO, it does not touch or cut money you expect to get (income). " +
          "Nothing is charged and nothing is blocked. The extra comes out of the coming days: it is shared over the days until your next expected money" +
          (days ? ` (${days} days now)` : "") +
          ", so each of those days gets a little less. Every morning Flova works out a fresh limit from the money you really have. " +
          "If you keep to those smaller limits, the extra is made up by the time your next money comes. " +
          "Spending less than the limit does the opposite: the coming days get a little more. " +
          "Tomorrow's limit is not fixed at today's number: it is worked out fresh each morning from the money you have, the bills ahead and the days until your next money."
      )
    );
    if (days) {
      facts.push(num(A, "save.days_to_next_money", "Days the spending is planned over (until your next expected money)", "days", days));
      // A worked example with the person's own numbers, for "what if I go over?" questions.
      facts.push(
        money(A, "save.example_over", "Only an example, not real spending: if you went over today by this much", 10000),
        money(A, "save.example_less_per_day", "Only in that example: each coming day's limit would be about this much lower (always say it is an example)", Math.ceil(10000 / days / 100) * 100)
      );
    }
  } else {
    missing.push("A balance check-in is needed only for how much you can spend today; saving advice below works without it.");
  }

  // Usual daily spending: learned from entries once ready, else the person's own answer.
  const prof = ctx.runwayInput?.profile;
  const usualKnown = usualDailyCostPaise(prof);
  if (prof && usualKnown !== null) {
    const usual = usualKnown;
    const learned = prof.essentialsFrom?.living === "learned" || prof.essentialsFrom?.work === "learned";
    facts.push(
      money(A, "save.usual_daily", learned ? "What you usually spend a day (learned from your entries)" : "What you said you spend a day", usual),
      money(A, "save.usual_week", "What a week of your usual spending costs", usual * 7)
    );
  }

  const w = executeFinancialTool("get_wish_status", {}, toolCtx(ctx));
  if (w.ok && w.status !== "unavailable") {
    const d = w.data as WishStatusToolData;
    facts.push(
      money(A, "save.goals.saved", "Total saved toward your goals", d.totalSavedPaise),
      money(A, "save.goals.target", "Total target of your goals", d.totalTargetPaise),
      num(A, "save.goals.count", "Number of active saving goals", "count", d.activeCount),
      d.canAffordToSave ? money(A, "save.suggest_week", "Amount you can safely keep aside each week", d.recommendedWeeklyPaise) : null
    );
    if (!d.canAffordToSave) facts.push(text(A, "save.suggest_none", "Saving advice right now", "Cover essentials first; saving is not safe this week"));
    // Pots with a date come first, nearest date first: they need money soonest.
    const active = d.goals
      .filter((g) => g.status === "active")
      .sort((x, y) => (x.daysRemaining ?? Number.MAX_SAFE_INTEGER) - (y.daysRemaining ?? Number.MAX_SAFE_INTEGER));
    let dailyTotal = 0;
    let dailyCount = 0;
    active.forEach((g, i) => {
      const daily = potDailyAsidePaise(g.remainingPaise, g.daysRemaining);
      if (daily !== null) {
        dailyTotal += daily;
        dailyCount += 1;
      }
      if (i >= MAX_LIST) return;
      const n = i + 1;
      const late = g.daysRemaining !== null && g.daysRemaining < 0;
      facts.push(
        text(A, `save.goal${n}.name`, `Name of saving pot ${n}`, g.title),
        text(A, `save.goal${n}.purpose`, `What "${g.title}" is for`, POT_PURPOSE[potKindOf({ title: g.title })]),
        money(A, `save.goal${n}.saved`, `Saved so far for "${g.title}"`, g.savedPaise),
        money(A, `save.goal${n}.left`, `Still needed for "${g.title}"`, g.remainingPaise),
        date(A, `save.goal${n}.by`, `Date "${g.title}" is needed by${late ? " (already passed)" : ""}`, g.targetDate),
        g.daysRemaining !== null ? num(A, `save.goal${n}.days_left`, `Days left until "${g.title}" is needed (negative means passed)`, "days", g.daysRemaining) : null,
        daily !== null ? money(A, `save.goal${n}.daily_aside`, `Keep this aside each day to have "${g.title}" ready on time`, daily) : null,
        g.achievableByTargetDate === false && g.remainingPaise > 0
          ? text(A, `save.goal${n}.pace`, `Can "${g.title}" be ready on time at today's pace?`, "Hard at today's pace; keep aside what you can after essentials")
          : null
      );
    });
    if (dailyCount > 1) facts.push(money(A, "save.goals.daily_total", "Keep this aside each day in total for all saving pots with a date", dailyTotal));
  }

  const sw = executeFinancialTool("get_slow_week_status", {}, toolCtx(ctx));
  if (sw.ok && sw.status !== "unavailable") {
    const d = sw.data as SlowWeekStatusToolData;
    facts.push(
      money(A, "save.slow_week.saved", "Safety money (slow-week money) saved", d.savedPaise),
      num(A, "save.slow_week.cover_days", "Days slow-week money covers", "days", d.coverDays),
      d.safetyGoalPaise ? money(A, "save.slow_week.target", "Safety money goal for slow weeks", d.safetyGoalPaise) : null,
      d.safetyGoalDays ? num(A, "save.slow_week.goal_days", "Safety money goal in days of usual spending", "days", d.safetyGoalDays) : null,
      d.keepPerEarningDayPaise ? money(A, "save.slow_week.keep_per_day", "Keep this aside on each day you earn to build safety money", d.keepPerEarningDayPaise) : null,
      d.weeksToSafetyGoal ? num(A, "save.slow_week.weeks_to_goal", "Weeks to reach the safety money goal at that pace", "count", d.weeksToSafetyGoal) : null,
      d.keepForSlowWeekPaise ? money(A, "save.slow_week.keep_this_week", "Keep this from this week to cover a slow week", d.keepForSlowWeekPaise) : null,
      d.slowWeekEarnedPaise !== undefined ? money(A, "save.slow_week.slow_week", "A slow week usually brings", d.slowWeekEarnedPaise) : null,
      d.status === "learning" && d.weeksLearned !== undefined
        ? text(A, "save.slow_week.learning", "Learning your weeks", `${d.weeksLearned} of ${d.weeksNeeded ?? 3} weeks learned`)
        : null,
      num(A, "save.slow_week.percent", "Percent of one week saved", "percent", d.percentReached),
      money(A, "save.slow_week.normal_week", "Normal weekly earnings", d.normalWeekPaise),
      money(A, "save.slow_week.this_week", "Earned this week so far", d.thisWeekEarnedPaise)
    );
  }

  // Daily amount to keep aside to be ready for a coming shortfall.
  const r = executeFinancialTool("get_runway_outlook", { horizonDays: 30 }, toolCtx(ctx));
  if (r.ok && r.status === "ready") {
    const d = r.data as RunwayOutlookToolData;
    const daysLeft = d.firstShortfallDate ? daysBetween(ctx.todayISO, d.firstShortfallDate) : null;
    if (d.additionalMoneyNeededPaise > 0 && daysLeft !== null && daysLeft > 0) {
      facts.push(
        money(A, "save.daily_for_shortfall", "Amount to keep aside each day to be ready before money runs short", Math.ceil(d.additionalMoneyNeededPaise / daysLeft))
      );
    }
  }

  return { agent: A, facts: compact(facts), missing };
}

// ---------------------------------------------------------------------
// 4. Debt & People agent: who owes whom
// ---------------------------------------------------------------------
export function debtPeopleAgent(ctx: AgentContext): AgentReport {
  const A: AgentId = "debt_people";
  const facts: Array<Fact | null> = [];
  const missing: string[] = [];

  const d0 = executeFinancialTool("get_debt_overview", {}, toolCtx(ctx));
  if (d0.ok && d0.status !== "unavailable") {
    const d = d0.data as DebtOverviewToolData;
    facts.push(
      money(A, "debt.you_owe", "Money you have to give back to others", d.youOweTotalPaise),
      money(A, "debt.owed_to_you", "Money others have to give you (not counted as yours until received)", d.totalReceivablesPaise, true),
      money(A, "debt.late", "Money you owe that is already late", d.overdueDebtPaise),
      num(A, "debt.late.count", "Number of late repayments", "count", d.overdueDebtCount),
      d.debtPressureLevel === "none" ? null : text(A, "debt.pressure", "How heavy your repayments feel", { low: "light", moderate: "medium", high: "heavy" }[d.debtPressureLevel]),
      d.recommendedDailySetAsidePaise > 0 ? money(A, "debt.daily_aside", "Amount to keep aside each day for repayments", d.recommendedDailySetAsidePaise) : null
    );
  } else {
    missing.push("Loan details could not be loaded.");
  }

  const plan = ctx.snapshot?.debtPlan;
  if (plan) {
    plan.obligations
      .filter((o) => o.remainingAmountPaise > 0)
      .slice(0, MAX_LIST)
      .forEach((o, i) => {
        const n = i + 1;
        facts.push(
          text(A, `debt.owe${n}.person`, `Person you owe, number ${n}`, o.creditorName),
          money(A, `debt.owe${n}.amount`, `Still to give back to ${o.creditorName}`, o.remainingAmountPaise),
          date(A, `debt.owe${n}.due`, `Date to give back to ${o.creditorName}`, o.dueDate)
        );
      });
  }
  // People who owe you, person by person, so "How much does Ravi owe me?" has a real answer.
  const owedToYou = new Map<string, number>();
  for (const d of ctx.runwayInput?.peerDebts ?? []) {
    if (d.direction !== "they_owe" || d.remainingAmountPaise <= 0 || d.status === "settled") continue;
    const name = d.personName ?? "Someone";
    owedToYou.set(name, (owedToYou.get(name) ?? 0) + d.remainingAmountPaise);
  }
  [...owedToYou.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, MAX_LIST)
    .forEach(([name, paise], i) => {
      const n = i + 1;
      facts.push(
        text(A, `debt.owed${n}.person`, `Person who owes you, number ${n}`, name),
        money(A, `debt.owed${n}.amount`, `Still to get back from ${name} (not yours until received)`, paise, true)
      );
    });

  // Loans with kisht, one by one, so "When is my next kisht?" is about a loan, never a bill.
  if (ctx.stability) {
    const loans = (ctx.stability.loans ?? []).filter((l) => l.status === "active");
    if (loans.length === 0) {
      facts.push(text(A, "debt.loans.none", "Loans with kisht", "No loan with kisht is recorded. Bills are separate from loans."));
    }
    loans.slice(0, MAX_LIST).forEach((l, i) => {
      const n = i + 1;
      const open = l.kisht.filter((k) => k.status === "upcoming").sort((x, y) => x.dueDate.localeCompare(y.dueDate));
      const next = open[0];
      const name = l.title || l.lender_name;
      facts.push(
        text(A, `debt.loan${n}.name`, `Loan number ${n}`, `${name} (from ${l.lender_name})`),
        num(A, `debt.loan${n}.kisht_left`, `Kisht still to pay on ${name}`, "count", open.length),
        money(A, `debt.loan${n}.left`, `Total still to pay on ${name}`, open.reduce((t, k) => t + k.amountPaise, 0)),
        next ? money(A, `debt.loan${n}.next_amount`, `Next kisht amount on ${name}`, next.amountPaise) : null,
        next ? date(A, `debt.loan${n}.next_date`, `Next kisht date on ${name}`, next.dueDate) : null
      );
    });
  }

  const repeated = ctx.snapshot?.moneyFlow?.debtPressure.repeatedBorrowingCount;
  if (repeated && repeated > 1) facts.push(num(A, "debt.repeat_borrow", "Times you borrowed recently", "count", repeated));

  return { agent: A, facts: compact(facts), missing };
}

// ---------------------------------------------------------------------
// 5. Capture agent: what has been recorded (recording itself stays in the
//    existing confirm-before-save flow)
// ---------------------------------------------------------------------
export function captureAgent(ctx: AgentContext): AgentReport {
  const A: AgentId = "capture";
  const facts: Array<Fact | null> = [];
  const missing: string[] = [];
  if (!ctx.transactions) {
    missing.push("Recent entries have not loaded yet.");
  } else {
    const today = ctx.transactions.filter((t) => t.transaction_date === ctx.todayISO && t.ownership === "mine");
    facts.push(num(A, "capture.today_count", "Entries recorded today", "count", today.length));
    const last = [...ctx.transactions].sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))[0];
    if (last) {
      facts.push(
        text(A, "capture.last.what", "Last entry recorded", `${last.type === "income" ? "money in" : "money out"}: ${last.category || "other"}`),
        date(A, "capture.last.date", "Date of the last entry", last.transaction_date)
      );
    }
  }
  const checkin = ctx.runwayInput?.latestCheckin;
  facts.push(checkin ? date(A, "capture.checkin.date", "Date of last cash and bank check-in", checkin.checkedAt.slice(0, 10)) : null);
  if (!checkin) missing.push("No cash and bank check-in yet.");
  return { agent: A, facts: compact(facts), missing };
}

const AGENTS: Record<AgentId, (ctx: AgentContext) => AgentReport> = {
  money_flow: moneyFlowAgent,
  future: futureAgent,
  savings: savingsAgent,
  debt_people: debtPeopleAgent,
  capture: captureAgent,
};

/** Runs the chosen agents (synchronously; all are pure reads) and returns their reports. */
export function runAgents(ids: AgentId[], ctx: AgentContext): AgentReport[] {
  return [...new Set(ids)].map((id) => {
    try {
      return AGENTS[id](ctx);
    } catch {
      return { agent: id, facts: [], missing: ["This part could not be read right now."] };
    }
  });
}
