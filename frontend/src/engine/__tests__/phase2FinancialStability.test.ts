import { assertStrictEqual, describe, it } from "./testUtils";
import { calculateSafeToSpend } from "../safeToSpend";
import { generateIncomeForecast } from "../incomeForecast";
import { analyzeCashShortage, calculateDailyRunway } from "../runway";
import { simulateScenario } from "../scenarioSimulator";
import type { RunwayInput } from "../../types/contracts";

const baseProfile: RunwayInput["profile"] = {
  workProfile: "delivery",
  payoutPattern: "weekly",
  dailyLivingEstimate: 20000, // ₹200
  dailyWorkEstimate: 10000,   // ₹100
  safeRunwayBuffer: 50000,    // ₹500
};

describe("Phase 2 Financial Stability Engine — Safe-to-Spend, Forecasting, Shortage & Simulator", () => {
  it("1. safeToSpendThisWeekPaise deducts overdue + 7-day bills + reserved once without double-counting", () => {
    const input: RunwayInput = {
      profile: baseProfile, // buffer = ₹500 (50,000)
      latestCheckin: { cash: 200000, bank: 800000, notMine: 0, checkedAt: "2026-11-20T08:00:00Z" }, // ₹10,000
      transactionsSinceCheckin: [],
      payouts: [
        { id: "p-1", kind: "platform_payout", expected: 300000, received: 0, expectedDate: "2026-11-30", status: "scheduled" },
      ],
      commitments: [
        { id: "c-overdue", title: "Overdue Phone", amount: 50000, dueDate: "2026-11-18", kind: "bill" },
        { id: "c-week", title: "Room Rent", amount: 200000, dueDate: "2026-11-24", kind: "bill" },
        { id: "c-later", title: "Later Bill", amount: 150000, dueDate: "2026-11-29", kind: "bill" },
      ],
      peerDebts: [
        { id: "pd-1", personId: "p-1", direction: "you_owe", totalAmountPaise: 100000, remainingAmountPaise: 100000, status: "active", dueDate: "2026-11-23", createdAt: "2026-11-19T08:00:00Z" },
      ],
    };

    const sts = calculateSafeToSpend({
      runwayInput: input,
      todayISO: "2026-11-20",
      explicitReservedGoalsPaise: 50000, // ₹500
    });

    // Sustainable capital = 10,00,000 - 100,000 (liability) - 50,000 (buffer) = 850,000
    assertStrictEqual(sts.sustainableCapitalPaise, 850000);
    // Week (2026-11-20..2026-11-26) deducts overdue (50,000) + week bill (200,000) + reserved (50,000) = 300,000
    // 850,000 - 300,000 = 550,000 (₹5,500); c-later (Nov 29) is NOT deducted from this week
    assertStrictEqual(sts.safeToSpendThisWeekPaise, 550000);
    // Until next payout (Nov 30) deducts all 3 bills + reserved = 450,000 -> 850,000 - 450,000 = 400,000
    assertStrictEqual(sts.safeToSpendUntilNextIncomePaise, 400000);
  });

  it("2. zero-income and insufficient-history periods stay conservative with insufficient confidence", () => {
    const empty = generateIncomeForecast({ transactions: [], forecastHorizonDays: 7, dailyWorkEstimatePaise: 10000 });
    assertStrictEqual(empty.hasSufficientData, false);
    assertStrictEqual(empty.confidence, "insufficient");
    assertStrictEqual(empty.conservativePaise, 0);
    assertStrictEqual(empty.realisticPaise, 0);
    assertStrictEqual(empty.estimatedWorkExpensePaise, 70000);
    assertStrictEqual(empty.netConservativePaise, -70000);
  });

  it("3. irregular earnings forecast separates conservative vs realistic and deducts work expenses", () => {
    const forecast = generateIncomeForecast({
      forecastHorizonDays: 7,
      transactions: [
        { id: "i1", type: "income", amountPaise: 40000, date: "2026-11-10", inflowCategory: "earned" },
        { id: "i2", type: "income", amountPaise: 60000, date: "2026-11-12", inflowCategory: "earned" },
        { id: "i3", type: "income", amountPaise: 300000, date: "2026-11-14", inflowCategory: "earned" }, // spike day
        { id: "i4", type: "income", amountPaise: 50000, date: "2026-11-16", inflowCategory: "earned" },
        { id: "g1", type: "income", amountPaise: 500000, date: "2026-11-15", inflowCategory: "gift" }, // excluded
        { id: "w1", type: "expense", amountPaise: 70000, date: "2026-11-16", expense_type: "work" },
      ],
    });

    assertStrictEqual(forecast.hasSufficientData, true);
    assertStrictEqual(forecast.observationDays, 7);
    assertStrictEqual(forecast.conservativePaise <= forecast.realisticPaise, true, "Conservative must not exceed realistic");
    assertStrictEqual(forecast.estimatedWorkExpensePaise > 0, true, "Work expenses must be accounted for");
    assertStrictEqual(forecast.netConservativePaise, forecast.conservativePaise - forecast.estimatedWorkExpensePaise);
    assertStrictEqual(forecast.assumptions.length >= 3, true);
  });

  it("4. analyzeCashShortage identifies shortfall date, amount needed, and contributing commitments", () => {
    const input: RunwayInput = {
      profile: { ...baseProfile, safeRunwayBuffer: 0 },
      latestCheckin: { cash: 100000, bank: 100000, notMine: 0, checkedAt: "2026-11-20T08:00:00Z" }, // ₹2,000
      transactionsSinceCheckin: [],
      payouts: [],
      commitments: [
        { id: "c-rent", title: "Room Rent", amount: 250000, dueDate: "2026-11-22", kind: "bill" },
      ],
    };

    const runway = calculateDailyRunway({ ...input, horizonDays: 7, startDate: "2026-11-20" });
    const shortage = analyzeCashShortage({
      runway,
      commitments: input.commitments,
      netConservativeForecastPaise: 80000,
    });

    assertStrictEqual(shortage.hasConfirmedShortage, true);
    assertStrictEqual(shortage.estimatedShortfallDate, "2026-11-22");
    assertStrictEqual(shortage.additionalMoneyNeededPaise > 0, true);
    assertStrictEqual(shortage.contributingCommitments.length, 1);
    assertStrictEqual(shortage.contributingCommitments[0].title, "Room Rent");
    assertStrictEqual(
      shortage.conservativeShortfallNeededPaise,
      Math.max(0, shortage.additionalMoneyNeededPaise - 80000)
    );
  });

  it("5. simulateScenario: payoutDelayDays shifts simulated cash & shortage; early commitment avoids double-counting & never mutates input", () => {
    const input: RunwayInput = {
      profile: { ...baseProfile, safeRunwayBuffer: 0 },
      latestCheckin: { cash: 100000, bank: 100000, notMine: 0, checkedAt: "2026-11-20T08:00:00Z" }, // ₹2,000
      transactionsSinceCheckin: [],
      payouts: [
        { id: "p-1", kind: "platform_payout", expected: 200000, received: 0, expectedDate: "2026-11-21", status: "scheduled" },
      ],
      commitments: [
        { id: "c-1", title: "Phone Bill", amount: 50000, dueDate: "2026-11-23", kind: "bill" },
      ],
    };

    const snapshotBefore = JSON.stringify(input);

    // Delayed payout by 7 days creates a cash gap during the delay window
    const delayed = simulateScenario(input, { payoutDelayDays: 7, todayISO: "2026-11-20" });
    assertStrictEqual(delayed.isHypothetical, true);
    assertStrictEqual(delayed.deltaClosingBalancePaise < 0, true, "Payout delay must reduce simulated cash position during delay");
    assertStrictEqual(delayed.simulated.confirmedBalancePaise, delayed.baseline.confirmedBalancePaise);

    // Early commitment payment moves outflow to today without deducting it again on Nov 23
    const early = simulateScenario(input, { payCommitmentEarlyId: "c-1", todayISO: "2026-11-20" });
    // Closing balance at horizon end is identical (paid today vs Nov 23 = same total ₹500 outflow, never ₹1,000)
    assertStrictEqual(early.deltaClosingBalancePaise, 0, "Early commitment payment must not double-count the ₹500 bill");

    // Input must remain completely unmutated
    assertStrictEqual(JSON.stringify(input), snapshotBefore);
  });
});
