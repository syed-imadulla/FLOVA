import { assertStrictEqual, describe, it } from "./testUtils";
import { analyzeMoneyFlowIntelligence } from "../moneyFlowIntelligence";
import type { RunwayInput, Transaction } from "../../types/contracts";

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id ?? "tx-" + Math.random().toString(36).slice(2, 8),
    user_id: "u1",
    type: overrides.type ?? "income",
    amount: overrides.amount ?? "100.00",
    category: overrides.category ?? "delivery_earnings",
    description: null,
    expense_type: overrides.expense_type ?? null,
    inflow_category: overrides.inflow_category !== undefined ? overrides.inflow_category : "earned",
    payment_method: overrides.payment_method ?? "bank",
    receipt_path: null,
    ownership: overrides.ownership ?? "mine",
    payout_id: null,
    transaction_date: overrides.transaction_date ?? "2026-11-20",
    source: "manual",
    created_at: "2026-11-20T10:00:00Z",
    updated_at: "2026-11-20T10:00:00Z",
    ...overrides,
  };
}

const baseRunwayInput: RunwayInput = {
  profile: {
    workProfile: "delivery",
    payoutPattern: "weekly",
    dailyLivingEstimate: 20000,
    dailyWorkEstimate: 10000,
    safeRunwayBuffer: 50000,
  },
  latestCheckin: { cash: 100000, bank: 300000, notMine: 0, checkedAt: "2026-11-20T08:00:00Z" },
  transactionsSinceCheckin: [],
  payouts: [],
  commitments: [{ id: "c1", title: "Room Rent", amount: 300000, dueDate: "2026-11-24", kind: "bill" }],
  peerDebts: [
    {
      id: "d1",
      personId: "p1",
      direction: "you_owe",
      totalAmountPaise: 150000,
      remainingAmountPaise: 100000,
      status: "partially_settled",
      dueDate: "2026-11-23",
      createdAt: "2026-11-18T10:00:00Z",
    },
    {
      id: "d2",
      personId: "p2",
      direction: "you_owe",
      totalAmountPaise: 50000,
      remainingAmountPaise: 50000,
      status: "active",
      dueDate: "2026-11-26",
      createdAt: "2026-11-19T10:00:00Z",
    },
    {
      id: "d3",
      personId: "p3",
      direction: "they_owe",
      totalAmountPaise: 80000,
      remainingAmountPaise: 80000,
      status: "active",
      dueDate: "2026-11-29",
      createdAt: "2026-11-17T10:00:00Z",
    },
  ],
  debtSettlements: [
    { id: "s1", debtId: "d1", direction: "repayment_out", amountPaise: 50000, settledAt: "2026-11-19T12:00:00Z", createdAt: "2026-11-19T12:00:00Z" },
  ],
};

describe("Phase 3: Money Flow Intelligence", () => {
  it("1. separates gross earnings, platform fees, work costs, net earnings, non-earned inflows, debt principal, and interest", () => {
    const txs: Transaction[] = [
      makeTx({ id: "i1", amount: "1000.00", transaction_date: "2026-11-18" }),
      makeTx({ id: "i2", amount: "800.00", transaction_date: "2026-11-19" }),
      makeTx({ id: "i3", amount: "1200.00", transaction_date: "2026-11-20" }),
      makeTx({ id: "g1", amount: "500.00", inflow_category: "family_support", category: "other", transaction_date: "2026-11-19" }),
      makeTx({ id: "w1", type: "expense", amount: "450.00", expense_type: "work", category: "fuel", transaction_date: "2026-11-19" }),
      makeTx({ id: "w2", type: "expense", amount: "300.00", expense_type: "work", category: "platform_fee", transaction_date: "2026-11-20" }),
      makeTx({ id: "int1", type: "expense", amount: "100.00", expense_type: "living", category: "interest", transaction_date: "2026-11-20" }),
      makeTx({ id: "cod1", type: "income", amount: "900.00", ownership: "not_mine", inflow_category: null, category: "cod_collection" }),
    ];

    const report = analyzeMoneyFlowIntelligence({
      transactions: txs,
      runwayInput: baseRunwayInput,
      todayISO: "2026-11-20",
    });

    assertStrictEqual(report.flow.grossEarnedPaise, 300000);
    assertStrictEqual(report.flow.workExpensePaise, 75000);
    assertStrictEqual(report.flow.platformFeePaise, 30000);
    assertStrictEqual(report.flow.netEarningsPaise, 225000);
    assertStrictEqual(report.flow.nonEarnedInflowPaise, 50000);
    assertStrictEqual(report.flow.interestPaidPaise, 10000);
    assertStrictEqual(report.debtPressure.principalRepaidPaise, 50000);
    assertStrictEqual(report.debtPressure.outstandingLiabilityPaise, 150000);
    assertStrictEqual(report.debtPressure.receivablesPaise, 80000);
    assertStrictEqual(report.debtPressure.repeatedBorrowingCount, 2);
    assertStrictEqual(report.earnings.workCostRatioPercent, 25);
    assertStrictEqual(report.story.hasSufficientData, true);
    assertStrictEqual(report.suggestions.length >= 1 && report.suggestions.length <= 3, true);
  });

  it("2. detects frequent small expenses informationally and protects essential categories from cut suggestions", () => {
    const txs: Transaction[] = [
      // 4 small medical expenses (essential) + large medical spike vs prior week
      makeTx({ id: "m1", type: "expense", amount: "150.00", expense_type: "living", category: "medical", transaction_date: "2026-11-18" }),
      makeTx({ id: "m2", type: "expense", amount: "120.00", expense_type: "living", category: "medical", transaction_date: "2026-11-19" }),
      makeTx({ id: "m3", type: "expense", amount: "180.00", expense_type: "living", category: "medical", transaction_date: "2026-11-20" }),
      makeTx({ id: "m0", type: "expense", amount: "350.00", expense_type: "living", category: "medical", transaction_date: "2026-11-10" }),
      // 3 small food expenses
      makeTx({ id: "f1", type: "expense", amount: "80.00", expense_type: "living", category: "food", transaction_date: "2026-11-18" }),
      makeTx({ id: "f2", type: "expense", amount: "90.00", expense_type: "living", category: "food", transaction_date: "2026-11-19" }),
      makeTx({ id: "f3", type: "expense", amount: "100.00", expense_type: "living", category: "food", transaction_date: "2026-11-20" }),
    ];

    const report = analyzeMoneyFlowIntelligence({
      transactions: txs,
      runwayInput: null,
      todayISO: "2026-11-20",
    });

    assertStrictEqual(report.frequentSmallExpenses.length, 2);
    assertStrictEqual(report.frequentSmallExpenses[0].isProtectedEssential, true);
    // Protected essential categories must NEVER trigger "review-flexible-surge" cut suggestion
    const hasEssentialCutSuggestion = report.suggestions.some((s) => s.id === "review-flexible-surge");
    assertStrictEqual(hasEssentialCutSuggestion, false);
  });

  it("3. handles insufficient history safely without inventing period-over-period comparisons", () => {
    const report = analyzeMoneyFlowIntelligence({
      transactions: [makeTx({ id: "only-1", amount: "500.00", transaction_date: "2026-11-20" })],
      runwayInput: null,
      todayISO: "2026-11-20",
    });

    assertStrictEqual(report.earnings.isIncompleteHistory, true);
    assertStrictEqual(report.earnings.earningsChangePercent, null);
    assertStrictEqual(report.earnings.bestEarningDay, null);
    assertStrictEqual(report.earnings.weakestEarningDay, null);
    assertStrictEqual(report.story.hasSufficientData, false);
  });

  it("4. surfaces isPartialHistory when history is truncated", () => {
    const report = analyzeMoneyFlowIntelligence({
      transactions: [makeTx({ id: "t1", amount: "500.00", transaction_date: "2026-11-20" })],
      runwayInput: null,
      todayISO: "2026-11-20",
      isPartialHistory: true,
    });
    assertStrictEqual(report.isPartialHistory, true);
  });
});
