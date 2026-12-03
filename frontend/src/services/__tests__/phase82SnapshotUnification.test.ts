import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { executeFinancialTool } from "../../ai/financialTools";
import type { RunwayInput, Transaction } from "../../types/contracts";

const TODAY = "2026-12-01";

function makeRunwayInput(overrides: Partial<RunwayInput> = {}): RunwayInput {
  return {
    profile: {
      workProfile: "delivery",
      payoutPattern: "weekly",
      dailyLivingEstimate: 25000, // ₹250/day
      dailyWorkEstimate: 15000, // ₹150/day
      safeRunwayBuffer: 100000, // ₹1,000
      incomeVariability: "variable",
    },
    latestCheckin: {
      cash: 200000, // ₹2,000
      bank: 300000, // ₹3,000
      notMine: 0,
      checkedAt: `${TODAY}T08:00:00Z`,
    },
    transactionsSinceCheckin: [],
    payouts: [
      {
        id: "pay-1",
        kind: "platform_payout",
        expected: 120000, // ₹1,200 pending payout
        received: 0,
        expectedDate: "2026-12-03",
        status: "scheduled",
      },
    ],
    commitments: [
      { id: "c-1", title: "Rent", amount: 150000, dueDate: "2026-12-05", kind: "bill" },
    ],
    peerDebts: [],
    debtSettlements: [],
    groupSplits: [],
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction> & { id: string; type: "income" | "expense"; amount: string; transaction_date: string }): Transaction {
  return {
    user_id: "u1",
    category: overrides.type === "income" ? "delivery_earnings" : "fuel",
    description: null,
    expense_type: overrides.type === "expense" ? "work" : null,
    inflow_category: overrides.type === "income" ? "earned" : null,
    payment_method: "upi",
    ownership: "mine",
    payout_id: null,
    source: "manual",
    created_at: `${overrides.transaction_date}T10:00:00Z`,
    updated_at: `${overrides.transaction_date}T10:00:00Z`,
    ...overrides,
  };
}

describe("Phase 8.2: Unified FinancialIntelligenceSnapshot (Money Flow + Income Forecast)", () => {
  it("1. includes Money Flow Intelligence and Income Forecast with gross/net & work/personal separation", () => {
    const historyTransactions: Transaction[] = [
      makeTx({ id: "t1", type: "income", amount: "900.00", transaction_date: "2026-11-25" }),
      makeTx({ id: "t2", type: "income", amount: "1100.00", transaction_date: "2026-11-27" }),
      makeTx({ id: "t3", type: "income", amount: "1000.00", transaction_date: "2026-11-29" }),
      makeTx({ id: "t4", type: "expense", amount: "300.00", category: "fuel", expense_type: "work", transaction_date: "2026-11-29" }),
      makeTx({ id: "t5", type: "expense", amount: "200.00", category: "food", expense_type: "living", transaction_date: "2026-11-30" }),
      // Non-earned inflow (must stay separate from earned income)
      makeTx({ id: "t6", type: "income", amount: "500.00", category: "other", inflow_category: "family_support", transaction_date: "2026-11-30" }),
    ];

    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      monthTransactions: [],
      historyTransactions,
      todayISO: TODAY,
    });

    assert.equal(snap.status, "ready");
    assert.ok(snap.moneyFlow, "snapshot.moneyFlow should be populated");
    assert.ok(snap.incomeForecast, "snapshot.incomeForecast should be populated");

    // Gross vs net & work vs personal separation in integer paise
    assert.equal(snap.moneyFlow.earnings.grossEarnedPaise, 300000);
    assert.equal(snap.moneyFlow.earnings.workExpensePaise, 30000);
    assert.equal(snap.moneyFlow.earnings.netEarningsPaise, 270000);
    assert.equal(snap.moneyFlow.spending.livingPaise, 20000);
    assert.equal(snap.moneyFlow.spending.nonEarnedInflowPaise, 50000);

    // Income forecast distinguishes conservative and realistic estimates
    assert.equal(snap.incomeForecast.hasSufficientData, true);
    assert.ok(snap.incomeForecast.conservativePaise <= snap.incomeForecast.realisticPaise);

    // Confirmed cash (₹5,000) never includes pending payout (₹1,200)
    assert.equal(snap.confirmedCashPaise, 500000);
  });

  it("2. represents missing or insufficient historical data honestly without fabricating zero forecasts", () => {
    const unavailableSnap = composeFinancialIntelligence({
      runwayInput: null,
      historyTransactions: [],
      todayISO: TODAY,
    });
    assert.equal(unavailableSnap.status, "unavailable");
    assert.equal(unavailableSnap.moneyFlow, null);
    assert.equal(unavailableSnap.incomeForecast, null);

    // Fewer than 3 earned income entries -> hasSufficientData = false, confidence = insufficient
    const sparseSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      monthTransactions: [],
      historyTransactions: [
        makeTx({ id: "s1", type: "income", amount: "500.00", transaction_date: "2026-11-30" }),
      ],
      todayISO: TODAY,
    });
    assert.ok(sparseSnap.incomeForecast);
    assert.equal(sparseSnap.incomeForecast.hasSufficientData, false);
    assert.equal(sparseSnap.incomeForecast.confidence, "insufficient");
    assert.ok(sparseSnap.moneyFlow);
    assert.equal(sparseSnap.moneyFlow.earnings.isIncompleteHistory, true);
  });

  it("3. get_money_flow_summary reuses snapshot.moneyFlow when explicit transactions are omitted", () => {
    const historyTransactions: Transaction[] = [
      makeTx({ id: "m1", type: "income", amount: "800.00", transaction_date: "2026-11-26" }),
      makeTx({ id: "m2", type: "income", amount: "900.00", transaction_date: "2026-11-28" }),
      makeTx({ id: "m3", type: "income", amount: "1000.00", transaction_date: "2026-11-30" }),
    ];
    const runwayInput = makeRunwayInput();
    const snap = composeFinancialIntelligence({
      runwayInput,
      monthTransactions: [],
      historyTransactions,
      todayISO: TODAY,
    });

    const res = executeFinancialTool("get_money_flow_summary", {}, {
      userId: "u1",
      snapshot: snap,
      runwayInput,
      todayISO: TODAY,
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.status, "ready");
      assert.equal((res.data as { earnedIncomePaise: number }).earnedIncomePaise, 270000);
    }
  });
});
