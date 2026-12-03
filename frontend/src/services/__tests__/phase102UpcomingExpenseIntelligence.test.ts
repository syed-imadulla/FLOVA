import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { assessUpcomingExpenses } from "../../app/upcomingExpenseIntelligence";
import type { RunwayInput, Transaction } from "../../types/contracts";

const TODAY = "2026-12-30";

function makeRunwayInput(overrides: Partial<RunwayInput> = {}): RunwayInput {
  return {
    profile: {
      workProfile: "delivery",
      payoutPattern: "weekly",
      dailyLivingEstimate: 20000,
      dailyWorkEstimate: 10000,
      safeRunwayBuffer: 100000,
      incomeVariability: "variable",
    },
    latestCheckin: {
      cash: 500000, // ₹5,000
      bank: 500000, // ₹5,000 -> ₹10,000 confirmed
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

describe("Phase 10.2: Deterministic Upcoming Expense Intelligence", () => {
  it("1-7 & 22-23. Classifies overdue, today, 3d, 7d, 30d, later, and unknown dates across month/year boundaries", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        commitments: [
          { id: "c-over", title: "Overdue fee", amount: 10000, dueDate: "2026-12-28", kind: "bill" },
          { id: "c-today", title: "Phone bill", amount: 20000, dueDate: "2026-12-30", kind: "bill" },
          { id: "c-3d", title: "New Year Rent", amount: 150000, dueDate: "2027-01-02", kind: "bill" }, // crosses year boundary (+3d)
          { id: "c-7d", title: "Internet", amount: 50000, dueDate: "2027-01-06", kind: "bill" }, // +7d
          { id: "c-30d", title: "School fee", amount: 200000, dueDate: "2027-01-25", kind: "bill" }, // +26d
          { id: "c-later", title: "Annual insurance", amount: 300000, dueDate: "2027-03-01", kind: "bill" }, // >30d
        ],
        peerDebts: [
          {
            id: "d-unknown",
            personId: "p1",
            personName: "Ravi",
            direction: "you_owe",
            totalAmountPaise: 40000,
            remainingAmountPaise: 40000,
            status: "active",
            dueDate: null,
            createdAt: "2026-12-10T10:00:00Z",
          },
        ],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const ue = snap.upcomingExpenses;
    assert.equal(ue.windows.overdue.length, 1);
    assert.equal(ue.windows.due_today.length, 1);
    assert.equal(ue.windows.due_within_3_days.length, 1);
    assert.equal(ue.windows.due_within_7_days.length, 1);
    assert.equal(ue.windows.due_within_30_days.length, 1);
    assert.equal(ue.windows.later.length, 1);
    assert.equal(ue.windows.unknown_date.length, 1);

    // Unknown due date is never treated as overdue
    assert.equal(ue.windows.unknown_date[0].id, "d-unknown");
    assert.equal(ue.totals.overduePaise, 10000);
    assert.equal(ue.totals.dueTodayPaise, 20000);
    assert.equal(ue.totals.dueWithin3DaysPaise, 150000);
    assert.equal(ue.totals.dueWithin7DaysPaise, 50000);
    assert.equal(ue.totals.dueWithin30DaysPaise, 200000);
    assert.equal(ue.totals.laterPaise, 300000);
    assert.equal(ue.totals.unknownDatePaise, 40000);

    // No item appears in more than one window
    const totalWindowItems = Object.values(ue.windows).reduce((s, arr) => s + arr.length, 0);
    assert.equal(totalWindowItems, ue.items.length);
  });

  it("8 & 9. Flags missing/invalid amount without fabricating ₹0 and excludes paid/settled commitments", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const ue = assessUpcomingExpenses(snap, {
      rawCommitments: [
        { id: "c-paid", title: "Paid Rent", amount: 150000, dueDate: "2026-12-30", status: "paid" },
        { id: "c-settled", title: "Cancelled Fee", amount: 50000, dueDate: "2026-12-31", status: "cancelled" },
        { id: "c-bad", title: "Unpriced Bill", amount: 0, dueDate: "2027-01-02", status: "upcoming" },
      ],
    });

    assert.equal(ue.items.length, 1);
    assert.equal(ue.items[0].id, "c-bad");
    assert.equal(ue.items[0].isAmountReliable, false);
    assert.equal(ue.items[0].amountPaise, null);
    assert.ok(ue.missingInputs.some((m) => m.includes("Unpriced Bill")));
  });

  it("10, 11 & 24. Detects same-day conflicts and handles missing next-income date without inventing one", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 100000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹1,000
        commitments: [
          { id: "c1", title: "Rent", amount: 120000, dueDate: "2027-01-02", kind: "bill" },
          { id: "c2", title: "Electricity", amount: 40000, dueDate: "2027-01-02", kind: "bill" },
          { id: "c3", title: "Gas", amount: 30000, dueDate: "2027-01-04", kind: "bill" },
        ],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    assert.equal(snap.upcomingExpenses.nextExpectedIncomeDate, null);
    assert.ok(snap.upcomingExpenses.conflicts.some((c) => c.kind === "same_day_cluster"));
    assert.ok(!snap.upcomingExpenses.conflicts.some((c) => c.kind === "before_next_income_crunch"));
  });

  it("12, 13 & 14. Computes covered, partially_covered, and not_covered per horizon", () => {
    // 1. Covered
    const coveredSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 500000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
        commitments: [{ id: "c1", title: "Rent", amount: 200000, dueDate: "2027-01-02", kind: "bill" }],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    assert.equal(coveredSnap.upcomingExpenses.coverage.within7Days.status, "covered");
    assert.equal(coveredSnap.upcomingExpenses.coverage.within7Days.shortfallPaise, 0);

    // 2. Partially covered for 7d, covered for overdue (0)
    const partialSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 100000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹1,000
        commitments: [{ id: "c1", title: "Rent", amount: 250000, dueDate: "2027-01-02", kind: "bill" }],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    assert.equal(partialSnap.upcomingExpenses.coverage.within7Days.status, "partially_covered");
    assert.equal(partialSnap.upcomingExpenses.coverage.within7Days.shortfallPaise, 150000);

    // 3. Not covered (₹0 cash)
    const notCoveredSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 0, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
        commitments: [{ id: "c1", title: "Rent", amount: 250000, dueDate: "2027-01-02", kind: "bill" }],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    assert.equal(notCoveredSnap.upcomingExpenses.coverage.within7Days.status, "not_covered");
    assert.equal(notCoveredSnap.upcomingExpenses.coverage.within7Days.shortfallPaise, 250000);
  });

  it("15, 16 & 17. Pending payouts, hypothetical money, and borrowing never improve coverage", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 50000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹500
        payouts: [
          {
            id: "p1",
            kind: "platform_payout",
            expected: 500000, // ₹5,000 pending
            received: 0,
            expectedDate: "2027-01-01",
            status: "scheduled",
          },
        ],
        commitments: [{ id: "c1", title: "Rent", amount: 200000, dueDate: "2027-01-02", kind: "bill" }],
        peerDebts: [
          {
            id: "d-borrowed",
            personId: "p1",
            direction: "you_owe",
            totalAmountPaise: 300000,
            remainingAmountPaise: 300000,
            status: "active",
            dueDate: "2027-01-20",
            createdAt: "2026-12-20T10:00:00Z",
          },
        ],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    assert.equal(snap.upcomingExpenses.confirmedCashPaise, 50000);
    assert.equal(snap.upcomingExpenses.coverage.within7Days.status, "partially_covered");
    assert.equal(snap.upcomingExpenses.coverage.within7Days.shortfallPaise, 150000);
  });

  it("18 & 19. Includes peer debt and group contribution obligations and detects conflicts", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 100000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹1,000
        commitments: [{ id: "c1", title: "Electricity", amount: 80000, dueDate: "2027-01-02", kind: "bill" }],
        peerDebts: [
          {
            id: "d1",
            personId: "p1",
            personName: "Ravi",
            direction: "you_owe",
            totalAmountPaise: 50000,
            remainingAmountPaise: 50000,
            status: "active",
            dueDate: "2026-12-28", // overdue
            createdAt: "2026-12-15T10:00:00Z",
          },
        ],
        groupSplits: [
          {
            id: "gs1",
            groupExpenseId: "ge1",
            isSelf: false,
            personId: "p2",
            direction: "you_owe",
            shareAmountPaise: 40000,
            remainingAmountPaise: 40000,
            status: "active",
            createdAt: "2026-12-20T10:00:00Z",
          },
        ],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    assert.ok(snap.upcomingExpenses.items.some((i) => i.source === "peer_debt"));
    assert.ok(snap.upcomingExpenses.items.some((i) => i.source === "group_split"));
    assert.ok(snap.upcomingExpenses.conflicts.some((c) => c.kind === "overdue_debt_with_upcoming_bills"));
    assert.ok(snap.upcomingExpenses.conflicts.some((c) => c.kind === "group_vs_commitment"));
  });

  it("20 & 21. Prevents duplicate commitments across sources with same amount + due date", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        commitments: [{ id: "c-emi", title: "Loan EMI", amount: 100000, dueDate: "2027-01-05", kind: "debt" }],
        peerDebts: [
          {
            id: "d-emi",
            personId: "p1",
            personName: "Lender",
            direction: "you_owe",
            totalAmountPaise: 100000,
            remainingAmountPaise: 100000,
            status: "active",
            dueDate: "2027-01-05",
            createdAt: "2026-12-01T10:00:00Z",
          },
        ],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    assert.equal(snap.upcomingExpenses.items.length, 1);
    assert.equal(snap.upcomingExpenses.deduplicatedCount, 1);
  });

  it("25 & 26. Never fabricates recurring bills from transaction history and keeps Phase 10.1 risks unchanged", () => {
    const txs: Transaction[] = [
      {
        id: "t1",
        user_id: "u1",
        type: "expense",
        amount: "1500.00",
        category: "rent",
        description: "Rent",
        expense_type: "living",
        inflow_category: null,
        payment_method: "upi",
        ownership: "mine",
        payout_id: null,
        transaction_date: "2026-11-30",
        source: "manual",
        created_at: "2026-11-30T10:00:00Z",
        updated_at: "2026-11-30T10:00:00Z",
      },
    ];

    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({ commitments: [] }),
      historyTransactions: txs,
      todayISO: TODAY,
    });

    assert.equal(snap.upcomingExpenses.items.length, 0);
    assert.equal(snap.riskAssessment.risks.length, 0);
  });
});
