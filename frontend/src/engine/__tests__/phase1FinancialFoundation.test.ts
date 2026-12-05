import { assertStrictEqual, describe, it } from "./testUtils";
import { calculateConfirmedBalance } from "../balance";
import { summarise } from "../monthSummary";
import { calculateSafeToSpend } from "../safeToSpend";
import { calculatePeerDebtSummary, validateAndApplySettlement } from "../peerDebtEngine";
import { classifyAndDeduplicateRows } from "../csvTransactionClassifier";
import { parseBankStatementCsv } from "../csvStatementParser";
import { paiseToRupeeString, toPaise, toPaiseStrict } from "../../lib/money";
import { isoTimestampToLocalDate } from "../../data/dates";
import type { RunwayInput, Transaction } from "../../types/contracts";

const baseProfile: RunwayInput["profile"] = {
  workProfile: "delivery",
  payoutPattern: "weekly",
  dailyLivingEstimate: 20000, // ₹200
  dailyWorkEstimate: 10000,   // ₹100
  safeRunwayBuffer: 50000,    // ₹500
};

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: "tx-1",
    user_id: "u-1",
    type: "income",
    amount: "1000.00",
    category: "delivery_earnings",
    description: null,
    expense_type: null,
    inflow_category: "earned",
    payment_method: "bank",
    receipt_path: null,
    ownership: "mine",
    payout_id: null,
    transaction_date: "2026-11-20",
    source: "manual",
    created_at: "2026-11-20T10:00:00Z",
    updated_at: "2026-11-20T10:00:00Z",
    ...overrides,
  };
}

describe("Phase 1 Financial Foundation — Accounting Invariants & Reconciliation", () => {
  it("1-5. distinguishes gross earnings, work expenses, net earnings, personal expenses, and non-earned inflows", () => {
    const txs: Transaction[] = [
      makeTx({ id: "t1", type: "income", amount: "2000.00", inflow_category: "earned", category: "delivery_earnings" }),
      makeTx({ id: "t2", type: "income", amount: "500.00", inflow_category: "family_support", category: "other" }),
      makeTx({ id: "t3", type: "expense", amount: "300.00", expense_type: "work", category: "fuel" }),
      makeTx({ id: "t4", type: "expense", amount: "400.00", expense_type: "living", category: "food" }),
    ];
    const summary = summarise("2026-11", txs);
    assertStrictEqual(summary.earnedIncome, 200000, "Gross earned income = ₹2,000");
    assertStrictEqual(summary.nonEarnedInflow, 50000, "Family support = ₹500 (separate from earned)");
    assertStrictEqual(summary.income, 250000, "Total inflows = ₹2,500");
    assertStrictEqual(summary.work, 30000, "Work expenses = ₹300");
    assertStrictEqual(summary.living, 40000, "Personal expenses = ₹400");
    assertStrictEqual(summary.netEarnings, 170000, "Net earnings = ₹2,000 - ₹300 = ₹1,700");
  });

  it("6-7. pending payouts do not increase cash; receiving payout counts once", () => {
    const input: RunwayInput = {
      profile: baseProfile,
      latestCheckin: { cash: 100000, bank: 200000, notMine: 0, checkedAt: "2026-11-20T08:00:00Z" },
      transactionsSinceCheckin: [
        {
          id: "tx-payout-1",
          type: "income",
          amount: 100000,
          ownership: "mine",
          expenseType: null,
          inflowCategory: "earned",
          paymentMethod: "bank",
          payoutId: "p-1",
          date: "2026-11-20",
          createdAt: "2026-11-20T12:00:00Z",
        },
      ],
      payouts: [
        // Partial payout: 100000 received (via tx-payout-1), 80000 still pending
        { id: "p-1", kind: "platform_payout", expected: 180000, received: 100000, expectedDate: "2026-11-22", status: "partial" },
        // Scheduled payout: 0 received, 150000 pending
        { id: "p-2", kind: "platform_payout", expected: 150000, received: 0, expectedDate: "2026-11-25", status: "scheduled" },
      ],
      commitments: [],
    };

    const bal = calculateConfirmedBalance(input);
    assertStrictEqual(bal.status, "CONFIRMED");
    // 100,000 cash + 200,000 bank + 100,000 received tx = 400,000 (payouts.received is NEVER added again)
    assertStrictEqual(bal.confirmedBalancePaise, 400000);
    assertStrictEqual(bal.breakdown?.cashBalancePaise, 100000);
    assertStrictEqual(bal.breakdown?.bankBalancePaise, 300000);
  });

  it("8-10. borrowing increases cash and liability without inflating earned income or sustainable capital; lending & repayments reconcile", () => {
    const input: RunwayInput = {
      profile: baseProfile,
      latestCheckin: { cash: 100000, bank: 200000, notMine: 0, checkedAt: "2026-11-20T08:00:00Z" },
      transactionsSinceCheckin: [],
      payouts: [],
      commitments: [],
      peerDebts: [
        {
          id: "d-borrow",
          personId: "p-1",
          personName: "Friend A",
          direction: "you_owe",
          totalAmountPaise: 100000,
          remainingAmountPaise: 100000,
          status: "active",
          dueDate: "2026-11-22",
          createdAt: "2026-11-20T09:00:00Z",
        },
        {
          id: "d-lend",
          personId: "p-2",
          personName: "Friend B",
          direction: "they_owe",
          totalAmountPaise: 50000,
          remainingAmountPaise: 50000,
          status: "active",
          dueDate: "2026-11-28",
          createdAt: "2026-11-20T10:00:00Z",
        },
      ],
      debtSettlements: [],
    };

    const sts = calculateSafeToSpend({ runwayInput: input, todayISO: "2026-11-20" });
    // C_owned = 300,000 + 100,000 (borrowed) - 50,000 (lent) = 350,000
    assertStrictEqual(sts.confirmedAvailableCashPaise, 350000);
    // Receivables = 50,000 (segregated, NOT cash)
    assertStrictEqual(sts.inputs.totalReceivablesPaise, 50000);
    // Sustainable capital = 350,000 - 100,000 (liability) - 50,000 (buffer) = 200,000
    // Borrowing +100k cash and -100k liability nets to 0 on sustainable capital!
    assertStrictEqual(sts.sustainableCapitalPaise, 200000);

    // Partial principal repayment of ₹400 (40,000 paise)
    const applied = validateAndApplySettlement(
      {
        id: "d-borrow",
        personId: "p-1",
        direction: "you_owe",
        totalAmountPaise: 100000,
        remainingAmountPaise: 100000,
        status: "active",
        dueDate: "2026-11-22",
        createdAt: "2026-11-20T09:00:00Z",
      },
      { id: "s-1", direction: "repayment_out", amountPaise: 40000 }
    );
    assertStrictEqual(applied.valid, true);
    assertStrictEqual(applied.updatedDebt?.remainingAmountPaise, 60000);
    assertStrictEqual(applied.updatedDebt?.status, "partially_settled");
    assertStrictEqual(applied.cashDeltaPaise, -40000);
  });

  it("11-13. CSV classifier treats internal transfers & CC bills as transfers, and flags refunds for review", () => {
    const csv = [
      "Date,Description,Debit,Credit",
      "20/11/2026,UPI/SELF TRANSFER TO OWN ACCOUNT,500.00,",
      "20/11/2026,CREDIT CARD BILL PAYMENT,1200.00,",
      "20/11/2026,AMAZON REFUND,,250.00",
      "20/11/2026,SWIGGY PAYOUT,,1800.00",
    ].join("\n");
    const parsed = parseBankStatementCsv(csv);
    const classified = classifyAndDeduplicateRows(parsed.rows, []);

    assertStrictEqual(classified[0].kind, "transfer");
    assertStrictEqual(classified[0].skip, true);
    assertStrictEqual(classified[1].kind, "transfer");
    assertStrictEqual(classified[1].skip, true);
    assertStrictEqual(classified[2].kind, "refund");
    assertStrictEqual(classified[2].needsReview, true);
    assertStrictEqual(classified[3].kind, "income");
    assertStrictEqual(classified[3].category, "delivery_earnings");
  });

  it("14-17. Available Liquidity vs Sustainable Capital deducts commitments & debt due without double-counting", () => {
    const input: RunwayInput = {
      profile: baseProfile, // buffer = 50,000
      latestCheckin: { cash: 100000, bank: 300000, notMine: 0, checkedAt: "2026-11-20T08:00:00Z" }, // C_owned = 400,000
      transactionsSinceCheckin: [],
      payouts: [
        { id: "p-1", kind: "platform_payout", expected: 200000, received: 0, expectedDate: "2026-11-25", status: "scheduled" },
      ],
      commitments: [
        { id: "c-1", title: "Rent", amount: 100000, dueDate: "2026-11-23", kind: "bill" },
        { id: "c-2", title: "Bike EMI", amount: 50000, dueDate: "2026-11-24", kind: "debt" },
      ],
      peerDebts: [
        {
          id: "pd-1",
          personId: "p-1",
          direction: "you_owe",
          totalAmountPaise: 80000,
          remainingAmountPaise: 80000,
          status: "active",
          dueDate: "2026-11-22", // within horizon H (2026-11-20 .. 2026-11-25)
          createdAt: "2026-11-18T10:00:00Z", // pre-checkin
        },
      ],
    };

    const sts = calculateSafeToSpend({ runwayInput: input, todayISO: "2026-11-20" });
    // Available Liquidity = max(0, 400,000 - 150,000 (K_bills) - 80,000 (K_debt_due) - 50,000 (B)) = 120,000
    assertStrictEqual(sts.availableLiquidityPaise, 120000);
    // Sustainable Capital = max(0, 400,000 - 80,000 (L_outstanding) - 50,000 (B)) = 270,000 (before horizon bills)
    assertStrictEqual(sts.sustainableCapitalPaise, 270000);
    // Safe-to-Spend until next income = 270,000 - 150,000 (K_bills) = 120,000
    assertStrictEqual(sts.safeToSpendUntilNextIncomePaise, 120000);
  });

  it("18-19. backdated transactions created after check-in do not inflate post-check-in cash/bank; cash & bank stay separate", () => {
    const input: RunwayInput = {
      profile: baseProfile,
      latestCheckin: { cash: 100000, bank: 200000, notMine: 0, checkedAt: "2026-11-20T08:00:00+05:30" },
      transactionsSinceCheckin: [
        // Backdated CSV row imported AFTER check-in: must NOT modify post-check-in cash/bank
        {
          id: "tx-backdated",
          type: "expense",
          amount: 50000,
          ownership: "mine",
          expenseType: "living",
          paymentMethod: "bank",
          payoutId: null,
          date: "2026-11-15",
          createdAt: "2026-11-20T12:00:00+05:30",
        },
        // Legitimate same-day cash expense after check-in
        {
          id: "tx-cash-fuel",
          type: "expense",
          amount: 20000,
          ownership: "mine",
          expenseType: "work",
          paymentMethod: "cash",
          payoutId: null,
          date: "2026-11-20",
          createdAt: "2026-11-20T13:00:00+05:30",
        },
        // Legitimate same-day UPI income after check-in (UPI -> bank)
        {
          id: "tx-upi-earn",
          type: "income",
          amount: 75000,
          ownership: "mine",
          expenseType: null,
          inflowCategory: "earned",
          paymentMethod: "upi",
          payoutId: null,
          date: "2026-11-20",
          createdAt: "2026-11-20T14:00:00+05:30",
        },
      ],
      payouts: [],
      commitments: [],
    };

    const bal = calculateConfirmedBalance(input);
    assertStrictEqual(bal.status, "CONFIRMED");
    assertStrictEqual(bal.breakdown?.cashBalancePaise, 80000, "Cash: 100,000 - 20,000 = 80,000");
    assertStrictEqual(bal.breakdown?.bankBalancePaise, 275000, "Bank: 200,000 + 75,000 = 275,000");
    assertStrictEqual(bal.confirmedBalancePaise, 355000, "Total owned cash = 355,000");
  });

  it("20. rupee-to-paise conversions and UTC/local date conversion remain deterministic", () => {
    assertStrictEqual(toPaise("4500.50"), 450050);
    assertStrictEqual(toPaiseStrict("123.45"), 12345);
    assertStrictEqual(paiseToRupeeString(450050), "4500.50");
    const localDate = isoTimestampToLocalDate("2026-11-20T10:00:00Z");
    assertStrictEqual(/^\d{4}-\d{2}-\d{2}$/.test(localDate), true);
  });

  it("21. CSV deduplication skips exact reference matches without false-positiving distinct UTRs", () => {
    const csv = [
      "Date,Description,Debit,Credit",
      "20/11/2026,UPI/123456789012/Fuel,200.00,",
      "20/11/2026,UPI/999999999999/Fuel,200.00,",
    ].join("\n");
    const existing: Transaction[] = [
      makeTx({
        id: "existing-1",
        type: "expense",
        amount: "200.00",
        expense_type: "work",
        category: "fuel",
        description: "UPI/123456789012/Fuel [Ref:123456789012]",
        transaction_date: "2026-11-20",
      }),
    ];
    const parsed = parseBankStatementCsv(csv);
    const classified = classifyAndDeduplicateRows(parsed.rows, existing);
    assertStrictEqual(classified[0].isDuplicate, true);
    assertStrictEqual(classified[0].duplicateConfidence, "definite");
    assertStrictEqual(classified[1].isDuplicate, false);
  });

  it("22. calculatePeerDebtSummary excludes forgiven/settled debts from dueDebtCommitments", () => {
    const summary = calculatePeerDebtSummary({
      checkedAt: "2026-11-20T08:00:00Z",
      peerDebts: [
        {
          id: "d-1",
          personId: "p-1",
          direction: "you_owe",
          totalAmountPaise: 50000,
          remainingAmountPaise: 0,
          status: "settled",
          dueDate: "2026-11-22",
          createdAt: "2026-11-19T08:00:00Z",
        },
      ],
    });
    assertStrictEqual(summary.totalOwedByUserPaise, 0);
    assertStrictEqual(summary.dueDebtCommitments.length, 0);
  });

  it("23. Validation A: Cash ₹3,000 + Bank ₹7,000 + NotMine ₹500 + cash/bank/UPI flows reconcile exactly", () => {
    const input: RunwayInput = {
      profile: baseProfile,
      latestCheckin: { cash: 300000, bank: 700000, notMine: 50000, checkedAt: "2026-11-20T08:00:00Z" },
      transactionsSinceCheckin: [
        { id: "a1", type: "income", amount: 100000, ownership: "mine", expenseType: null, inflowCategory: "earned", paymentMethod: "cash", payoutId: null, date: "2026-11-20", createdAt: "2026-11-20T09:00:00Z" },
        { id: "a2", type: "income", amount: 200000, ownership: "mine", expenseType: null, inflowCategory: "earned", paymentMethod: "bank", payoutId: null, date: "2026-11-20", createdAt: "2026-11-20T09:30:00Z" },
        { id: "a3", type: "expense", amount: 30000, ownership: "mine", expenseType: "work", paymentMethod: "cash", payoutId: null, date: "2026-11-20", createdAt: "2026-11-20T10:00:00Z" },
        { id: "a4", type: "expense", amount: 20000, ownership: "mine", expenseType: "living", paymentMethod: "upi", payoutId: null, date: "2026-11-20", createdAt: "2026-11-20T10:30:00Z" },
      ],
      payouts: [],
      commitments: [],
    };
    const bal = calculateConfirmedBalance(input);
    assertStrictEqual(bal.status, "CONFIRMED");
    assertStrictEqual(bal.breakdown?.cashBalancePaise, 370000, "Cash = ₹3,700");
    assertStrictEqual(bal.breakdown?.bankBalancePaise, 880000, "Bank = ₹8,800");
    assertStrictEqual(bal.custodialOwedPaise, 50000, "NotMine = ₹500");
    assertStrictEqual(bal.confirmedBalancePaise, 1200000, "Owned = ₹12,000");
  });

  it("24. Validation B: mixed UTC/IST timestamp offsets compare by epoch ms, not string order", () => {
    // 08:00+05:30 = 02:30Z; 03:00Z = 08:30+05:30 (30 min AFTER check-in)
    const input: RunwayInput = {
      profile: baseProfile,
      latestCheckin: { cash: 100000, bank: 100000, notMine: 0, checkedAt: "2026-11-20T08:00:00+05:30" },
      transactionsSinceCheckin: [
        { id: "tz-1", type: "income", amount: 50000, ownership: "mine", expenseType: null, inflowCategory: "earned", paymentMethod: "upi", payoutId: null, date: "2026-11-20", createdAt: "2026-11-20T03:00:00Z" },
      ],
      payouts: [],
      commitments: [],
    };
    const bal = calculateConfirmedBalance(input);
    assertStrictEqual(bal.confirmedBalancePaise, 250000, "03:00Z is after 08:00+05:30 and must be included");
    assertStrictEqual(bal.breakdown?.bankBalancePaise, 150000);
  });

  it("25. Validation D: Owned ₹10,000 - Bills ₹2,000 - Debt due ₹1,000 - Reserved ₹500 = ₹6,500 Available Liquidity", () => {
    const input: RunwayInput = {
      profile: { ...baseProfile, safeRunwayBuffer: 0 },
      latestCheckin: { cash: 400000, bank: 600000, notMine: 0, checkedAt: "2026-11-20T08:00:00Z" },
      transactionsSinceCheckin: [],
      payouts: [
        { id: "p-1", kind: "platform_payout", expected: 200000, received: 0, expectedDate: "2026-11-25", status: "scheduled" },
      ],
      commitments: [
        { id: "c-1", title: "Rent", amount: 200000, dueDate: "2026-11-23", kind: "bill" },
      ],
      peerDebts: [
        { id: "pd-1", personId: "p-1", direction: "you_owe", totalAmountPaise: 100000, remainingAmountPaise: 100000, status: "active", dueDate: "2026-11-24", createdAt: "2026-11-18T10:00:00Z" },
      ],
    };
    const sts = calculateSafeToSpend({
      runwayInput: input,
      todayISO: "2026-11-20",
      explicitReservedGoalsPaise: 50000,
    });
    assertStrictEqual(sts.confirmedAvailableCashPaise, 1000000);
    assertStrictEqual(sts.availableLiquidityPaise, 650000, "10,000 - 2,000 - 1,000 - 500 = ₹6,500");
    assertStrictEqual(sts.sustainableCapitalPaise, 900000, "10,000 - 1,000 liability = ₹9,000");
    assertStrictEqual(sts.safeToSpendUntilNextIncomePaise, 650000, "9,000 - 2,000 bills - 500 reserved = ₹6,500");
  });
});
