import test from "node:test";
import assert from "node:assert/strict";
import { learnIncomeSwing, weeksSinceFirstEarning } from "../../stability/incomeSwing";
import { analyzeWeekPattern, learnSwingFromTransactions } from "../../stability/weekPattern";

const DAY = 40000; // ₹400/day -> ₹2,800/week
const r = (n: number) => n * 100; // rupees -> paise

function datesEvery(startISO: string, count: number, stepDays: number): string[] {
  const out: string[] = [];
  const t0 = Date.parse(`${startISO}T00:00:00Z`);
  for (let i = 0; i < count; i += 1) out.push(new Date(t0 + i * stepDays * 86_400_000).toISOString().slice(0, 10));
  return out;
}

test("income swing: still learning keeps the one-week target and profile days", () => {
  const res = learnIncomeSwing({
    completedWeekTotalsPaise: [0, 0, 0, 0, 0, 0, r(3000), r(3000)],
    earningDatesISO: [],
    dailyEssentialCostPaise: DAY,
    profileProtectionDays: 7,
  });
  assert.equal(res.status, "learning");
  assert.equal(res.slowWeekTargetPaise, DAY * 7);
  assert.equal(res.learnedProtectionDays, 7);
});

test("income swing: steady earner who always covers costs keeps one week (never lowered)", () => {
  const res = learnIncomeSwing({
    completedWeekTotalsPaise: [r(3000), r(3100), r(2950), r(3000), r(3050), r(3000), r(2900), r(3000)],
    earningDatesISO: [],
    dailyEssentialCostPaise: DAY,
    profileProtectionDays: 7,
  });
  assert.equal(res.status, "ready");
  assert.equal(res.swingLevel, "steady");
  assert.equal(res.worstShortRunPaise, 0);
  assert.equal(res.slowWeekTargetPaise, DAY * 7);
});

test("income swing: two slow weeks in a row set the target to the real gap", () => {
  const res = learnIncomeSwing({
    completedWeekTotalsPaise: [r(3000), r(500), r(600), r(3000), r(3000), r(2800), r(3000), r(3200)],
    earningDatesISO: [],
    dailyEssentialCostPaise: DAY,
    profileProtectionDays: 7,
  });
  assert.equal(res.normalWeekPaise, r(3000));
  assert.equal(res.slowWeekPaise, r(600)); // 2nd lowest of 8 weeks
  assert.equal(res.swingPercent, 80);
  assert.equal(res.swingLevel, "swings_a_lot");
  assert.equal(res.worstShortRunWeeks, 2);
  assert.equal(res.worstShortRunPaise, r(2300 + 2200));
  assert.equal(res.slowWeekTargetPaise, r(4500));
});

test("income swing: target is capped at three weeks of costs", () => {
  const res = learnIncomeSwing({
    completedWeekTotalsPaise: [r(9000), 0, 0, 0, 0, r(9000), r(9000), r(100)],
    earningDatesISO: [],
    dailyEssentialCostPaise: DAY,
    profileProtectionDays: 7,
  });
  assert.equal(res.slowWeekTargetPaise, DAY * 21);
});

test("income swing: quiet weeks after the first earnings count; weeks before do not", () => {
  assert.deepEqual(weeksSinceFirstEarning([0, 0, 5, 0, 7]), [5, 0, 7]);
  const res = learnIncomeSwing({
    completedWeekTotalsPaise: [0, 0, r(3000), 0, r(3000), r(3000), r(3000), r(3000)],
    earningDatesISO: [],
    dailyEssentialCostPaise: DAY,
    profileProtectionDays: 7,
  });
  assert.equal(res.weeksCounted, 6);
  assert.equal(res.worstShortRunPaise, DAY * 7);
});

test("income swing: protection days grow with repeated long gaps, ignore one odd gap, stay within 18", () => {
  const base = { completedWeekTotalsPaise: [r(3000), r(3000), r(3000), r(3000)], dailyEssentialCostPaise: DAY };
  // Daily earner with ONE 15-day gap: the odd gap is ignored -> profile days.
  const oneGap = [...datesEvery("2026-10-01", 10, 1), ...datesEvery("2026-10-25", 10, 1)];
  assert.equal(learnIncomeSwing({ ...base, earningDatesISO: oneGap, profileProtectionDays: 7 }).learnedProtectionDays, 7);
  // Work every 10 days -> 10 days protected.
  assert.equal(
    learnIncomeSwing({ ...base, earningDatesISO: datesEvery("2026-10-01", 7, 10), profileProtectionDays: 7 }).learnedProtectionDays,
    10
  );
  // Work every 25 days -> capped at 18.
  assert.equal(
    learnIncomeSwing({ ...base, earningDatesISO: datesEvery("2026-08-01", 7, 25), profileProtectionDays: 7 }).learnedProtectionDays,
    18
  );
  // Never below the profile: freelancer profile 14, earns every 2 days -> 14.
  assert.equal(
    learnIncomeSwing({ ...base, earningDatesISO: datesEvery("2026-10-01", 20, 2), profileProtectionDays: 14 }).learnedProtectionDays,
    14
  );
});

test("income swing: week pattern uses the learned target, customer money is ignored", () => {
  const tx = (d: string, rupees: number, ownership: "mine" | "not_mine" = "mine") => ({
    type: "income" as const,
    amount: rupees.toFixed(2) as "0.00",
    ownership,
    inflow_category: "earned" as const,
    transaction_date: d,
  });
  const transactions = [
    tx("2026-10-12", 3000), tx("2026-10-19", 500), tx("2026-10-26", 600), tx("2026-11-02", 3000),
    tx("2026-11-09", 3000), tx("2026-11-16", 2800), tx("2026-11-23", 3000), tx("2026-11-30", 3200),
    tx("2026-11-24", 50000, "not_mine"), // customer cash must not change anything
  ];
  const swing = learnSwingFromTransactions({ transactions, todayISO: "2026-12-09", dailyEssentialCostPaise: DAY, profileProtectionDays: 7 });
  assert.equal(swing.slowWeekTargetPaise, r(4500));
  const pattern = analyzeWeekPattern({
    transactions,
    todayISO: "2026-12-09",
    dailyEssentialCostPaise: DAY,
    safeToSpendThisWeekPaise: 0,
    shortfallBeforeNextIncomePaise: 0,
    slowWeekPotBalancePaise: 0,
  });
  assert.equal(pattern.status, "ready");
  assert.equal(pattern.targetPaise, r(4500));
  assert.equal(pattern.normalWeekPaise, r(3000));
});
