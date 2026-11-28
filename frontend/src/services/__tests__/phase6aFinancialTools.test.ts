import test from "node:test";
import assert from "node:assert/strict";
import {
  executeFinancialTool,
  FINANCIAL_TOOL_NAMES,
  type CommitmentsStatusToolData,
  type DebtOverviewToolData,
  type MoneyFlowToolData,
  type RunwayOutlookToolData,
  type SafeToSpendToolData,
  type WhatIfScenarioToolData,
  type WishStatusToolData,
} from "../../ai/financialTools";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { simulateScenario } from "../../engine";
import type { RunwayInput, Transaction, WishGoal } from "../../types/contracts";

const TODAY = "2026-11-28";

function buildFixture() {
  const runwayInput: RunwayInput = {
    profile: {
      workProfile: "delivery",
      dailyLivingEstimate: 30000, // ₹300/day
      dailyWorkEstimate: 15000,   // ₹150/day
      safeRunwayBuffer: 100000,   // ₹1,000 cushion
      payoutPattern: "weekly",
      handlesCod: true,
    },
    latestCheckin: {
      cash: 200000,   // ₹2,000
      bank: 500000,   // ₹5,000
      notMine: 50000, // ₹500 COD held for others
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
      {
        id: "com-1",
        title: "Room Rent",
        amount: 200000, // ₹2,000
        dueDate: "2026-11-29",
        kind: "bill",
      },
    ],
    peerDebts: [
      {
        id: "pd-1",
        personId: "p-1",
        direction: "you_owe",
        totalAmountPaise: 100000, // ₹1,000 liability
        remainingAmountPaise: 100000,
        status: "active",
        dueDate: null,
        createdAt: "2026-11-20T10:00:00Z",
      },
      {
        id: "pd-2",
        personId: "p-2",
        direction: "they_owe",
        totalAmountPaise: 80000, // ₹800 receivable (must NOT count as cash)
        remainingAmountPaise: 80000,
        status: "active",
        dueDate: null,
        createdAt: "2026-11-21T10:00:00Z",
      },
    ],
    groupSplits: [],
    groupSettlements: [],
  };

  const monthTransactions: Transaction[] = [
    {
      id: "tx-1",
      user_id: "user-1",
      type: "income",
      amount: "1200.00",
      category: "delivery_earnings",
      description: "Deliveries",
      expense_type: null,
      inflow_category: "earned",
      payment_method: "upi",
      ownership: "mine",
      transaction_date: "2026-11-27",
      payout_id: null,
      receipt_path: null,
      source: "manual",
      created_at: "2026-11-27T10:00:00Z",
      updated_at: "2026-11-27T10:00:00Z",
    },
    {
      id: "tx-2",
      user_id: "user-1",
      type: "expense",
      amount: "250.00",
      category: "fuel",
      description: "Petrol",
      expense_type: "work",
      inflow_category: null,
      payment_method: "cash",
      ownership: "mine",
      transaction_date: "2026-11-27",
      payout_id: null,
      receipt_path: null,
      source: "manual",
      created_at: "2026-11-27T12:00:00Z",
      updated_at: "2026-11-27T12:00:00Z",
    },
  ];

  const wishGoals: WishGoal[] = [
    {
      id: "wg-1",
      user_id: "user-1",
      title: "Emergency Tyre Fund",
      category: "emergency",
      target_amount: "3000.00",
      saved_amount: "1000.00",
      target_date: "2026-12-31",
      status: "active",
      created_at: "2026-11-01T00:00:00Z",
      updated_at: "2026-11-20T00:00:00Z",
    },
  ];

  const snapshot = composeFinancialIntelligence({
    runwayInput,
    monthTransactions,
    wishGoals,
    explicitReservedGoalsPaise: 50000, // ₹500 explicitly reserved
    todayISO: TODAY,
  });

  return {
    userId: "user-1",
    snapshot,
    runwayInput,
    transactions: monthTransactions,
    todayISO: TODAY,
  };
}

test("All 7 allowlisted financial read tools execute and match authoritative engine values", () => {
  const ctx = buildFixture();
  assert.equal(FINANCIAL_TOOL_NAMES.length, 7);

  // 1. get_safe_to_spend
  const sts = executeFinancialTool("get_safe_to_spend", {}, ctx);
  assert.equal(sts.ok, true);
  if (sts.ok) {
    const d = sts.data as SafeToSpendToolData;
    assert.equal(sts.unit, "paise");
    assert.equal(sts.readOnly, true);
    assert.equal(d.confirmedCashPaise, ctx.snapshot.confirmedCashPaise);
    assert.equal(d.safeToSpendPaise, ctx.snapshot.safeToSpendPaise);
    assert.equal(d.sustainableCapitalPaise, ctx.snapshot.sustainableCapitalPaise);
  }

  // 2. get_runway_outlook (keeps expected payouts separate from confirmed cash)
  const runway = executeFinancialTool("get_runway_outlook", { horizonDays: 7 }, ctx);
  assert.equal(runway.ok, true);
  if (runway.ok) {
    const d = runway.data as RunwayOutlookToolData;
    assert.equal(d.confirmedBalancePaise, ctx.snapshot.runway.confirmedBalancePaise);
    assert.equal(d.expectedPayoutsPaise, 180000);
    assert.equal(d.expectedPayoutsCount, 1);
  }

  // 3. get_money_flow_summary
  const flow = executeFinancialTool("get_money_flow_summary", undefined, ctx);
  assert.equal(flow.ok, true);
  if (flow.ok) {
    const d = flow.data as MoneyFlowToolData;
    assert.equal(d.earnedIncomePaise, 120000);
    assert.equal(d.workExpensesPaise, 25000);
    assert.equal(d.transactionCount, 2);
  }

  // 4. get_commitments_status
  const com = executeFinancialTool("get_commitments_status", {}, ctx);
  assert.equal(com.ok, true);
  if (com.ok) {
    const d = com.data as CommitmentsStatusToolData;
    assert.equal(d.upcomingCount, 1);
    assert.equal(d.upcomingTotalPaise, 200000);
    assert.equal(d.overdueCount, 0);
  }

  // 5. get_debt_overview (receivables separated from liabilities & cash)
  const debt = executeFinancialTool("get_debt_overview", {}, ctx);
  assert.equal(debt.ok, true);
  if (debt.ok) {
    const d = debt.data as DebtOverviewToolData;
    assert.equal(d.youOweTotalPaise, 100000);
    assert.equal(d.owedToYouTotalPaise, 80000);
  }

  // 6. get_wish_status (progress vs explicit reservation preserved)
  const wish = executeFinancialTool("get_wish_status", {}, ctx);
  assert.equal(wish.ok, true);
  if (wish.ok) {
    const d = wish.data as WishStatusToolData;
    assert.equal(d.activeCount, 1);
    assert.equal(d.totalSavedPaise, 100000);
    assert.equal(d.totalTargetPaise, 300000);
    assert.equal(d.goals[0].title, "Emergency Tyre Fund");
  }

  // 7. run_what_if_scenario (matches simulateScenario exactly)
  const simRes = executeFinancialTool("run_what_if_scenario", { oneTimeExpensePaise: 100000 }, ctx);
  const directSim = simulateScenario(ctx.runwayInput, { oneTimeExpensePaise: 100000, todayISO: TODAY });
  assert.equal(simRes.ok, true);
  if (simRes.ok) {
    const d = simRes.data as WhatIfScenarioToolData;
    assert.equal(d.isHypothetical, true);
    assert.equal(d.deltaClosingBalancePaise, directSim.deltaClosingBalancePaise);
    assert.equal(d.simulatedClosingBalancePaise, directSim.simulated.closingBalancePaise);
  }
});

test("Rejects unknown tools, malformed arguments, and unauthenticated contexts", () => {
  const ctx = buildFixture();

  const unknown = executeFinancialTool("delete_all_transactions", {}, ctx);
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert.equal(unknown.errorCode, "UNKNOWN_TOOL");

  const badHorizon = executeFinancialTool("get_runway_outlook", { horizonDays: 99 }, ctx);
  assert.equal(badHorizon.ok, false);
  if (!badHorizon.ok) assert.equal(badHorizon.errorCode, "INVALID_ARGUMENTS");

  const emptyScenario = executeFinancialTool("run_what_if_scenario", {}, ctx);
  assert.equal(emptyScenario.ok, false);
  if (!emptyScenario.ok) assert.equal(emptyScenario.errorCode, "INVALID_ARGUMENTS");

  const negExpense = executeFinancialTool("run_what_if_scenario", { oneTimeExpensePaise: -500 }, ctx);
  assert.equal(negExpense.ok, false);
  if (!negExpense.ok) assert.equal(negExpense.errorCode, "INVALID_ARGUMENTS");

  const unauth = executeFinancialTool("get_safe_to_spend", {}, { ...ctx, userId: null });
  assert.equal(unauth.ok, false);
  if (!unauth.ok) assert.equal(unauth.errorCode, "UNAUTHENTICATED");
});

test("Missing/insufficient data never fabricates zero for unconfirmed balances", () => {
  const emptyCtx = {
    userId: "user-2",
    snapshot: null,
    runwayInput: null,
    transactions: [],
    todayISO: TODAY,
  };

  const sts = executeFinancialTool("get_safe_to_spend", {}, emptyCtx);
  assert.equal(sts.ok, true);
  if (sts.ok) {
    assert.equal(sts.status, "unavailable");
    const d = sts.data as SafeToSpendToolData;
    assert.strictEqual(d.confirmedCashPaise, null);
    assert.strictEqual(d.safeToSpendPaise, null);
  }

  const runway = executeFinancialTool("get_runway_outlook", {}, emptyCtx);
  assert.equal(runway.ok, true);
  if (runway.ok) {
    assert.equal(runway.status, "unavailable");
    const d = runway.data as RunwayOutlookToolData;
    assert.strictEqual(d.confirmedBalancePaise, null);
    assert.strictEqual(d.runwayDays, null);
  }

  const sim = executeFinancialTool("run_what_if_scenario", { payoutDelayDays: 3 }, emptyCtx);
  assert.equal(sim.ok, true);
  if (sim.ok) assert.equal(sim.status, "insufficient_data");
});

test("get_debt_overview classifies peer-only, group-only, combined, and unavailable receivable breakdowns", () => {
  const base = buildFixture();

  // 1. Peer-only receivables
  const peerOnly = executeFinancialTool("get_debt_overview", {}, base);
  assert.equal(peerOnly.ok, true);
  if (peerOnly.ok) {
    const d = peerOnly.data as DebtOverviewToolData;
    assert.equal(d.receivableBreakdownAvailable, true);
    assert.equal(d.peerReceivablePaise, 80000);
    assert.equal(d.groupReceivablePaise, 0);
    assert.equal(d.totalReceivablesPaise, 80000);
  }

  // 2. Group-only receivables
  const groupOnlyInput: RunwayInput = {
    ...base.runwayInput,
    peerDebts: [],
    groupSplits: [
      {
        id: "gs-1",
        groupExpenseId: "ge-1",
        isSelf: false,
        personId: "p-3",
        direction: "they_owe",
        shareAmountPaise: 120000,
        remainingAmountPaise: 120000,
        status: "active",
        createdAt: "2026-11-28T09:00:00Z",
      },
    ],
    groupSettlements: [],
  };
  const groupOnly = executeFinancialTool("get_debt_overview", {}, {
    userId: "user-1",
    snapshot: null,
    runwayInput: groupOnlyInput,
    todayISO: TODAY,
  });
  assert.equal(groupOnly.ok, true);
  if (groupOnly.ok) {
    const d = groupOnly.data as DebtOverviewToolData;
    assert.equal(d.receivableBreakdownAvailable, true);
    assert.equal(d.peerReceivablePaise, 0);
    assert.equal(d.groupReceivablePaise, 120000);
    assert.equal(d.totalReceivablesPaise, 120000);
  }

  // 3. Combined peer + group receivables
  const combinedInput: RunwayInput = {
    ...base.runwayInput,
    groupSplits: groupOnlyInput.groupSplits,
    groupSettlements: [],
  };
  const combined = executeFinancialTool("get_debt_overview", {}, {
    userId: "user-1",
    snapshot: null,
    runwayInput: combinedInput,
    todayISO: TODAY,
  });
  assert.equal(combined.ok, true);
  if (combined.ok) {
    const d = combined.data as DebtOverviewToolData;
    assert.equal(d.receivableBreakdownAvailable, true);
    assert.equal(d.peerReceivablePaise, 80000);
    assert.equal(d.groupReceivablePaise, 120000);
    assert.equal(d.totalReceivablesPaise, 200000);
    assert.equal(d.youOweTotalPaise, 100000);
  }

  // 4. Snapshot-only without runwayInput: never fabricates peer vs group split
  const snapshotOnly = executeFinancialTool("get_debt_overview", {}, {
    userId: "user-1",
    snapshot: base.snapshot,
    runwayInput: null,
    todayISO: TODAY,
  });
  assert.equal(snapshotOnly.ok, true);
  if (snapshotOnly.ok) {
    const d = snapshotOnly.data as DebtOverviewToolData;
    assert.equal(d.receivableBreakdownAvailable, false);
    assert.strictEqual(d.peerReceivablePaise, null);
    assert.strictEqual(d.groupReceivablePaise, null);
    assert.equal(d.totalReceivablesPaise, 80000);
  }
});
