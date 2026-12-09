import test from "node:test";
import assert from "node:assert/strict";
import { analyzeWeekPattern, sumKeptThisWeekPaise, type StabilityTx } from "../../stability/weekPattern";
import type { WishGoal } from "../../types/contracts";

function makeIncome(
  date: string,
  amountRupees: string,
  overrides: Partial<StabilityTx> = {}
): StabilityTx {
  return {
    type: "income",
    amount: amountRupees,
    ownership: "mine",
    inflow_category: "earned",
    transaction_date: date,
    ...overrides,
  };
}

// Reference today: Wednesday 2026-12-09 (this week started Monday 2026-12-07)
const TODAY = "2026-12-09";

test("weekPattern: learning state when fewer than 3 completed weeks have data", () => {
  const txs = [
    makeIncome("2026-11-30", "3000.00"), // W-1 (Nov 30..Dec 6)
    makeIncome("2026-11-23", "2500.00"), // W-2 (Nov 23..Nov 29)
    makeIncome("2026-12-08", "9000.00"), // current week (ignored for completed count)
  ];
  const res = analyzeWeekPattern({
    transactions: txs,
    todayISO: TODAY,
    dailyEssentialCostPaise: 30000,
    safeToSpendThisWeekPaise: 500000,
    shortfallBeforeNextIncomePaise: 0,
    slowWeekPotBalancePaise: 0,
  });

  assert.equal(res.status, "learning");
  assert.equal(res.goodWeek, false);
  assert.equal(res.suggestedKeepPaise, 0);
  assert.equal(res.thisWeekEarnedPaise, 900000);
});

test("weekPattern: median with odd and even completed week counts", () => {
  // Odd: 3 completed weeks -> [2000, 3000, 8000] -> median 3000
  const oddTxs = [
    makeIncome("2026-11-30", "8000.00"),
    makeIncome("2026-11-23", "2000.00"),
    makeIncome("2026-11-16", "3000.00"),
  ];
  const oddRes = analyzeWeekPattern({
    transactions: oddTxs,
    todayISO: TODAY,
    dailyEssentialCostPaise: 30000,
    safeToSpendThisWeekPaise: 500000,
    shortfallBeforeNextIncomePaise: 0,
    slowWeekPotBalancePaise: 0,
  });
  assert.equal(oddRes.status, "ready");
  assert.equal(oddRes.normalWeekPaise, 300000);

  // Even: 4 completed weeks -> [2000, 3000, 4000, 8000] -> median (3000+4000)/2 = 3500
  const evenTxs = [...oddTxs, makeIncome("2026-11-09", "4000.00")];
  const evenRes = analyzeWeekPattern({
    transactions: evenTxs,
    todayISO: TODAY,
    dailyEssentialCostPaise: 30000,
    safeToSpendThisWeekPaise: 500000,
    shortfallBeforeNextIncomePaise: 0,
    slowWeekPotBalancePaise: 0,
  });
  assert.equal(evenRes.normalWeekPaise, 350000);
});

test("weekPattern: IST week boundary (Sunday 23:30 vs Monday 00:10)", () => {
  // 2026-12-06 is Sunday (last day of previous completed week)
  // 2026-12-07 is Monday (first day of current week)
  const prevTZ = process.env.TZ;
  process.env.TZ = "Asia/Kolkata";
  try {
    const txs = [
      makeIncome("2026-11-16", "2000.00"),
      makeIncome("2026-11-23", "2000.00"),
      makeIncome("2026-12-06T23:30:00+05:30", "2000.00"),
      makeIncome("2026-12-07T00:10:00+05:30", "4500.00"),
    ];
    const res = analyzeWeekPattern({
      transactions: txs,
      todayISO: TODAY,
      dailyEssentialCostPaise: 30000,
      safeToSpendThisWeekPaise: 500000,
      shortfallBeforeNextIncomePaise: 0,
      slowWeekPotBalancePaise: 0,
    });
    assert.equal(res.completedWeekTotalsPaise[7], 200000);
    assert.equal(res.thisWeekEarnedPaise, 450000);
  } finally {
    if (prevTZ === undefined) delete process.env.TZ;
    else process.env.TZ = prevTZ;
  }
});

test("weekPattern: excludes not_mine, borrowed, repaid, transfers, and check-ins", () => {
  const txs: StabilityTx[] = [
    makeIncome("2026-11-16", "2000.00"),
    makeIncome("2026-11-23", "2000.00"),
    makeIncome("2026-11-30", "2000.00"),
    makeIncome("2026-12-08", "1000.00", { ownership: "not_mine" }),
    makeIncome("2026-12-08", "1500.00", { inflow_category: "family_support" }),
    makeIncome("2026-12-08", "500.00", { inflow_category: "gift" }),
    makeIncome("2026-12-08", "800.00", { inflow_category: "pocket_money" }),
    makeIncome("2026-12-08", "1200.00", { kind: "checkin" }),
    makeIncome("2026-12-08", "600.00"), // only earned income counted
  ];
  const res = analyzeWeekPattern({
    transactions: txs,
    todayISO: TODAY,
    dailyEssentialCostPaise: 30000,
    safeToSpendThisWeekPaise: 500000,
    shortfallBeforeNextIncomePaise: 0,
    slowWeekPotBalancePaise: 0,
  });
  assert.equal(res.thisWeekEarnedPaise, 60000);
});

test("weekPattern: good week rounding to ₹50, cap by safe-to-spend, and ₹100 minimum", () => {
  const baseWeeks = [
    makeIncome("2026-11-16", "3000.00"),
    makeIncome("2026-11-23", "3000.00"),
    makeIncome("2026-11-30", "3000.00"),
  ];

  // Extra = ₹5,890 - ₹3,000 = ₹2,890 -> 50% = ₹1,445 -> rounded DOWN to ₹50 = ₹1,400
  const goodRes = analyzeWeekPattern({
    transactions: [...baseWeeks, makeIncome("2026-12-08", "5890.00")],
    todayISO: TODAY,
    dailyEssentialCostPaise: 30000,
    safeToSpendThisWeekPaise: 500000,
    shortfallBeforeNextIncomePaise: 0,
    slowWeekPotBalancePaise: 0,
  });
  assert.equal(goodRes.goodWeek, true);
  assert.equal(goodRes.suggestedKeepPaise, 140000);

  // Capped by safeToSpendThisWeekPaise = ₹600
  const cappedRes = analyzeWeekPattern({
    transactions: [...baseWeeks, makeIncome("2026-12-08", "5890.00")],
    todayISO: TODAY,
    dailyEssentialCostPaise: 30000,
    safeToSpendThisWeekPaise: 60000,
    shortfallBeforeNextIncomePaise: 0,
    slowWeekPotBalancePaise: 0,
  });
  assert.equal(cappedRes.goodWeek, true);
  assert.equal(cappedRes.suggestedKeepPaise, 60000);

  // Capped below ₹100 minimum -> goodWeek = false, suggestedKeepPaise = 0
  const minRes = analyzeWeekPattern({
    transactions: [...baseWeeks, makeIncome("2026-12-08", "5890.00")],
    todayISO: TODAY,
    dailyEssentialCostPaise: 30000,
    safeToSpendThisWeekPaise: 9000, // ₹90
    shortfallBeforeNextIncomePaise: 0,
    slowWeekPotBalancePaise: 0,
  });
  assert.equal(minRes.goodWeek, false);
  assert.equal(minRes.suggestedKeepPaise, 0);
});

test("weekPattern: lean week rounds shortfall up to ₹50, caps at pot, and skips when pot is 0", () => {
  const baseWeeks = [
    makeIncome("2026-11-16", "3000.00"),
    makeIncome("2026-11-23", "3000.00"),
    makeIncome("2026-11-30", "3000.00"),
  ];

  // Shortfall ₹760 -> rounded UP to ₹50 = ₹800; pot = ₹2,400 -> use ₹800
  const leanRes = analyzeWeekPattern({
    transactions: baseWeeks,
    todayISO: TODAY,
    dailyEssentialCostPaise: 40000,
    safeToSpendThisWeekPaise: 0,
    shortfallBeforeNextIncomePaise: 76000,
    slowWeekPotBalancePaise: 240000,
  });
  assert.equal(leanRes.leanWeek, true);
  assert.equal(leanRes.suggestedUsePaise, 80000);
  assert.equal(leanRes.coverDays, 6);
  assert.equal(leanRes.targetPaise, 280000);

  // Pot is 0 -> leanWeek is false (no card)
  const emptyPotRes = analyzeWeekPattern({
    transactions: baseWeeks,
    todayISO: TODAY,
    dailyEssentialCostPaise: 40000,
    safeToSpendThisWeekPaise: 0,
    shortfallBeforeNextIncomePaise: 76000,
    slowWeekPotBalancePaise: 0,
  });
  assert.equal(emptyPotRes.leanWeek, false);
  assert.equal(emptyPotRes.suggestedUsePaise, 0);
});

test("weekPattern: coverDays is 0 when daily essential cost is 0", () => {
  const res = analyzeWeekPattern({
    transactions: [],
    todayISO: TODAY,
    dailyEssentialCostPaise: 0,
    safeToSpendThisWeekPaise: 0,
    shortfallBeforeNextIncomePaise: 0,
    slowWeekPotBalancePaise: 200000,
  });
  assert.equal(res.coverDays, 0);
  assert.equal(res.weeklyEssentialsPaise, 0);
});

test("weekPattern: keptThisWeekPaise prevents repeat good-week offer and ignores last week's contributions", () => {
  const baseWeeks = [
    makeIncome("2026-11-16", "3000.00"),
    makeIncome("2026-11-23", "3000.00"),
    makeIncome("2026-11-30", "3000.00"),
  ];
  const goalWithContribs: WishGoal = {
    id: "g1",
    user_id: "u1",
    title: "Slow-week money",
    target_amount: "2100.00",
    saved_amount: "2400.00",
    target_date: null,
    category: "lean_week",
    icon: null,
    status: "completed",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-12-08T00:00:00Z",
    contributions: [
      { id: "c-old", goal_id: "g1", user_id: "u1", amount: "1000.00", contributed_at: "2026-12-06", notes: null, created_at: "2026-12-06T12:00:00Z" }, // last Sunday
      { id: "c-this", goal_id: "g1", user_id: "u1", amount: "1400.00", contributed_at: "2026-12-08", notes: null, created_at: "2026-12-08T12:00:00Z" }, // this Tuesday
    ],
  };

  // (d) Only this week's contribution (₹1,400) counts; last Sunday's (₹1,000) is excluded
  const keptThisWeek = sumKeptThisWeekPaise([goalWithContribs], TODAY);
  assert.equal(keptThisWeek, 140000);

  // (a) Extra ₹2,800, kept ₹0 -> suggest ₹1,400
  const aRes = analyzeWeekPattern({
    transactions: [...baseWeeks, makeIncome("2026-12-08", "5800.00")],
    todayISO: TODAY,
    dailyEssentialCostPaise: 30000,
    safeToSpendThisWeekPaise: 500000,
    shortfallBeforeNextIncomePaise: 0,
    slowWeekPotBalancePaise: 0,
    keptThisWeekPaise: 0,
  });
  assert.equal(aRes.goodWeek, true);
  assert.equal(aRes.suggestedKeepPaise, 140000);

  // (b) Extra ₹2,800, kept ₹1,400 -> no good-week card
  const bRes = analyzeWeekPattern({
    transactions: [...baseWeeks, makeIncome("2026-12-08", "5800.00")],
    todayISO: TODAY,
    dailyEssentialCostPaise: 30000,
    safeToSpendThisWeekPaise: 500000,
    shortfallBeforeNextIncomePaise: 0,
    slowWeekPotBalancePaise: 140000,
    keptThisWeekPaise: keptThisWeek,
  });
  assert.equal(bRes.goodWeek, false);
  assert.equal(bRes.suggestedKeepPaise, 0);

  // (c) Extra grows to ₹4,000 (earned ₹7,000), kept ₹1,400 -> suggest ₹600
  const cRes = analyzeWeekPattern({
    transactions: [...baseWeeks, makeIncome("2026-12-08", "7000.00")],
    todayISO: TODAY,
    dailyEssentialCostPaise: 30000,
    safeToSpendThisWeekPaise: 500000,
    shortfallBeforeNextIncomePaise: 0,
    slowWeekPotBalancePaise: 140000,
    keptThisWeekPaise: keptThisWeek,
  });
  assert.equal(cRes.goodWeek, true);
  assert.equal(cRes.suggestedKeepPaise, 60000);
});
