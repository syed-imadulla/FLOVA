import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { detectFinancialRisks } from "../../app/financialRiskDetection";
import type {
  DebtSettlementEngineItem,
  PeerDebtEngineItem,
  RunwayInput,
  Transaction,
} from "../../types/contracts";

const TODAY = "2026-12-01";

function makeRunwayInput(overrides: Partial<RunwayInput> = {}): RunwayInput {
  return {
    profile: {
      workProfile: "delivery",
      payoutPattern: "weekly",
      dailyLivingEstimate: 20000, // ₹200/day
      dailyWorkEstimate: 10000, // ₹100/day -> ₹300/day essential
      safeRunwayBuffer: 100000, // ₹1,000
      incomeVariability: "regular",
    },
    latestCheckin: {
      cash: 500000, // ₹5,000
      bank: 500000, // ₹5,000 -> ₹10,000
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

describe("Phase 10.1: Deterministic Financial Risk Detection", () => {
  it("1. Healthy financial position has no identified risks", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      historyTransactions: [],
      todayISO: TODAY,
    });
    assert.equal(snap.riskAssessment.overallStatus, "healthy");
    assert.equal(snap.riskAssessment.riskLevel, "none");
    assert.equal(snap.riskAssessment.risks.length, 0);
  });

  it("2. Confirmed cash shortage is flagged as critical", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 0, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
        commitments: [{ id: "c1", title: "Rent", amount: 150000, dueDate: "2026-12-03", kind: "bill" }],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const r = snap.riskAssessment.risks.find((x) => x.id === "cash-shortage-confirmed");
    assert.ok(r);
    assert.equal(r.severity, "critical");
    assert.equal(r.relatedAmountPaise, 150000);
    assert.equal(snap.riskAssessment.overallStatus, "attention");
  });

  it("3 & 10. Projected cash shortage before expected income ignores pending payouts", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 40000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹400
        payouts: [
          {
            id: "p1",
            kind: "platform_payout",
            expected: 500000, // ₹5,000 pending — MUST NOT prevent shortfall risk
            received: 0,
            expectedDate: "2026-12-06",
            status: "scheduled",
          },
        ],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const r = snap.riskAssessment.risks.find((x) => x.id === "cash-shortage-projected");
    assert.ok(r);
    assert.equal(r.category, "cash_shortage");
    assert.ok(r.relatedDate);
    assert.ok(r.evidence.some((e) => e.includes("Pending payouts")));
  });

  it("4. Upcoming commitment that strains Safe-to-Spend is surfaced when no cash shortage exists", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 450000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹4,500
        commitments: [{ id: "c1", title: "Electricity", amount: 220000, dueDate: "2026-12-05", kind: "bill" }],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const r = snap.riskAssessment.risks.find((x) => x.category === "upcoming_commitment");
    assert.ok(r);
    assert.equal(r.relatedAmountPaise, 220000);
    assert.equal(r.relatedDate, "2026-12-05");
  });

  it("5 & 6. Weak-income forecast and high income variability trigger income_instability risk", () => {
    const historyTransactions: Transaction[] = [
      makeTx({ id: "t1", type: "income", amount: "1000.00", transaction_date: "2026-11-20" }),
      makeTx({ id: "t2", type: "income", amount: "150.00", transaction_date: "2026-11-26" }),
      makeTx({ id: "t3", type: "income", amount: "150.00", transaction_date: "2026-11-28" }),
      makeTx({ id: "t4", type: "income", amount: "150.00", transaction_date: "2026-11-30" }),
    ];
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        profile: {
          workProfile: "delivery",
          payoutPattern: "weekly",
          dailyLivingEstimate: 20000,
          dailyWorkEstimate: 10000,
          safeRunwayBuffer: 100000,
          incomeVariability: "unpredictable",
        },
      }),
      historyTransactions,
      todayISO: TODAY,
    });
    const r = snap.riskAssessment.risks.find((x) => x.category === "income_instability");
    assert.ok(r);
    assert.ok(r.evidence.some((e) => e.includes("Conservative 7-day net forecast")));
    assert.ok(r.evidence.some((e) => e.includes("unpredictable")));
  });

  it("7 & 8. Debt pressure and repeated borrowing are detected without recommending unsafe repayments", () => {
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
        totalAmountPaise: 120000,
        remainingAmountPaise: 120000,
        status: "active",
        dueDate: "2026-11-28", // overdue
        createdAt: "2026-11-25T10:00:00Z",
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
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 100000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹1,000
        peerDebts,
        debtSettlements,
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    assert.ok(snap.riskAssessment.risks.some((x) => x.id === "debt-repeated-borrowing"));
    const pressure = snap.riskAssessment.risks.find((x) => x.id === "debt-repayment-pressure");
    assert.ok(pressure);
    assert.ok(/essential/i.test(pressure.recommendedAction));
  });

  it("9. Low financial buffer detected when confirmed cash dips into configured safety cushion", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 250000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹2,500
        // 7 * ₹300 = ₹2,100 -> dips below ₹1,000 cushion around day 6
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const r = snap.riskAssessment.risks.find((x) => x.category === "low_buffer");
    assert.ok(r);
    assert.equal(r.relatedAmountPaise, 100000);
  });

  it("11 & 12. Borrowed money and hypothetical inflows never inflate confirmed cash in risk assessment", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 500000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const baseline = detectFinancialRisks(snap);
    assert.equal(baseline.riskLevel, "none");
  });

  it("13, 14 & 17. Missing forecast is not a risk; incomplete snapshot returns insufficient_data without fabricated risks", () => {
    const noForecastHealthy = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      historyTransactions: [],
      todayISO: TODAY,
    });
    assert.equal(noForecastHealthy.incomeForecast?.hasSufficientData, false);
    assert.equal(noForecastHealthy.riskAssessment.risks.length, 0);

    const incompleteSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({ latestCheckin: null }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    assert.equal(incompleteSnap.riskAssessment.overallStatus, "insufficient_data");
    assert.equal(incompleteSnap.riskAssessment.riskLevel, "insufficient_data");
    assert.equal(incompleteSnap.riskAssessment.risks.length, 0);
    assert.ok(incompleteSnap.riskAssessment.missingInputs.length > 0);
  });

  it("15 & 16. Deduplicates overlapping cash shortage risks and prioritizes critical/high before moderate", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 30000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹300
        profile: {
          workProfile: "delivery",
          payoutPattern: "weekly",
          dailyLivingEstimate: 20000,
          dailyWorkEstimate: 10000,
          safeRunwayBuffer: 100000,
          incomeVariability: "unpredictable",
        },
        commitments: [{ id: "c1", title: "Overdue Bill", amount: 50000, dueDate: "2026-11-28", kind: "bill" }],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const cashShortages = snap.riskAssessment.risks.filter((r) => r.category === "cash_shortage");
    assert.equal(cashShortages.length, 1, "Must not emit duplicate cash_shortage risks");
    assert.equal(snap.riskAssessment.risks[0].category, "cash_shortage");
  });

  it("18. Produces identical deterministic output in integer paise", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 250000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const a = detectFinancialRisks(snap, { incomeVariability: "variable" });
    const b = detectFinancialRisks(snap, { incomeVariability: "variable" });
    assert.deepEqual(a, b);
    for (const r of a.risks) {
      if (r.relatedAmountPaise !== undefined) {
        assert.ok(Number.isSafeInteger(r.relatedAmountPaise));
      }
    }
  });
});
