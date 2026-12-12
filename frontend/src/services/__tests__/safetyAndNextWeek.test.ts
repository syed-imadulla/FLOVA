// FLOVA 2.0 Phase 5: "Next week", safety money with an amount, and Ask FLOVA's saving answers.
// Generic fixtures only.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeWeekPattern, type StabilityTx } from "../../stability/weekPattern";
import { buildNextWeekOutlook, buildSafetyMoneyPlan, nextWeekLines } from "../../stability/safetyPlan";
import { savingsAgent } from "../../ai/agents/agents";
import { routeQuestion } from "../../ai/agents/router";
import { formatINR } from "../../lib/money";
import type { RunwayInput, Transaction } from "../../types/contracts";

const TODAY = "2026-12-10"; // Thursday; this week starts Monday 7 Dec

function earn(date: string, rupees: string): StabilityTx {
  return { type: "income", amount: rupees, ownership: "mine", transaction_date: date, inflow_category: "earned" };
}

/** `days` earning days in the week starting `monday`, each worth `rupees`. */
function week(monday: string, days: number, rupees: string): StabilityTx[] {
  const [y, m, d] = monday.split("-").map(Number);
  return Array.from({ length: days }, (_, i) => earn(new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10), rupees));
}

const steadyWeeks = [
  ...week("2026-11-09", 5, "400.00"),
  ...week("2026-11-16", 5, "400.00"),
  ...week("2026-11-23", 5, "160.00"), // a slow week: ₹800
  ...week("2026-11-30", 5, "400.00"),
];

function pattern(txs: StabilityTx[], dailyCostPaise: number, pot = 0) {
  return analyzeWeekPattern({
    transactions: txs, todayISO: TODAY, dailyEssentialCostPaise: dailyCostPaise,
    safeToSpendThisWeekPaise: 0, shortfallBeforeNextIncomePaise: 0, slowWeekPotBalancePaise: pot,
  });
}

describe("Next week", () => {
  it("while learning, says how many weeks are done", () => {
    const p = pattern(week("2026-11-30", 3, "300.00"), 20000);
    const o = buildNextWeekOutlook(p, 0);
    assert.deepEqual(o, { status: "learning", weeksLearned: 1, weeksNeeded: 3 });
    assert.match(nextWeekLines(o, formatINR)[0], /1 of 3 done/);
  });

  it("once learned, gives a usual week, a slow week and what to keep", () => {
    const p = pattern(steadyWeeks, 20000); // costs ₹1,400 a week
    assert.equal(p.earningDaysPerWeek, 5);
    const o = buildNextWeekOutlook(p, 0);
    assert.equal(o.status, "ready");
    if (o.status !== "ready") return;
    assert.equal(o.usualWeekPaise, 200000);
    assert.equal(o.slowWeekPaise, 80000);
    assert.equal(o.slowWeekShort, true);
    assert.equal(o.keepForSlowWeekPaise, 60000); // ₹1,400 − ₹800
    const lines = nextWeekLines(o, formatINR);
    assert.match(lines[0], /usual week brings about ₹2,000\. A slow week could be ₹800/);
    assert.match(lines[1], /Keep ₹600 from this week/);
  });

  it("safety money already saved reduces what to keep", () => {
    const o = buildNextWeekOutlook(pattern(steadyWeeks, 20000, 70000), 70000);
    if (o.status !== "ready") throw new Error("expected ready");
    assert.equal(o.keepForSlowWeekPaise, 0);
    assert.match(nextWeekLines(o, formatINR)[1], /already covers a slow week/);
  });

  it("unknown costs are said plainly, never treated as ₹0", () => {
    const o = buildNextWeekOutlook(pattern(steadyWeeks, 0), 0);
    if (o.status !== "ready") throw new Error("expected ready");
    assert.equal(o.weeklyCostsPaise, null);
    assert.match(nextWeekLines(o, formatINR)[1], /Add your daily spending/);
  });
});

describe("Safety money: an amount and a step, not just a warning", () => {
  it("gives the goal, the days it covers, a per-earning-day amount and weeks to reach it", () => {
    const p = pattern(steadyWeeks, 20000);
    const s = buildSafetyMoneyPlan(p, 0);
    assert.equal(s.status, "plan");
    if (s.status !== "plan") return;
    assert.equal(s.targetPaise % 5000, 0, "rounded to ₹50");
    assert.equal(s.goalDays, Math.ceil(s.targetPaise / 20000));
    // Usual week ₹2,000 − costs ₹1,400 = ₹600 spare → keep half (₹300) a week over 5 earning days.
    assert.equal(s.keepPerWeekPaise, 30000);
    assert.equal(s.keepPerEarningDayPaise, 6000);
    assert.equal(s.weeksToGoal, Math.ceil(s.targetPaise / 30000));
  });

  it("no daily costs known → asks for spending instead of a ₹0 goal", () => {
    assert.deepEqual(buildSafetyMoneyPlan(pattern(steadyWeeks, 0), 0), { status: "need_costs" });
  });

  it("while learning, the goal is one week of costs with no per-day guess", () => {
    const s = buildSafetyMoneyPlan(pattern([], 15000), 0);
    if (s.status !== "plan") throw new Error("expected plan");
    assert.equal(s.targetPaise, 105000);
    assert.equal(s.goalDays, 7);
    assert.equal(s.keepPerEarningDayPaise, null);
  });

  it("a reached goal needs nothing more", () => {
    const p = pattern(steadyWeeks, 20000);
    const first = buildSafetyMoneyPlan(p, 0);
    if (first.status !== "plan") throw new Error("expected plan");
    const done = buildSafetyMoneyPlan(p, first.targetPaise);
    if (done.status !== "plan") throw new Error("expected plan");
    assert.equal(done.reached, true);
    assert.equal(done.keepPerEarningDayPaise, null);
  });
});

describe("Ask FLOVA answers saving questions without a check-in", () => {
  it("routes safety money and slow-week questions to the savings agent", () => {
    for (const q of ["how much safety money should I keep", "am I ready for a slow week", "what about next week", "mujhe kitna bachana hai"]) {
      assert.ok(routeQuestion(q).includes("savings"), q);
    }
  });

  it("gives usual spending and the safety plan even with no balance check-in", () => {
    const runwayInput: RunwayInput = {
      profile: {
        workProfile: "other", payoutPattern: "weekly", incomeVariability: "variable",
        dailyLivingEstimate: 20000, dailyWorkEstimate: 0, essentialsFrom: { living: "learned", work: "learned" },
      },
      latestCheckin: null, transactionsSinceCheckin: [], payouts: [], commitments: [],
    };
    const txs = steadyWeeks.map((t, i) => ({ ...t, id: `t${i}` })) as unknown as Transaction[];
    const report = savingsAgent({
      snapshot: null, runwayInput, transactions: txs, todayISO: TODAY,
      stability: { transactions: txs, wishGoals: [], peerDebts: [], debtSettlements: [] },
    });
    const byId = new Map(report.facts.map((f) => [f.id, f]));
    assert.equal(byId.get("save.usual_daily")?.paise, 20000);
    assert.match(byId.get("save.usual_daily")?.label ?? "", /learned from your entries/);
    assert.ok((byId.get("save.slow_week.target")?.paise ?? 0) > 0);
    assert.equal(byId.get("save.slow_week.keep_per_day")?.paise, 6000);
    assert.equal(byId.get("save.slow_week.keep_this_week")?.paise, 60000);
    assert.match(report.missing.join(" "), /only for how much you can spend today/);
  });
});
