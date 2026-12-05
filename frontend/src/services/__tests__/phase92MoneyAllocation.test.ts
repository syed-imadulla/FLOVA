import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import {
  allocateIncomingMoney,
  type MoneyAllocationResult,
} from "../../app/moneyAllocation";
import type { RunwayInput, Transaction, WishGoal } from "../../types/contracts";

const TODAY = "2026-12-01";

function makeRunwayInput(overrides: Partial<RunwayInput> = {}): RunwayInput {
  return {
    profile: {
      workProfile: "delivery",
      payoutPattern: "weekly",
      dailyLivingEstimate: 20000, // ₹200/day
      dailyWorkEstimate: 10000, // ₹100/day -> ₹300/day essential
      safeRunwayBuffer: 100000, // ₹1,000
      incomeVariability: "variable",
    },
    latestCheckin: {
      cash: 0,
      bank: 0,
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

function assertAllocationInvariants(res: MoneyAllocationResult) {
  assert.equal(res.status, "allocated");
  let sum = 0;
  for (const b of res.orderedBuckets) {
    assert.ok(Number.isSafeInteger(b.amountPaise), `${b.key} must be integer paise`);
    assert.ok(b.amountPaise >= 0, `${b.key} must be non-negative`);
    assert.ok(b.amountPaise <= res.allocatablePaise, `${b.key} must not exceed pool`);
    sum += b.amountPaise;
  }
  assert.equal(sum, res.allocatablePaise, "sum(buckets) must equal allocatablePaise");
}

describe("Phase 9.2: Deterministic Money Allocation Engine", () => {
  it("1. Mechanic receiving ₹3,000 with work materials + household costs protects essentials first", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        profile: {
          workProfile: "service",
          payoutPattern: "per_job",
          dailyLivingEstimate: 20000,
          dailyWorkEstimate: 10000,
          safeRunwayBuffer: 50000,
          incomeVariability: "variable",
        },
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const res = allocateIncomingMoney(300000, snap, {
      moneySource: "hypothetical_incoming",
      horizonDays: 7,
      extraExpensePaise: 60000, // ₹600 replacement materials
      extraExpenseLabel: "replacement materials",
    });

    assertAllocationInvariants(res);
    // 7 * ₹300 + ₹600 = ₹2,700 essentials
    assert.equal(res.buckets.essentials.amountPaise, 270000);
    assert.equal(res.isProjection, true);
  });

  it("2. Delivery worker with rent and loan due funds essentials and rent before debt", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        commitments: [
          { id: "c1", title: "Rent", amount: 150000, dueDate: "2026-12-04", kind: "bill" },
        ],
        peerDebts: [
          {
            id: "d1",
            personId: "p1",
            personName: "Ravi",
            direction: "you_owe",
            totalAmountPaise: 100000,
            remainingAmountPaise: 100000,
            status: "active",
            dueDate: "2026-12-05",
            createdAt: "2026-11-20T10:00:00Z",
          },
        ],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    // ₹4,000 incoming: ₹2,100 essentials (7*300) + ₹1,500 rent -> ₹400 left for urgent debt
    const res = allocateIncomingMoney(400000, snap, {
      moneySource: "hypothetical_incoming",
      horizonDays: 7,
    });
    assertAllocationInvariants(res);
    assert.equal(res.buckets.essentials.amountPaise, 210000);
    assert.equal(res.buckets.upcoming_commitments.amountPaise, 150000);
    assert.equal(res.buckets.debt_repayment.amountPaise, 40000);
    assert.equal(res.buckets.flexible_money.amountPaise, 0);
  });

  it("3. Weak-income week increases low-income safety reserve based on conservative forecast", () => {
    const historyTransactions: Transaction[] = [
      makeTx({ id: "t1", type: "income", amount: "1000.00", transaction_date: "2026-11-20" }),
      makeTx({ id: "t2", type: "income", amount: "200.00", transaction_date: "2026-11-25" }),
      makeTx({ id: "t3", type: "income", amount: "200.00", transaction_date: "2026-11-28" }),
      makeTx({ id: "t4", type: "income", amount: "200.00", transaction_date: "2026-11-30" }),
    ];
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        profile: {
          workProfile: "delivery",
          payoutPattern: "weekly",
          dailyLivingEstimate: 20000,
          dailyWorkEstimate: 10000,
          safeRunwayBuffer: 50000,
          incomeVariability: "variable",
        },
      }),
      historyTransactions,
      todayISO: TODAY,
    });

    const res = allocateIncomingMoney(500000, snap, {
      moneySource: "hypothetical_incoming",
      horizonDays: 7,
    });
    assertAllocationInvariants(res);
    assert.ok(res.buckets.low_income_reserve.amountPaise > 50000);
  });

  it("4. Multiple existing debts: only urgent/affordable debt is allocated without starving essentials", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        peerDebts: [
          {
            id: "d1",
            personId: "p1",
            direction: "you_owe",
            totalAmountPaise: 100000,
            remainingAmountPaise: 100000,
            status: "active",
            dueDate: "2026-12-03",
            createdAt: "2026-11-15T10:00:00Z",
          },
          {
            id: "d2",
            personId: "p2",
            direction: "you_owe",
            totalAmountPaise: 200000,
            remainingAmountPaise: 200000,
            status: "active",
            dueDate: "2026-12-25",
            createdAt: "2026-11-16T10:00:00Z",
          },
          {
            id: "d3",
            personId: "p3",
            direction: "you_owe",
            totalAmountPaise: 300000,
            remainingAmountPaise: 300000,
            status: "active",
            dueDate: null,
            createdAt: "2026-11-17T10:00:00Z",
          },
        ],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const res = allocateIncomingMoney(500000, snap, {
      moneySource: "hypothetical_incoming",
      horizonDays: 7,
    });
    assertAllocationInvariants(res);
    // Essentials (₹2,100) protected first; only urgent due_soon debt (₹1,000) allocated, not all ₹6,000
    assert.equal(res.buckets.essentials.amountPaise, 210000);
    assert.equal(res.buckets.debt_repayment.amountPaise, 100000);
  });

  it("5. Pending payout is blocked from allocation", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 300000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const res = allocateIncomingMoney(200000, snap, {
      moneySource: "hypothetical_incoming",
      isPendingPayout: true,
    });
    assert.equal(res.status, "pending_payout_blocked");
    assert.equal(res.allocatablePaise, 0);
  });

  it("6 & 10. Existing confirmed money caps at confirmedCashPaise (including ₹0 confirmed cash)", () => {
    const zeroSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 0, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const zeroRes = allocateIncomingMoney(200000, zeroSnap, {
      moneySource: "existing_confirmed",
    });
    assertAllocationInvariants(zeroRes);
    assert.equal(zeroRes.allocatablePaise, 0);

    const partialSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 150000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const cappedRes = allocateIncomingMoney(200000, partialSnap, {
      moneySource: "existing_confirmed",
    });
    assertAllocationInvariants(cappedRes);
    assert.equal(cappedRes.allocatablePaise, 150000);
    assert.equal(cappedRes.isProjection, false);
  });

  it("7 & 11. Hypothetical incoming money accounts for already-covered essentials from existing cash", () => {
    // Existing confirmed cash is ₹3,000 -> already covers ₹2,100 of 7-day essentials!
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 300000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const res = allocateIncomingMoney(200000, snap, {
      moneySource: "hypothetical_incoming",
      horizonDays: 7,
    });
    assertAllocationInvariants(res);
    assert.equal(res.buckets.essentials.amountPaise, 0);
    assert.ok(res.buckets.flexible_money.amountPaise > 0);
  });

  it("8. Unexpected medical expense is accounted for once and skipped if already recorded", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const unrecorded = allocateIncomingMoney(400000, snap, {
      moneySource: "hypothetical_incoming",
      horizonDays: 7,
      extraExpensePaise: 150000, // ₹1,500 medical
      extraExpenseLabel: "medical expense",
    });
    assertAllocationInvariants(unrecorded);
    // 2100 + 1500 = 3600
    assert.equal(unrecorded.buckets.essentials.amountPaise, 360000);

    const alreadyRecorded = allocateIncomingMoney(400000, snap, {
      moneySource: "hypothetical_incoming",
      horizonDays: 7,
      extraExpensePaise: 150000,
      extraExpenseAlreadyRecorded: true,
    });
    assertAllocationInvariants(alreadyRecorded);
    assert.equal(alreadyRecorded.buckets.essentials.amountPaise, 210000);
  });

  it("9. Insufficient financial baseline returns honest insufficient_data without inventing numbers", () => {
    const missingSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({ latestCheckin: null }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const res = allocateIncomingMoney(200000, missingSnap, {
      moneySource: "hypothetical_incoming",
    });
    assert.equal(res.status, "insufficient_data");
    assert.equal(res.allocatablePaise, 0);
    assert.ok(res.missingInputs.length > 0);
  });

  it("12 & 13. Overdue commitments are included without double-counting upcoming horizons", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        commitments: [
          { id: "c-over", title: "Overdue bill", amount: 50000, dueDate: "2026-11-28", kind: "bill" },
          { id: "c-up", title: "Electricity", amount: 70000, dueDate: "2026-12-04", kind: "bill" },
        ],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const res = allocateIncomingMoney(500000, snap, {
      moneySource: "hypothetical_incoming",
      horizonDays: 7,
    });
    assertAllocationInvariants(res);
    // Exactly ₹500 + ₹700 = ₹1,200 (never double-counted)
    assert.equal(res.buckets.upcoming_commitments.amountPaise, 120000);
  });

  it("14, 15 & 16. Flexible money + optional WISH suggestion stay strictly within remaining pool", () => {
    const wishGoal: WishGoal = {
      id: "w1",
      user_id: "u1",
      title: "New Helmet",
      target_amount: "1500.00",
      saved_amount: "500.00",
      target_date: "2027-01-01",
      status: "active",
      created_at: "2026-11-01T10:00:00Z",
      updated_at: "2026-11-01T10:00:00Z",
    };
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 500000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
      }),
      wishGoals: [wishGoal],
      historyTransactions: [],
      todayISO: TODAY,
    });

    const res = allocateIncomingMoney(300000, snap, {
      moneySource: "hypothetical_incoming",
      horizonDays: 7,
    });
    assertAllocationInvariants(res);
    assert.equal(res.buckets.flexible_money.amountPaise, 300000);
    assert.ok(res.optionalWishSuggestion);
    assert.ok(res.optionalWishSuggestion.suggestedPaise <= res.buckets.flexible_money.amountPaise);
  });

  it("17. User overrides recalculate deterministically and warn when essentials are compromised", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const res = allocateIncomingMoney(300000, snap, {
      moneySource: "hypothetical_incoming",
      horizonDays: 7,
      customOverridesPaise: {
        low_income_reserve: 200000, // ₹2,000 forced into reserve, leaving only ₹1,000 for ₹2,100 essentials
      },
    });
    assertAllocationInvariants(res);
    assert.equal(res.buckets.low_income_reserve.amountPaise, 200000);
    assert.equal(res.buckets.low_income_reserve.isOverridden, true);
    assert.equal(res.buckets.essentials.amountPaise, 100000);
    assert.ok(res.warnings.some((w) => w.includes("shortfall in essential")));
  });

  it("18, 19 & 20. Ambiguous source, borrowed money warning, and deterministic purity", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const ambig = allocateIncomingMoney(200000, snap);
    assert.equal(ambig.status, "ambiguous_source");
    assert.equal(ambig.allocatablePaise, 0);

    const borrowed = allocateIncomingMoney(200000, snap, {
      moneySource: "hypothetical_incoming",
      isBorrowedMoney: true,
    });
    assertAllocationInvariants(borrowed);
    assert.ok(borrowed.warnings.some((w) => w.includes("Borrowed money is a liability")));

    const repeat = allocateIncomingMoney(200000, snap, {
      moneySource: "hypothetical_incoming",
      isBorrowedMoney: true,
    });
    assert.deepEqual(borrowed, repeat);
  });
});
