// FLOVA 2.0 Phase 4: an honest, connected spend number.
// Generic fixtures (not anyone's real data): a regular small inflow with small daily spending,
// and a daily earner with no bills.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateSafeToSpend, minRhythmPlanningDays } from "../../engine/safeToSpend";
import { buildSpendPlanInputs } from "../../app/spendPlanInputs";
import { computeGoalReservations, type StabilityTx } from "../../stability/weekPattern";
import type { PeerDebtEngineItem, RunwayInput, WishGoal } from "../../types/contracts";

const TODAY = "2026-12-10";

function input(over: Partial<RunwayInput["profile"]> = {}, rest: Partial<RunwayInput> = {}): RunwayInput {
  return {
    profile: {
      workProfile: "other",
      payoutPattern: "variable",
      incomeVariability: "variable",
      dailyLivingEstimate: null,
      dailyWorkEstimate: null,
      safeRunwayBuffer: null,
      ...over,
    },
    latestCheckin: { cash: 0, bank: 30000, notMine: 0, checkedAt: "2026-12-09T08:00:00Z" },
    transactionsSinceCheckin: [],
    payouts: [],
    commitments: [],
    ...rest,
  };
}

const daysAgo = (n: number) => new Date(Date.UTC(2026, 11, 10) - n * 86_400_000).toISOString().slice(0, 10);
const inflow = (n: number, cat: string, rupees = "100.00"): StabilityTx => ({
  type: "income", amount: rupees, ownership: "mine", transaction_date: daysAgo(n), inflow_category: cat as StabilityTx["inflow_category"],
});

describe("No payout record and no rhythm: unchanged (month pace)", () => {
  it("₹300 with 22 days left in the month stays about ₹13 a day, and says why", () => {
    const r = calculateSafeToSpend({ runwayInput: input(), todayISO: TODAY });
    assert.equal(r.dailySpendingAllowancePaise, Math.floor(30000 / 22));
    assert.equal(r.breakdown?.horizonSource, "fallback");
    assert.equal(r.breakdown?.usedMonthPace, true);
  });
});

describe("Regular small inflow (money every 7 days) with small daily spending", () => {
  const txs = [inflow(29, "pocket_money"), inflow(22, "pocket_money"), inflow(15, "pocket_money"), inflow(8, "pocket_money"), inflow(1, "pocket_money")];
  const runwayInput = input();
  const plan = buildSpendPlanInputs({ runwayInput, transactions: txs, wishGoals: [], todayISO: TODAY });

  it("learns that money comes every 7 days, next in 6", () => {
    assert.equal(plan.rhythm.source, "history");
    assert.equal(plan.rhythm.typicalGapDays, 7);
    assert.equal(plan.expectedNextInflow?.daysUntil, 6);
  });

  it("spreads money over the days until it comes, not the rest of the month", () => {
    const { rhythm: _r, ...p } = plan;
    const r = calculateSafeToSpend({ runwayInput, todayISO: TODAY, ...p });
    assert.equal(r.planningHorizonDays, 6);
    assert.equal(r.dailySpendingAllowancePaise, Math.floor(30000 / 6));
    assert.equal(r.isConservativeFallback, false);
    assert.equal(r.breakdown?.horizonSource, "rhythm");
    assert.equal(r.breakdown?.usedMonthPace, false);
    assert.equal(r.confirmedAvailableCashPaise, 30000, "expected money is never added to cash");
  });
});

describe("Daily earner with no bills", () => {
  const runwayInput = input({ workProfile: "daily_wage", payoutPattern: "daily", incomeVariability: "variable" }, {
    latestCheckin: { cash: 26000, bank: 0, notMine: 0, checkedAt: "2026-12-10T06:00:00Z" },
  });

  it("before any history, the 'daily' answer plans over a short window that depends on how much income changes", () => {
    const { rhythm, ...p } = buildSpendPlanInputs({ runwayInput, transactions: [], wishGoals: [], todayISO: TODAY });
    assert.equal(rhythm.source, "answer");
    const r = calculateSafeToSpend({ runwayInput, todayISO: TODAY, ...p });
    assert.equal(r.planningHorizonDays, minRhythmPlanningDays("variable"));
    assert.equal(r.dailySpendingAllowancePaise, Math.floor(26000 / 3));
  });

  it("the window is shorter for steady income and longer for unpredictable income", () => {
    assert.ok(minRhythmPlanningDays("regular") < minRhythmPlanningDays("variable"));
    assert.ok(minRhythmPlanningDays("unpredictable") > minRhythmPlanningDays("variable"));
  });

  it("bills due on the day money comes are still kept aside", () => {
    const withBill = { ...runwayInput, commitments: [{ id: "b", title: "Phone", amount: 5000, dueDate: "2026-12-13", kind: "bill" as const }] };
    const { rhythm: _r, ...p } = buildSpendPlanInputs({ runwayInput: withBill, transactions: [], wishGoals: [], todayISO: TODAY });
    const r = calculateSafeToSpend({ runwayInput: withBill, todayISO: TODAY, ...p });
    assert.equal(r.breakdown?.billsPaise, 5000);
  });
});

describe("A dated payout still wins over the rhythm", () => {
  it("uses the payout date", () => {
    const runwayInput = input({ payoutPattern: "daily" }, {
      payouts: [{ id: "p", kind: "platform_payout", expected: 50000, received: 0, expectedDate: "2026-12-15", status: "scheduled" }],
    });
    const { rhythm: _r, ...p } = buildSpendPlanInputs({ runwayInput, transactions: [], wishGoals: [], todayISO: TODAY });
    const r = calculateSafeToSpend({ runwayInput, todayISO: TODAY, ...p });
    assert.equal(r.breakdown?.horizonSource, "payout");
    assert.equal(r.planningHorizonDays, 5);
  });
});

describe("Debt kept aside only when due soon", () => {
  const debt = (id: string, paise: number, due: string | null): PeerDebtEngineItem => ({
    id, personId: "p", direction: "you_owe", totalAmountPaise: paise, remainingAmountPaise: paise, status: "active", dueDate: due, createdAt: "2026-12-01T00:00:00Z",
  });
  const runwayInput = input({ payoutPattern: "weekly" }, {
    latestCheckin: { cash: 0, bank: 100000, notMine: 0, checkedAt: "2026-12-09T08:00:00Z" },
    peerDebts: [debt("soon", 10000, "2026-12-12"), debt("later", 20000, "2026-12-30"), debt("nodate", 30000, null)],
  });
  const expectedNextInflow = { daysUntil: 7, typicalGapDays: 7, overdue: false, source: "answer" as const };

  it("due_soon keeps only debts due before the next money; the rest is still shown as owed", () => {
    const r = calculateSafeToSpend({ runwayInput, todayISO: TODAY, expectedNextInflow, debtReserve: "due_soon" });
    assert.equal(r.breakdown?.debtKeptPaise, 10000);
    assert.equal(r.breakdown?.debtNotDueYetPaise, 50000);
    assert.equal(r.inputs.totalLiabilitiesPaise, 60000);
    assert.equal(r.safeToSpendUntilNextIncomePaise, 90000);
  });

  it("overdue debt is always kept", () => {
    const late = { ...runwayInput, peerDebts: [debt("late", 15000, "2026-12-01")] };
    const r = calculateSafeToSpend({ runwayInput: late, todayISO: TODAY, expectedNextInflow, debtReserve: "due_soon" });
    assert.equal(r.breakdown?.debtKeptPaise, 15000);
  });

  it("default 'all' keeps everything owed, as before", () => {
    const r = calculateSafeToSpend({ runwayInput, todayISO: TODAY, expectedNextInflow });
    assert.equal(r.breakdown?.debtKeptPaise, 60000);
  });
});

describe("Goals: saved money stays saved, and dated goals keep their per-day need", () => {
  const goal = (over: Partial<WishGoal>): WishGoal => ({
    id: "g", user_id: "u", title: "Shoes", target_amount: "400.00", saved_amount: "0.00", status: "active",
    created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", ...over,
  });

  it("adds up saved money, per-day need and what is still needed", () => {
    const r = computeGoalReservations([
      goal({ saved_amount: "100.00", target_date: "2026-12-31" }), // 300 left over 21 days → ₹15 a day
      goal({ id: "p", status: "paused", saved_amount: "50.00", target_date: "2026-12-20" }),
      goal({ id: "done", status: "completed", saved_amount: "400.00" }),
      goal({ id: "late", saved_amount: "0.00", target_date: "2026-12-01" }),
      goal({ id: "pot", category: "lean_week", saved_amount: "200.00", target_amount: "1000.00" }),
    ], TODAY);
    assert.equal(r.savedPaise, 10000 + 5000 + 20000);
    assert.equal(r.dailyPaise, Math.ceil(30000 / 21));
    assert.equal(r.remainingPaise, 30000);
  });

  it("the spend number keeps saved goal money and the per-day need for each planning day", () => {
    const runwayInput = input();
    const r = calculateSafeToSpend({
      runwayInput, todayISO: TODAY,
      explicitReservedGoalsPaise: 5000, goalDailyPaise: 1000, goalRemainingPaise: 100000,
      expectedNextInflow: { daysUntil: 5, typicalGapDays: 7, overdue: false, source: "history" },
    });
    assert.equal(r.breakdown?.goalSavedPaise, 5000);
    assert.equal(r.breakdown?.goalDaysPaise, 5000);
    assert.equal(r.safeToSpendUntilNextIncomePaise, 30000 - 10000);
  });

  it("the per-day need never keeps more than the goals still need", () => {
    const r = calculateSafeToSpend({
      runwayInput: input(), todayISO: TODAY, goalDailyPaise: 1000, goalRemainingPaise: 2000,
      expectedNextInflow: { daysUntil: 5, typicalGapDays: 7, overdue: false, source: "history" },
    });
    assert.equal(r.breakdown?.goalDaysPaise, 2000);
  });
});

describe("Money later than usual", () => {
  it("plans for the usual gap again instead of assuming it comes today", () => {
    const r = calculateSafeToSpend({
      runwayInput: input(), todayISO: TODAY,
      expectedNextInflow: { daysUntil: 0, typicalGapDays: 4, overdue: true, source: "history" },
    });
    assert.equal(r.planningHorizonDays, 4);
  });
});

import { buildSpendExplanation } from "../../app/spendExplanation";
import type { SafeToSpendBreakdown } from "../../engine/safeToSpend";

describe("'How is this worked out?' sheet", () => {
  const base: SafeToSpendBreakdown = {
    confirmedCashPaise: 30000, billsPaise: 0, debtKeptPaise: 0, debtNotDueYetPaise: 0, goalSavedPaise: 0, goalDaysPaise: 0,
    bufferPaise: 0, leftToSpendPaise: 30000, planningDays: 6, horizonSource: "rhythm", rhythmSource: "history", usedMonthPace: false,
    slowDaysPaise: 0, slowDaysCount: 0, slowDayReasons: [],
  };

  it("lists what you have, what is kept and what is left, skipping empty parts", () => {
    const e = buildSpendExplanation({
      breakdown: { ...base, billsPaise: 5000, goalSavedPaise: 2000, goalDaysPaise: 1000, leftToSpendPaise: 22000 },
      dailyAllowancePaise: 3666, usualDailyPaise: null, usualFrom: null,
    });
    assert.deepEqual(e.rows.map((r) => [r.kind, r.amountPaise]), [["start", 30000], ["minus", 5000], ["minus", 3000], ["total", 22000]]);
    assert.match(e.daysLine, /usually comes again in about 6 days/);
    assert.match(e.daysLine, /not counted until it arrives/);
    assert.equal(e.usualLine, null);
  });

  it("compares with usual spending and says how long the money lasts", () => {
    const e = buildSpendExplanation({ breakdown: base, dailyAllowancePaise: 5000, usualDailyPaise: 9000, usualFrom: "learned" });
    assert.match(e.usualLine ?? "", /From your entries, you usually spend about ₹90 a day/);
    assert.match(e.usualLine ?? "", /lasts 3 days/);
    const ok = buildSpendExplanation({ breakdown: base, dailyAllowancePaise: 5000, usualDailyPaise: 4000, usualFrom: "stated" });
    assert.match(ok.usualLine ?? "", /You said you spend about ₹40 a day\. You are covered/);
  });

  it("explains unknown dates and debt not due yet", () => {
    const e = buildSpendExplanation({
      breakdown: { ...base, horizonSource: "fallback", rhythmSource: null, usedMonthPace: true, debtNotDueYetPaise: 50000 },
      dailyAllowancePaise: 1363, usualDailyPaise: null, usualFrom: null,
    });
    assert.match(e.daysLine, /spreads this over the rest of the month/);
    assert.match(e.debtLaterLine ?? "", /₹500 that is not due yet/);
  });
});
