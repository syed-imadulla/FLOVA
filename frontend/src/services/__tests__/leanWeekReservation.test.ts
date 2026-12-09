import test from "node:test";
import assert from "node:assert/strict";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { computeLeanWeekReservedPaise } from "../../stability/weekPattern";
import type { RunwayInput, WishGoal } from "../../types/contracts";

function makeLeanGoal(savedAmount: string, status: WishGoal["status"] = "active"): WishGoal {
  return {
    id: "goal-lean-1",
    user_id: "u1",
    title: "Slow-week money",
    target_amount: "2100.00",
    saved_amount: savedAmount,
    target_date: null,
    category: "lean_week",
    icon: null,
    status,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };
}

function makeSchoolGoal(savedAmount: string): WishGoal {
  return {
    ...makeLeanGoal(savedAmount, "active"),
    id: "goal-school-1",
    title: "Kids' school fees",
    category: "kids_fees",
  };
}

const baseInput: RunwayInput = {
  profile: {
    workProfile: "service",
    payoutPattern: "variable",
    dailyLivingEstimate: 20000,
    dailyWorkEstimate: 10000,
    incomeVariability: "variable",
    handlesCod: false,
  },
  latestCheckin: {
    cash: 300000,
    bank: 200000,
    notMine: 0,
    checkedAt: "2026-12-09T09:00:00Z",
  },
  transactionsSinceCheckin: [],
  payouts: [],
  commitments: [],
  peerDebts: [],
};

test("computeLeanWeekReservedPaise sums only active lean_week goals", () => {
  const goals: WishGoal[] = [
    makeLeanGoal("1400.00", "active"),
    makeSchoolGoal("5000.00"),
    { ...makeLeanGoal("900.00", "paused"), id: "goal-lean-paused" },
  ];
  assert.equal(computeLeanWeekReservedPaise(goals), 140000);
});

test("Keep ₹1,400 lowers safe-to-spend by ₹1,400 and Use ₹800 raises it by ₹800", () => {
  const before = composeFinancialIntelligence({
    runwayInput: baseInput,
    wishGoals: [],
    explicitReservedGoalsPaise: computeLeanWeekReservedPaise([]),
    todayISO: "2026-12-09",
    horizonDays: 7,
  });

  const afterKeep = composeFinancialIntelligence({
    runwayInput: baseInput,
    wishGoals: [makeLeanGoal("1400.00")],
    explicitReservedGoalsPaise: computeLeanWeekReservedPaise([makeLeanGoal("1400.00")]),
    todayISO: "2026-12-09",
    horizonDays: 7,
  });

  const afterUse = composeFinancialIntelligence({
    runwayInput: baseInput,
    wishGoals: [makeLeanGoal("600.00")],
    explicitReservedGoalsPaise: computeLeanWeekReservedPaise([makeLeanGoal("600.00")]),
    todayISO: "2026-12-09",
    horizonDays: 7,
  });

  assert.ok(before.safeToSpendThisWeekPaise !== null);
  assert.ok(afterKeep.safeToSpendThisWeekPaise !== null);
  assert.ok(afterUse.safeToSpendThisWeekPaise !== null);

  assert.equal(before.safeToSpendThisWeekPaise - afterKeep.safeToSpendThisWeekPaise, 140000);
  assert.equal(afterUse.safeToSpendThisWeekPaise - afterKeep.safeToSpendThisWeekPaise, 80000);
});
