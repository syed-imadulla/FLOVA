import { assertStrictEqual, describe, it } from "./testUtils";
import {
  analyzeWishGoals,
  recommendAffordableSavings,
  simulateWishContribution,
} from "../wishIntelligence";
import { calculateSafeToSpend } from "../safeToSpend";
import { calculateConfirmedBalance } from "../balance";
import { analyzeMoneyFlowIntelligence } from "../moneyFlowIntelligence";
import type { RunwayInput, Transaction } from "../../types/contracts";

const baseProfile: RunwayInput["profile"] = {
  workProfile: "delivery",
  payoutPattern: "weekly",
  dailyLivingEstimate: 20000,
  dailyWorkEstimate: 10000,
  safeRunwayBuffer: 50000,
};

describe("Phase 4: Flexible Savings Builder & Rainy-Day Reserve", () => {
  it("1-5. creates, tracks, pauses, and completes goals without affecting account balances", () => {
    const report = analyzeWishGoals({
      todayISO: "2026-11-20",
      goals: [
        { id: "g-rainy", title: "Rainy-Day Reserve", targetPaise: 500000, savedPaise: 150000, status: "active" },
        { id: "g-repair", title: "Bike Repair", targetPaise: 200000, savedPaise: 200000, status: "active" },
        { id: "g-paused", title: "Phone Upgrade", targetPaise: 300000, savedPaise: 50000, status: "paused" },
      ],
    });

    assertStrictEqual(report.totalSavedPaise, 400000, "Total saved = ₹1,500 + ₹2,000 + ₹500 = ₹4,000");
    assertStrictEqual(report.activeCount, 1);
    assertStrictEqual(report.completedCount, 1);
    assertStrictEqual(report.pausedCount, 1);
    assertStrictEqual(report.explicitReservedGoalsPaise, 0, "Ordinary goals are NOT auto-reserved");
    assertStrictEqual(report.goals[2].status, "paused", "Paused goal stays paused");
  });

  it("6-10. weak week / upcoming commitments / debt / pending payouts / insufficient data pause savings safely", () => {
    const wishReport = analyzeWishGoals({
      todayISO: "2026-11-20",
      goals: [{ id: "g1", title: "Rainy-Day Reserve", targetPaise: 500000, savedPaise: 100000, status: "active" }],
    });

    // Insufficient data (no check-in)
    const noCheckin = recommendAffordableSavings({ safeToSpend: null, wishReport });
    assertStrictEqual(noCheckin.mode, "insufficient_data");
    assertStrictEqual(noCheckin.recommendedWeeklyPaise, 0);

    // Tight week with overdue bill & pending payout (pending payout must NOT make saving affordable)
    const tightInput: RunwayInput = {
      profile: baseProfile,
      latestCheckin: { cash: 50000, bank: 50000, notMine: 0, checkedAt: "2026-11-20T08:00:00Z" },
      transactionsSinceCheckin: [],
      payouts: [{ id: "p1", kind: "platform_payout", expected: 500000, received: 0, expectedDate: "2026-11-23", status: "scheduled" }],
      commitments: [{ id: "c1", title: "Rent", amount: 200000, dueDate: "2026-11-19", kind: "bill" }],
      peerDebts: [{ id: "d1", personId: "p1", direction: "you_owe", totalAmountPaise: 100000, remainingAmountPaise: 100000, status: "active", dueDate: "2026-11-22", createdAt: "2026-11-18T10:00:00Z" }],
    };
    const tightSts = calculateSafeToSpend({ runwayInput: tightInput, todayISO: "2026-11-20" });
    const tightRec = recommendAffordableSavings({ safeToSpend: tightSts, wishReport, hasConfirmedShortage: true });
    assertStrictEqual(tightRec.mode, "pause");
    assertStrictEqual(tightRec.canAffordToSave, false);
    assertStrictEqual(tightRec.recommendedWeeklyPaise, 0);
  });

  it("11-12. adapts conservatively between normal week (<=10%) and strong week (<=20%) without exceeding remaining target", () => {
    const wishReport = analyzeWishGoals({
      todayISO: "2026-11-20",
      goals: [{ id: "g1", title: "Rainy-Day Reserve", targetPaise: 500000, savedPaise: 100000, status: "active" }],
    });
    const healthyInput: RunwayInput = {
      profile: baseProfile,
      latestCheckin: { cash: 300000, bank: 700000, notMine: 0, checkedAt: "2026-11-20T08:00:00Z" }, // ₹10,000
      transactionsSinceCheckin: [],
      payouts: [],
      commitments: [{ id: "c1", title: "Phone", amount: 50000, dueDate: "2026-11-23", kind: "bill" }], // ₹500
    };
    const sts = calculateSafeToSpend({ runwayInput: healthyInput, todayISO: "2026-11-20" });
    // safeToSpendThisWeekPaise = 10,00,000 - 50,000 (buffer) - 50,000 (bill) = 900,000 (₹9,000)
    assertStrictEqual(sts.safeToSpendThisWeekPaise, 900000);

    const normalRec = recommendAffordableSavings({ safeToSpend: sts, wishReport, earningsChangePercent: 0 });
    assertStrictEqual(normalRec.mode, "normal_week");
    assertStrictEqual(normalRec.recommendedWeeklyPaise, 90000, "10% of ₹9,000 = ₹900");

    const strongRec = recommendAffordableSavings({ safeToSpend: sts, wishReport, earningsChangePercent: 25 });
    assertStrictEqual(strongRec.mode, "strong_week");
    assertStrictEqual(strongRec.recommendedWeeklyPaise, 180000, "20% of ₹9,000 = ₹1,800");
  });

  it("13-15. explicit goal reservations reduce safe-to-spend once without altering confirmed cash; Money Flow integration works", () => {
    const input: RunwayInput = {
      profile: baseProfile,
      latestCheckin: { cash: 200000, bank: 300000, notMine: 0, checkedAt: "2026-11-20T08:00:00Z" }, // ₹5,000
      transactionsSinceCheckin: [],
      payouts: [],
      commitments: [],
    };
    const bal = calculateConfirmedBalance(input);
    const stsWithReserve = calculateSafeToSpend({
      runwayInput: input,
      todayISO: "2026-11-20",
      explicitReservedGoalsPaise: 100000, // ₹1,000 explicitly reserved
    });

    assertStrictEqual(bal.confirmedBalancePaise, 500000, "Confirmed cash stays ₹5,000");
    assertStrictEqual(stsWithReserve.safeToSpendThisWeekPaise, 350000, "5,000 - 500 buffer - 1,000 reserved = ₹3,500");

    const sim = simulateWishContribution({ targetPaise: 500000, savedPaise: 100000, status: "active" }, 50000, "weekly", "2026-11-20");
    assertStrictEqual(sim.remainingPaise, 400000);
    assertStrictEqual(sim.estimatedDays, 56);

    const wishReport = analyzeWishGoals({
      todayISO: "2026-11-20",
      goals: [{ id: "g1", title: "Rainy-Day Reserve", targetPaise: 500000, savedPaise: 100000, status: "active" }],
    });
    const rec = recommendAffordableSavings({ safeToSpend: stsWithReserve, wishReport });
    const txs: Transaction[] = [
      {
        id: "t1",
        user_id: "u1",
        type: "income",
        amount: "1500.00",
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
      },
    ];
    const flow = analyzeMoneyFlowIntelligence({
      transactions: txs,
      runwayInput: input,
      todayISO: "2026-11-20",
      wishReport,
      savingsRecommendation: rec,
    });
    assertStrictEqual(flow.suggestions.some((s) => s.id === "optional-savings"), true);
  });
});
