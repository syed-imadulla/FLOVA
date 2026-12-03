import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAdvisorBriefing } from "../../app/financialAdvisor";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import type {
  DebtSettlementEngineItem,
  PeerDebtEngineItem,
  RunwayInput,
  Transaction,
  WishGoal,
} from "../../types/contracts";

const TODAY = "2026-12-01";

function makeRunwayInput(overrides: Partial<RunwayInput> = {}): RunwayInput {
  return {
    profile: {
      workProfile: "delivery",
      payoutPattern: "weekly",
      dailyLivingEstimate: 20000, // ₹200/day
      dailyWorkEstimate: 10000, // ₹100/day
      safeRunwayBuffer: 100000, // ₹1,000
      incomeVariability: "variable",
    },
    latestCheckin: {
      cash: 250000, // ₹2,500
      bank: 250000, // ₹2,500
      notMine: 0,
      checkedAt: `${TODAY}T08:00:00Z`,
    },
    transactionsSinceCheckin: [],
    payouts: [],
    commitments: [],
    peerDebts: [],
    debtSettlements: [],
    groupSplits: [],
    ...overrides,
  };
}

function makeTx(
  overrides: Partial<Transaction> & {
    id: string;
    type: "income" | "expense";
    amount: string;
    transaction_date: string;
  }
): Transaction {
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

function makeWishGoal(overrides: Partial<WishGoal> = {}): WishGoal {
  return {
    id: "w1",
    user_id: "u1",
    title: "Emergency phone repair",
    target_amount: "3000.00",
    saved_amount: "500.00",
    target_date: "2027-01-15",
    status: "active",
    created_at: "2026-11-01T10:00:00Z",
    updated_at: "2026-11-01T10:00:00Z",
    ...overrides,
  };
}

describe("Phase 8.3: Deterministic Financial Advisor & Next Best Action", () => {
  it("1. prioritizes immediate cash-shortfall protection over debt and savings (even with pending payouts)", () => {
    const runwayInput = makeRunwayInput({
      latestCheckin: { cash: 40000, bank: 10000, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹500
      payouts: [
        {
          id: "p1",
          kind: "platform_payout",
          expected: 500000, // ₹5,000 pending — MUST NOT prevent shortfall warning
          received: 0,
          expectedDate: "2026-12-06",
          status: "scheduled",
        },
      ],
      commitments: [
        { id: "c1", title: "Electricity", amount: 80000, dueDate: "2026-12-03", kind: "bill" },
      ],
      peerDebts: [
        {
          id: "d1",
          personId: "p-1",
          personName: "Raju",
          direction: "you_owe",
          totalAmountPaise: 100000,
          remainingAmountPaise: 100000,
          status: "active",
          dueDate: "2026-12-02",
          createdAt: "2026-11-20T10:00:00Z",
        },
      ],
    });

    const snap = composeFinancialIntelligence({
      runwayInput,
      wishGoals: [makeWishGoal()],
      historyTransactions: [],
      todayISO: TODAY,
    });

    assert.equal(snap.advisorBriefing.priorityCategory, "shortfall_protection");
    assert.equal(snap.advisorBriefing.riskLevel, "high");
    assert.equal(snap.advisorBriefing.overallStatus, "attention");
    assert.ok(snap.advisorBriefing.supportingFacts.some((f) => f.includes("Pending payouts")));
  });

  it("2. protects essential needs before discretionary WISH savings when safe-to-spend is 0", () => {
    const runwayInput = makeRunwayInput({
      latestCheckin: { cash: 0, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
    });
    const snap = composeFinancialIntelligence({
      runwayInput,
      wishGoals: [makeWishGoal()],
      historyTransactions: [],
      todayISO: TODAY,
    });

    assert.notEqual(snap.advisorBriefing.priorityCategory, "flexible_savings");
    assert.equal(snap.advisorBriefing.priorityCategory, "shortfall_protection");
  });

  it("3. prioritizes imminent commitments within 7 days when no shortfall exists", () => {
    const runwayInput = makeRunwayInput({
      latestCheckin: { cash: 500000, bank: 500000, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹10,000
      commitments: [
        { id: "c1", title: "School fee", amount: 250000, dueDate: "2026-12-05", kind: "bill" },
      ],
    });
    const snap = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });

    assert.equal(snap.advisorBriefing.priorityCategory, "imminent_commitment");
    assert.equal(snap.advisorBriefing.overallStatus, "watch");
    assert.ok(snap.advisorBriefing.nextBestAction.includes("School fee"));
  });

  it("4. recommends urgent debt repayment only when affordable without causing a shortfall", () => {
    const runwayInput = makeRunwayInput({
      latestCheckin: { cash: 600000, bank: 600000, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹12,000
      peerDebts: [
        {
          id: "d1",
          personId: "p-1",
          personName: "Suresh",
          direction: "you_owe",
          totalAmountPaise: 150000, // ₹1,500
          remainingAmountPaise: 150000,
          status: "active",
          dueDate: "2026-12-04",
          createdAt: "2026-11-20T10:00:00Z",
        },
      ],
    });

    const snap = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });

    assert.equal(snap.advisorBriefing.priorityCategory, "affordable_debt");
    assert.ok(snap.advisorBriefing.nextBestAction.includes("Suresh"));
  });

  it("5. suggests low-income protection when conservative forecast or buffer coverage indicates vulnerability", () => {
    const historyTransactions: Transaction[] = [
      makeTx({ id: "t1", type: "income", amount: "1200.00", transaction_date: "2026-11-18" }),
      makeTx({ id: "t2", type: "income", amount: "1100.00", transaction_date: "2026-11-20" }),
      makeTx({ id: "t3", type: "income", amount: "300.00", transaction_date: "2026-11-27" }),
      makeTx({ id: "t4", type: "income", amount: "300.00", transaction_date: "2026-11-29" }),
      makeTx({ id: "t5", type: "expense", amount: "200.00", category: "fuel", expense_type: "work", transaction_date: "2026-11-29" }),
    ];

    const runwayInput = makeRunwayInput({
      latestCheckin: { cash: 400000, bank: 400000, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹8,000
    });

    const snap = composeFinancialIntelligence({
      runwayInput,
      historyTransactions,
      todayISO: TODAY,
    });

    assert.equal(snap.advisorBriefing.priorityCategory, "low_income_protection");
    assert.equal(snap.advisorBriefing.overallStatus, "watch");
  });

  it("6. suggests WISH savings only when essentials, bills, and buffer are comfortably covered", () => {
    // Strong recent week >= prior week and healthy buffer
    const historyTransactions: Transaction[] = [
      makeTx({ id: "p1", type: "income", amount: "1000.00", transaction_date: "2026-11-18" }),
      makeTx({ id: "p2", type: "income", amount: "1000.00", transaction_date: "2026-11-20" }),
      makeTx({ id: "p3", type: "income", amount: "1200.00", transaction_date: "2026-11-26" }),
      makeTx({ id: "p4", type: "income", amount: "1300.00", transaction_date: "2026-11-28" }),
      makeTx({ id: "p5", type: "income", amount: "1400.00", transaction_date: "2026-11-30" }),
    ];

    const runwayInput = makeRunwayInput({
      latestCheckin: { cash: 1000000, bank: 1000000, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹20,000
    });

    const snap = composeFinancialIntelligence({
      runwayInput,
      wishGoals: [makeWishGoal()],
      historyTransactions,
      todayISO: TODAY,
    });

    assert.equal(snap.advisorBriefing.priorityCategory, "flexible_savings");
    assert.equal(snap.advisorBriefing.overallStatus, "healthy");
    assert.ok(snap.advisorBriefing.nextBestAction.includes("Emergency phone repair"));
  });

  it("7. repeated borrowing detection counts new you_owe debts in 30d and ignores repayments/updates", () => {
    const peerDebts: PeerDebtEngineItem[] = [
      {
        id: "d1",
        personId: "p1",
        direction: "you_owe",
        totalAmountPaise: 50000,
        remainingAmountPaise: 0,
        status: "settled",
        dueDate: null,
        createdAt: "2026-11-05T10:00:00Z",
      },
      {
        id: "d2",
        personId: "p2",
        direction: "you_owe",
        totalAmountPaise: 70000,
        remainingAmountPaise: 70000,
        status: "active",
        dueDate: null,
        createdAt: "2026-11-25T10:00:00Z",
      },
      // Lending (they_owe) must NOT count as borrowing
      {
        id: "d3",
        personId: "p3",
        direction: "they_owe",
        totalAmountPaise: 100000,
        remainingAmountPaise: 100000,
        status: "active",
        dueDate: null,
        createdAt: "2026-11-26T10:00:00Z",
      },
    ];
    const debtSettlements: DebtSettlementEngineItem[] = [
      {
        id: "s1",
        debtId: "d1",
        direction: "repayment_out",
        amountPaise: 50000,
        settledAt: "2026-11-15T10:00:00Z",
        createdAt: "2026-11-15T10:00:00Z",
      },
    ];

    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({ peerDebts, debtSettlements }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    assert.equal(snap.advisorBriefing.repeatedBorrowing.status, "detected");
    assert.equal(snap.advisorBriefing.repeatedBorrowing.newBorrowingCount30d, 2);
    assert.equal(snap.advisorBriefing.repeatedBorrowing.borrowedAfterRepayment, true);
  });

  it("8. insufficient borrowing history produces an honest insufficient_data state", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({ peerDebts: [] }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    // Incomplete history + 0 borrowing records -> insufficient_data rather than claiming "none"
    assert.equal(snap.advisorBriefing.repeatedBorrowing.status, "insufficient_data");

    // Calling buildAdvisorBriefing without peerDebts options also returns insufficient_data
    const standalone = buildAdvisorBriefing(snap);
    assert.equal(standalone.repeatedBorrowing.status, "insufficient_data");
  });

  it("9. stability trend requires comparable historical information and never mistakes missing history for improvement", () => {
    const sparseSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      historyTransactions: [
        makeTx({ id: "only1", type: "income", amount: "1000.00", transaction_date: "2026-11-30" }),
      ],
      todayISO: TODAY,
    });

    assert.equal(sparseSnap.advisorBriefing.stabilityTrend.status, "insufficient_data");
  });

  it("10. missing balance check-in lowers confidence and returns insufficient_data priority", () => {
    const missingSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({ latestCheckin: null }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    assert.equal(missingSnap.advisorBriefing.priorityCategory, "insufficient_data");
    assert.equal(missingSnap.advisorBriefing.dataConfidence, "low");
    assert.equal(missingSnap.advisorBriefing.riskLevel, "unknown");
  });

  it("11 & 12. identical snapshots produce identical output (pure, zero DB writes)", () => {
    const runwayInput = makeRunwayInput();
    const snapA = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });
    const snapB = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });

    assert.deepEqual(snapA.advisorBriefing, snapB.advisorBriefing);
  });
});
