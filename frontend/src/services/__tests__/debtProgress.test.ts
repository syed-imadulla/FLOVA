import test from "node:test";
import assert from "node:assert/strict";
import {
  monthDebtProgress,
  suggestGoodWeekDebtPayment,
} from "../../stability/debtProgress";
import type { DebtObligationItem } from "../../engine/debtRepaymentPlanner";
import type { DebtSettlement, PeerDebt } from "../../types/contracts";

const TODAY = "2026-12-09";

function makeDebt(id: string, overrides: Partial<PeerDebt> = {}): PeerDebt {
  return {
    id,
    user_id: "u1",
    person_id: "p1",
    direction: "you_owe",
    total_amount_paise: 200000,
    remaining_amount_paise: 200000,
    reason: "Parts",
    status: "active",
    due_date: null,
    created_at: "2026-12-02T10:00:00Z",
    updated_at: "2026-12-02T10:00:00Z",
    ...overrides,
  };
}

function makeObligation(
  id: string,
  overrides: Partial<DebtObligationItem> = {}
): DebtObligationItem {
  return {
    id,
    source: "peer_debt",
    personId: "p1",
    creditorName: "Anil bhai",
    title: "Parts",
    totalAmountPaise: 200000,
    remainingAmountPaise: 200000,
    dueDate: null,
    urgency: "no_due_date",
    priorityRank: 2,
    daysUntilDue: null,
    recommendedDailySetAsidePaise: 0,
    estimatedPayoffDays: null,
    estimatedPayoffDate: null,
    willMissDueDate: false,
    ...overrides,
  };
}

function makeSettlement(
  id: string,
  amountPaise: number,
  settledAt: string,
  direction: DebtSettlement["direction"] = "repayment_out"
): DebtSettlement {
  return {
    id,
    user_id: "u1",
    debt_id: "d1",
    direction,
    amount_paise: amountPaise,
    payment_mode: "upi",
    reference_id: null,
    settled_at: settledAt,
    notes: null,
    created_at: settledAt,
  };
}

const goodPattern = {
  goodWeek: true,
  leanWeek: false,
  extraEarnedPaise: 280000, // ₹2,800
  suggestedKeepPaise: 140000, // ₹1,400
};

test("suggestGoodWeekDebtPayment: picks top priorityRank peer_debt, ignores group_split", () => {
  const debts = [makeDebt("d1"), makeDebt("d2", { remaining_amount_paise: 100000 })];
  const obligations = [
    makeObligation("grp-1", { source: "group_split", priorityRank: 1, creditorName: "Group" }),
    makeObligation("d2", { priorityRank: 3, creditorName: "Ramesh" }),
    makeObligation("d1", { priorityRank: 2, creditorName: "Anil bhai" }),
  ];

  const res = suggestGoodWeekDebtPayment({
    weekPattern: goodPattern,
    obligations,
    peerDebts: debts,
    settlements: [],
    todayISO: TODAY,
    safeToSpendThisWeekPaise: 500000,
  });

  assert.ok(res);
  assert.equal(res.debtId, "d1");
  assert.equal(res.creditorName, "Anil bhai");
  // 25% of ₹2,800 = ₹700
  assert.equal(res.amountPaise, 70000);
});

test("suggestGoodWeekDebtPayment: overdue/due_soon uses 50% of extra", () => {
  const debts = [makeDebt("d1")];
  const obligations = [
    makeObligation("d1", { urgency: "overdue", priorityRank: 1 }),
  ];

  const res = suggestGoodWeekDebtPayment({
    weekPattern: goodPattern,
    obligations,
    peerDebts: debts,
    settlements: [],
    todayISO: TODAY,
    safeToSpendThisWeekPaise: 500000,
  });

  assert.ok(res);
  // 50% of ₹2,800 = ₹1,400
  assert.equal(res.amountPaise, 140000);
});

test("suggestGoodWeekDebtPayment: subtracts repaidThisWeekPaise, ignores last week", () => {
  const debts = [makeDebt("d1")];
  const obligations = [makeObligation("d1")];
  const settlements = [
    makeSettlement("s-old", 50000, "2026-12-06T12:00:00Z"), // last Sunday -> ignored
    makeSettlement("s-this", 30000, "2026-12-08T12:00:00Z"), // this Tuesday -> ₹300 subtracted
  ];

  const res = suggestGoodWeekDebtPayment({
    weekPattern: goodPattern,
    obligations,
    peerDebts: debts,
    settlements,
    todayISO: TODAY,
    safeToSpendThisWeekPaise: 500000,
  });

  assert.ok(res);
  // ₹700 - ₹300 = ₹400
  assert.equal(res.amountPaise, 40000);
});

test("suggestGoodWeekDebtPayment: caps by remaining, safe-to-spend minus keep, floors to ₹50, and enforces ₹100 min", () => {
  // Cap by remaining (₹280 -> floored to ₹250)
  const remCap = suggestGoodWeekDebtPayment({
    weekPattern: goodPattern,
    obligations: [makeObligation("d1", { remainingAmountPaise: 28000 })],
    peerDebts: [makeDebt("d1", { remaining_amount_paise: 28000 })],
    settlements: [],
    todayISO: TODAY,
    safeToSpendThisWeekPaise: 500000,
  });
  assert.equal(remCap?.amountPaise, 25000);

  // Cap by (safeToSpend - suggestedKeepPaise) = ₹1,640 - ₹1,400 = ₹240 -> floored to ₹200
  const safeCap = suggestGoodWeekDebtPayment({
    weekPattern: goodPattern,
    obligations: [makeObligation("d1")],
    peerDebts: [makeDebt("d1")],
    settlements: [],
    todayISO: TODAY,
    safeToSpendThisWeekPaise: 164000,
  });
  assert.equal(safeCap?.amountPaise, 20000);

  // Below ₹100 minimum -> null
  const belowMin = suggestGoodWeekDebtPayment({
    weekPattern: goodPattern,
    obligations: [makeObligation("d1")],
    peerDebts: [makeDebt("d1")],
    settlements: [],
    todayISO: TODAY,
    safeToSpendThisWeekPaise: 148000, // 1480 - 1400 = ₹80 < ₹100
  });
  assert.equal(belowMin, null);
});

test("suggestGoodWeekDebtPayment: returns null in lean week or when user owes nobody", () => {
  assert.equal(
    suggestGoodWeekDebtPayment({
      weekPattern: { ...goodPattern, leanWeek: true },
      obligations: [makeObligation("d1")],
      peerDebts: [makeDebt("d1")],
      settlements: [],
      todayISO: TODAY,
      safeToSpendThisWeekPaise: 500000,
    }),
    null
  );

  assert.equal(
    suggestGoodWeekDebtPayment({
      weekPattern: goodPattern,
      obligations: [],
      peerDebts: [makeDebt("d1", { direction: "they_owe" })],
      settlements: [],
      todayISO: TODAY,
      safeToSpendThisWeekPaise: 500000,
    }),
    null
  );
});

test("monthDebtProgress: IST month boundary (31st 23:50 vs 1st 00:10) and borrowed-only month", () => {
  const prevTZ = process.env.TZ;
  process.env.TZ = "Asia/Kolkata";
  try {
    // Today: 2026-12-09 (December)
    // 2026-11-30T23:50:00+05:30 is November; 2026-12-01T00:10:00+05:30 is December
    const debts = [
      makeDebt("d-nov", {
        total_amount_paise: 500000,
        remaining_amount_paise: 100000,
        created_at: "2026-11-30T23:50:00+05:30",
      }),
      makeDebt("d-dec", {
        total_amount_paise: 200000,
        remaining_amount_paise: 50000,
        created_at: "2026-12-01T00:10:00+05:30",
      }),
    ];
    const settlements = [
      makeSettlement("s-nov", 400000, "2026-11-30T23:50:00+05:30"),
      makeSettlement("s-dec", 150000, "2026-12-01T00:10:00+05:30"),
    ];

    const res = monthDebtProgress({
      peerDebts: debts,
      settlements,
      todayISO: TODAY,
    });
    assert.equal(res.borrowedPaise, 200000);
    assert.equal(res.repaidPaise, 150000);
    assert.equal(res.netChangePaise, -50000); // up ₹500
    assert.equal(res.owedNowPaise, 150000);

    // Borrowed-only month
    const borrowedOnly = monthDebtProgress({
      peerDebts: [makeDebt("d-only", { total_amount_paise: 100000, remaining_amount_paise: 100000, created_at: "2026-12-05T10:00:00+05:30" })],
      settlements: [],
      todayISO: TODAY,
    });
    assert.equal(borrowedOnly.netChangePaise, -100000);
  } finally {
    if (prevTZ === undefined) delete process.env.TZ;
    else process.env.TZ = prevTZ;
  }
});
