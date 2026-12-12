// FLOVA 2.0 Phase 6: today's number protects learned slow days; onboarding understands "everyday".
// Generic fixtures only.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readPayout } from "../../onboarding/voiceOnboarding";
import { checkinReason } from "../../checkin/voiceCheckin";
import { expectedDaysAhead, learnSlowPeriods, slowDayGaps, weekOfMonth } from "../../stability/slowPeriods";
import { calculateSafeToSpend } from "../../engine/safeToSpend";
import { buildSpendPlanInputs } from "../../app/spendPlanInputs";
import { slowDaysSentence } from "../../app/spendExplanation";
import type { StabilityTx } from "../../stability/weekPattern";
import type { RunwayInput } from "../../types/contracts";

const TODAY = "2026-12-10"; // Thursday

function dayISO(daysAgo: number): string {
  return new Date(Date.UTC(2026, 11, 10) - daysAgo * 86_400_000).toISOString().slice(0, 10);
}
const earn = (date: string, rupees: string): StabilityTx => ({
  type: "income", amount: rupees, ownership: "mine", transaction_date: date, inflow_category: "earned",
});

/** `days` days of earnings: ₹500 a day, but only ₹50 on Mondays and Tuesdays. */
function slowMonTue(days: number): StabilityTx[] {
  const out: StabilityTx[] = [];
  for (let i = 1; i <= days; i += 1) {
    const d = dayISO(i);
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    out.push(earn(d, wd === 1 || wd === 2 ? "50.00" : "500.00"));
  }
  return out;
}

describe("Onboarding: 'How do you get paid?'", () => {
  it("understands everyday in any form and script", () => {
    for (const t of ["Everyday.", "everyday", "every day", "every-day", "every single day", "evryday", "एवरीडे", "एवरी डे", "ಎವ್ರಿಡೇ", "எவ்ரிடே", "ఎవ్రీడే", "roz", "har din"]) {
      assert.equal(readPayout(t), "daily", t);
    }
  });
});

describe("One check-in after onboarding, then only on drift", () => {
  it("asks once when there has never been a count, never again on the next day", () => {
    assert.equal(checkinReason({ checkedAt: null, todayISO: TODAY }), "first");
    assert.equal(checkinReason({ checkedAt: `${dayISO(1)}T10:00:00`, todayISO: TODAY, unallocatedDeltaPaise: 0 }), null);
  });
});

describe("Learning slow days", () => {
  it("needs 4 weeks before trusting a weekday pattern", () => {
    assert.equal(learnSlowPeriods(slowMonTue(20), TODAY).weekdayFactors, null);
  });

  it("finds Monday and Tuesday as slow days", () => {
    const m = learnSlowPeriods(slowMonTue(56), TODAY);
    assert.ok(m.weekdayFactors);
    const f = m.weekdayFactors!;
    assert.ok(f[1] < 0.6 && f[2] < 0.6, "Mon/Tue slow");
    assert.ok(f[4] > 1, "Thursday normal");
    const ahead = expectedDaysAhead(m, TODAY, 7);
    const slow = ahead.filter((d) => d.slow).map((d) => d.reasons[0]);
    assert.deepEqual(slow, ["Monday", "Tuesday"]);
  });

  it("gifts and customer money do not count as income patterns", () => {
    const txs = [...slowMonTue(56), { ...earn(dayISO(3), "9000.00"), inflow_category: "gift" as const }, { ...earn(dayISO(4), "9000.00"), ownership: "not_mine" as const }];
    assert.equal(learnSlowPeriods(txs, TODAY).baseDailyPaise, learnSlowPeriods(slowMonTue(56), TODAY).baseDailyPaise);
  });

  it("finds a slow end of the month after ~3 months, and stays quiet before", () => {
    const txs: StabilityTx[] = [];
    for (let i = 1; i <= 120; i += 1) {
      const d = dayISO(i);
      txs.push(earn(d, weekOfMonth(d) === 3 ? "50.00" : "400.00"));
    }
    const m = learnSlowPeriods(txs, TODAY);
    assert.ok(m.weekOfMonthFactors && m.weekOfMonthFactors[3] < 0.6);
    assert.equal(m.monthFactors, null, "months need a year");
    assert.equal(learnSlowPeriods(txs.slice(0, 60), TODAY).weekOfMonthFactors, null);
  });

  it("the gap on a slow day is usual spending minus what that day usually brings", () => {
    const ahead = [{ date: "2026-12-14", typicalPaise: 5000, slow: true, reasons: ["Monday"] }, { date: "2026-12-15", typicalPaise: 50000, slow: false, reasons: [] }];
    assert.deepEqual(slowDayGaps(ahead, 12000), [{ date: "2026-12-14", gapPaise: 7000, reasons: ["Monday"] }]);
    assert.deepEqual(slowDayGaps(ahead, null), [], "unknown spending keeps nothing");
  });
});

describe("Today's number protects slow days after the planning window", () => {
  const input: RunwayInput = {
    profile: { workProfile: "daily_wage", payoutPattern: "daily", incomeVariability: "variable", dailyLivingEstimate: 12000, dailyWorkEstimate: 0 },
    latestCheckin: { cash: 100000, bank: 0, notMine: 0, checkedAt: "2026-12-10T06:00:00Z" },
    transactionsSinceCheckin: [], payouts: [], commitments: [],
  };
  const inflow = { daysUntil: 1, typicalGapDays: 1, overdue: false, source: "history" as const };

  it("keeps the gap for slow days after the window, and none for days inside it", () => {
    // Window: 3 days (variable income) → horizon end 13 Dec. Mon 14 and Tue 15 are after it.
    const gaps = [
      { date: "2026-12-12", gapPaise: 7000, reasons: ["Saturday"] }, // inside the window: already assumes no income
      { date: "2026-12-14", gapPaise: 7000, reasons: ["Monday"] },
      { date: "2026-12-15", gapPaise: 7000, reasons: ["Tuesday"] },
    ];
    const without = calculateSafeToSpend({ runwayInput: input, todayISO: TODAY, expectedNextInflow: inflow });
    const withSlow = calculateSafeToSpend({ runwayInput: input, todayISO: TODAY, expectedNextInflow: inflow, slowDayGaps: gaps });
    assert.equal(withSlow.breakdown?.slowDaysPaise, 14000);
    assert.deepEqual(withSlow.breakdown?.slowDayReasons, ["Monday", "Tuesday"]);
    assert.equal(withSlow.safeToSpendUntilNextIncomePaise, (without.safeToSpendUntilNextIncomePaise ?? 0) - 14000);
    assert.ok((withSlow.dailySpendingAllowancePaise ?? 0) < (without.dailySpendingAllowancePaise ?? 0));
    assert.equal(withSlow.confirmedAvailableCashPaise, 100000, "nothing expected is counted as cash");
  });

  it("never keeps more than half of what is left", () => {
    const huge = [{ date: "2026-12-20", gapPaise: 900000, reasons: ["Sunday"] }];
    const r = calculateSafeToSpend({ runwayInput: input, todayISO: TODAY, expectedNextInflow: inflow, slowDayGaps: huge });
    assert.equal(r.breakdown?.slowDaysPaise, 50000);
  });

  it("end to end: slow Mondays/Tuesdays learned from entries make today's number smaller", () => {
    const txs = slowMonTue(56);
    const plan = buildSpendPlanInputs({ runwayInput: input, transactions: txs, wishGoals: [], todayISO: TODAY });
    assert.ok((plan.slowDayGaps ?? []).length > 0);
    const { rhythm: _r, slowPeriods: _s, ...p } = plan;
    const r = calculateSafeToSpend({ runwayInput: input, todayISO: TODAY, ...p });
    assert.ok((r.breakdown?.slowDaysPaise ?? 0) > 0);
    assert.ok(r.breakdown?.slowDayReasons.includes("Monday"));
  });

  it("explains it in one line", () => {
    assert.equal(slowDaysSentence(["Monday", "Tuesday"], 14000), "Monday and Tuesday are usually slow for you, so ₹140 is kept for them.");
    assert.equal(slowDaysSentence(["the end of the month"], 5000), "The end of the month is usually slow for you, so ₹50 is kept for them.");
  });
});
