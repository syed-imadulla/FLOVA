import test from "node:test";
import assert from "node:assert/strict";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { formatINR } from "../../lib/money";
import { resolveFinancialQuery } from "../voice";
import type { RunwayInput, WishGoal } from "../../types/contracts";

const TODAY = "2026-11-28";

function buildContext() {
  const runwayInput: RunwayInput = {
    profile: {
      workProfile: "delivery",
      dailyLivingEstimate: 30000,
      dailyWorkEstimate: 15000,
      safeRunwayBuffer: 100000,
      payoutPattern: "weekly",
      handlesCod: true,
    },
    latestCheckin: {
      cash: 200000,
      bank: 500000,
      notMine: 50000,
      checkedAt: "2026-11-28T08:00:00Z",
    },
    transactionsSinceCheckin: [],
    payouts: [
      {
        id: "pay-1",
        kind: "platform_payout",
        expected: 180000,
        received: 0,
        expectedDate: "2026-11-30",
        status: "scheduled",
      },
    ],
    commitments: [
      { id: "c-1", title: "Room Rent", amount: 200000, dueDate: "2026-11-29", kind: "bill" },
    ],
    peerDebts: [
      {
        id: "pd-1",
        personId: "p-1",
        direction: "you_owe",
        totalAmountPaise: 100000,
        remainingAmountPaise: 100000,
        status: "active",
        dueDate: null,
        createdAt: "2026-11-20T10:00:00Z",
      },
      {
        id: "pd-2",
        personId: "p-2",
        direction: "they_owe",
        totalAmountPaise: 80000,
        remainingAmountPaise: 80000,
        status: "active",
        dueDate: null,
        createdAt: "2026-11-21T10:00:00Z",
      },
    ],
    groupSplits: [],
    groupSettlements: [],
  };

  const wishGoals: WishGoal[] = [
    {
      id: "wg-1",
      user_id: "user-1",
      title: "Emergency Fund",
      category: "emergency",
      target_amount: "3000.00",
      saved_amount: "1000.00",
      target_date: "2026-12-31",
      status: "active",
      created_at: "2026-11-01T00:00:00Z",
      updated_at: "2026-11-20T00:00:00Z",
    },
  ];

  const snapshot = composeFinancialIntelligence({ runwayInput, wishGoals, todayISO: TODAY });
  return { runwayInput, snapshot };
}

test("Resolves all 4 expanded read intents with grounded deterministic numbers", () => {
  const { runwayInput, snapshot } = buildContext();

  // 1. safe_to_spend
  const sts = resolveFinancialQuery({ query_type: "safe_to_spend" }, runwayInput, snapshot.runway, snapshot, "user-1");
  assert.equal(sts.status, "CONFIRMED");
  assert(sts.answer.includes(formatINR(snapshot.safeToSpendPaise!)), "Must cite exact Safe-to-Spend INR");
  assert(sts.details.some((d) => d.includes("excludes expected payouts and receivables")));

  // 2. wish_status
  const wish = resolveFinancialQuery({ query_type: "wish_status" }, runwayInput, snapshot.runway, snapshot, "user-1");
  assert.equal(wish.status, "CONFIRMED");
  assert(wish.answer.includes("₹1,000") && wish.answer.includes("₹3,000"));
  assert(wish.details.some((d) => d.includes("does not move cash")));

  // 3. debt_overview
  const debt = resolveFinancialQuery({ query_type: "debt_overview" }, runwayInput, snapshot.runway, snapshot, "user-1");
  assert.equal(debt.status, "CONFIRMED");
  assert(debt.answer.includes("₹1,000") && debt.answer.includes("₹800"));
  assert(debt.details.some((d) => d.includes("never counted as available cash")));

  // 4. what_if
  const sim = resolveFinancialQuery(
    { query_type: "what_if", scenario_params: { one_time_expense_rupees: 1000 } },
    runwayInput,
    snapshot.runway,
    snapshot,
    "user-1"
  );
  assert.equal(sim.status, "CONFIRMED");
  assert(sim.answer.includes("Hypothetical scenario:"));
  assert(sim.details.some((d) => d.includes("Strictly hypothetical")));
});

test("Preserves existing intents and rejects malformed/missing scenario or insufficient data", () => {
  const { runwayInput, snapshot } = buildContext();

  // Existing intents still work
  const bal = resolveFinancialQuery({ query_type: "balance_check" }, runwayInput, snapshot.runway, snapshot, "user-1");
  assert.equal(bal.status, "CONFIRMED");
  const payout = resolveFinancialQuery({ query_type: "payout_check" }, runwayInput, snapshot.runway, snapshot, "user-1");
  assert.equal(payout.status, "CONFIRMED");

  // what_if with missing scenario_params asks instead of guessing
  const emptySim = resolveFinancialQuery({ query_type: "what_if", scenario_params: {} }, runwayInput, snapshot.runway, snapshot, "user-1");
  assert.equal(emptySim.status, "INSUFFICIENT_INFORMATION");

  // Invalid negative scenario param rejected by Phase 6A tool validator
  const negSim = resolveFinancialQuery(
    { query_type: "what_if", scenario_params: { one_time_expense_rupees: -500 } },
    runwayInput,
    snapshot.runway,
    snapshot,
    "user-1"
  );
  assert.equal(negSim.status, "INSUFFICIENT_INFORMATION");

  // Missing balance check-in returns INSUFFICIENT_INFORMATION (never 0)
  const noData = resolveFinancialQuery({ query_type: "safe_to_spend" }, null, null, null, "user-1");
  assert.equal(noData.status, "INSUFFICIENT_INFORMATION");
  assert(!noData.answer.includes("₹0"));
});
