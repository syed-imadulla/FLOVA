// Phone test (12 Dec 2026): ₹1,180 in hand, ₹500 udhaar due in 3 days, ₹4,000 rent due in
// 16 days, paid every day. "You can spend today" said ₹590 and kept nothing for either.
// Now: udhaar you owe is kept in full; later bills keep a daily share for each planning day.
// Generic fixtures; no amounts are hardcoded in the app.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateSafeToSpend } from "../../engine/safeToSpend";
import { buildSpendPlanInputs } from "../../app/spendPlanInputs";
import { buildSpendExplanation } from "../../app/spendExplanation";
import type { PeerDebtEngineItem, RunwayInput } from "../../types/contracts";

const TODAY = "2026-12-12";
const debt = (paise: number, due: string | null, name = "Uday"): PeerDebtEngineItem => ({
  id: `d-${name}`, personId: `p-${name}`, personName: name, direction: "you_owe",
  totalAmountPaise: paise, remainingAmountPaise: paise, status: "active", dueDate: due, createdAt: "2026-12-12T10:00:00Z",
});
const bill = (title: string, paise: number, due: string) => ({ id: `b-${title}-${due}`, title, amount: paise, dueDate: due, kind: "bill" as const });

function input(rest: Partial<RunwayInput> = {}, cash = 118000): RunwayInput {
  return {
    profile: {
      workProfile: "other", payoutPattern: "daily", incomeVariability: "regular",
      dailyLivingEstimate: null, dailyWorkEstimate: null, safeRunwayBuffer: null,
    },
    latestCheckin: { cash: 0, bank: cash, notMine: 0, checkedAt: "2026-12-12T08:00:00Z" },
    transactionsSinceCheckin: [],
    payouts: [],
    commitments: [],
    ...rest,
  };
}

function spend(runwayInput: RunwayInput) {
  const { rhythm: _r, slowPeriods: _s, ...plan } = buildSpendPlanInputs({ runwayInput, transactions: [], wishGoals: [], todayISO: TODAY });
  return calculateSafeToSpend({ runwayInput, todayISO: TODAY, ...plan });
}

describe("The phone case: udhaar due in 3 days and rent in 16 days", () => {
  const runwayInput = input({ peerDebts: [debt(50000, "2026-12-15")], commitments: [bill("Rent", 400000, "2026-12-28")] });
  const r = spend(runwayInput);
  const cash = r.confirmedAvailableCashPaise!;

  it("plans 2 days, keeps a 2-day share of Uday (due in 3 days) and of rent", () => {
    assert.equal(r.planningHorizonDays, 2);
    assert.equal(r.breakdown?.debtKeptPaise, 33400); // ₹500 ÷ 3 days = ₹167 a day × 2
    assert.equal(r.breakdown?.billSharePaise, 50000); // ₹4,000 ÷ 16 days = ₹250 a day × 2
    assert.deepEqual(r.breakdown?.billShares?.[0], { title: "Rent", dueDate: "2026-12-28", amountPaise: 400000, perDayPaise: 25000, keptPaise: 50000 });
  });

  it("today's number is what is left, over 2 days", () => {
    assert.equal(r.safeToSpendUntilNextIncomePaise, cash - 33400 - 50000);
    assert.equal(r.dailySpendingAllowancePaise, Math.floor((cash - 83400) / 2));
  });

  it("the Why sheet names Uday with the date and explains the rent share", () => {
    const why = buildSpendExplanation({ breakdown: r.breakdown!, dailyAllowancePaise: r.dailySpendingAllowancePaise, usualDailyPaise: null, usualFrom: null });
    assert.ok(why.rows.some((x) => x.label === "Kept for Uday (₹500 due 15 Dec, daily share)" && x.amountPaise === 33400 && x.kind === "minus"));
    assert.ok(why.rows.some((x) => x.label === "Kept for bills due later (filling up daily)" && x.amountPaise === 50000));
    assert.deepEqual(why.billLines, ["Rent ₹4,000 is due 28 Dec, so ₹250 a day is kept for it."]);
    assert.equal(why.debtLaterLine, "Uday ₹500 is due 15 Dec, so ₹167 a day is kept for it.");
    assert.equal(why.shortLine, null);
  });
});

describe("Udhaar you owe is kept in full", () => {
  it("with no date too", () => {
    const r = spend(input({ peerDebts: [debt(30000, null, "Ravi")] }));
    assert.equal(r.breakdown?.debtKeptPaise, 30000);
    assert.equal(r.breakdown?.debtLines?.[0]?.dueDate, null);
  });
  it("money others owe you is not kept (and not counted as yours)", () => {
    const theyOwe: PeerDebtEngineItem = { ...debt(20000, "2026-12-14", "Asha"), direction: "they_owe" };
    const r = spend(input({ peerDebts: [theyOwe] }));
    assert.equal(r.breakdown?.debtKeptPaise, 0);
    assert.equal(r.breakdown?.debtLines?.length, 0);
  });
});

describe("Bill daily share", () => {
  it("rounds the daily share up to the rupee", () => {
    const r = spend(input({ commitments: [bill("Phone", 100000, "2026-12-15")] })); // ₹1,000 ÷ 3 days
    assert.equal(r.breakdown?.billShares?.[0]?.perDayPaise, 33400);
    assert.equal(r.breakdown?.billSharePaise, 66800);
  });
  it("never keeps more than the bill", () => {
    const r = spend(input({ commitments: [bill("Tiny", 100, "2026-12-15")] }));
    assert.equal(r.breakdown?.billSharePaise, 100);
  });
  it("bills inside the planning window are kept in full, not shared", () => {
    const r = spend(input({ commitments: [bill("Gas", 90000, "2026-12-13")] }));
    assert.equal(r.breakdown?.billsPaise, 90000);
    assert.equal(r.breakdown?.billSharePaise, 0);
  });
  it("bills more than 31 days away are not kept yet", () => {
    const r = spend(input({ commitments: [bill("Fees", 500000, "2027-01-20")] }));
    assert.equal(r.breakdown?.billSharePaise, 0);
  });
  it("is off unless asked for (other callers unchanged)", () => {
    const runwayInput = input({ commitments: [bill("Rent", 400000, "2026-12-28")] });
    const r = calculateSafeToSpend({ runwayInput, todayISO: TODAY });
    assert.equal(r.breakdown?.billSharePaise, 0);
  });
});

describe("Udhaar due later is shared over the days, like bills (₹1,000 from Uday, pay back in a week)", () => {
  const runwayInput = input({ peerDebts: [debt(100000, "2026-12-19")] }); // 7 days away, 2 planning days
  const r = spend(runwayInput);
  it("keeps ₹143 a day × 2 days, not all ₹1,000 today", () => {
    assert.equal(r.breakdown?.debtKeptPaise, 28600);
    assert.deepEqual(r.breakdown?.debtLines?.[0], { name: "Uday", dueDate: "2026-12-19", keptPaise: 28600, perDayPaise: 14300, owedPaise: 100000 });
    assert.equal(r.dailySpendingAllowancePaise, Math.floor((r.confirmedAvailableCashPaise! - 28600) / 2));
  });
  it("due before money comes, overdue, or with no date: still kept in full", () => {
    assert.equal(spend(input({ peerDebts: [debt(100000, "2026-12-13")] })).breakdown?.debtKeptPaise, 100000);
    assert.equal(spend(input({ peerDebts: [debt(100000, "2026-12-01")] })).breakdown?.debtKeptPaise, 100000);
    assert.equal(spend(input({ peerDebts: [debt(100000, null)] })).breakdown?.debtKeptPaise, 100000);
  });
  it("other callers that ask for 'all' are unchanged", () => {
    const { rhythm: _r, slowPeriods: _s, ...plan } = buildSpendPlanInputs({ runwayInput, transactions: [], wishGoals: [], todayISO: TODAY });
    assert.equal(calculateSafeToSpend({ runwayInput, todayISO: TODAY, ...plan, debtReserve: "all" }).breakdown?.debtKeptPaise, 100000);
  });
});

describe("Not enough money for what is kept", () => {
  it("today is ₹0, the gap is shown, and no balance changes", () => {
    const runwayInput = input({ peerDebts: [debt(100000, "2026-12-13")], commitments: [bill("Rent", 400000, "2026-12-28")] }, 30000);
    const r = spend(runwayInput);
    assert.equal(r.dailySpendingAllowancePaise, 0);
    assert.ok((r.breakdown?.shortfallPaise ?? 0) > 0);
    const why = buildSpendExplanation({ breakdown: r.breakdown!, dailyAllowancePaise: r.dailySpendingAllowancePaise, usualDailyPaise: null, usualFrom: null });
    assert.match(why.shortLine ?? "", /more is needed/);
  });
});

describe("Shared inputs used by Home, Ask FLOVA and reminders", () => {
  it("share udhaar due later like bills, and turn on bill shares", () => {
    const plan = buildSpendPlanInputs({ runwayInput: input(), transactions: [], wishGoals: [], todayISO: TODAY });
    assert.equal(plan.debtReserve, "share");
    assert.equal(plan.billDailyShare, true);
  });
});

describe("FLOVA says agrees with the spend number", async () => {
  const { composeFinancialIntelligence } = await import("../../app/financialIntelligence");
  const { buildAdvisorBriefing } = await import("../../app/financialAdvisor");
  it("says the udhaar is already kept, not 'set aside ₹X today'", () => {
    const runwayInput = input({ peerDebts: [debt(50000, "2026-12-15")] });
    const { rhythm: _r, slowPeriods: _s, ...plan } = buildSpendPlanInputs({ runwayInput, transactions: [], wishGoals: [], todayISO: TODAY });
    const snapshot = composeFinancialIntelligence({ runwayInput, todayISO: TODAY, creditorNamesById: { "p-Uday": "Uday" }, ...plan });
    const tip = buildAdvisorBriefing(snapshot).nextBestAction;
    assert.doesNotMatch(tip, /^Set aside/);
    // Home shows only the first sentence: the date must be in it.
    assert.match(tip.slice(0, tip.indexOf(".") + 1), /^₹167 a day towards ₹500 for Uday \(due 15 Dec\) is kept aside/);
  });

  it("names each due date, not one date for all (phone 13 Dec: ₹50 + ₹50 due 15 Dec, ₹1,000 due 20 Dec)", () => {
    const d = (id: string, paise: number, due: string): PeerDebtEngineItem => ({ ...debt(paise, due), id });
    const runwayInput = input({ peerDebts: [d("a", 5000, "2026-12-15"), d("b", 5000, "2026-12-15"), d("c", 100000, "2026-12-20")] });
    const { rhythm: _r, slowPeriods: _s, ...plan } = buildSpendPlanInputs({ runwayInput, transactions: [], wishGoals: [], todayISO: TODAY });
    const snapshot = composeFinancialIntelligence({ runwayInput, todayISO: TODAY, creditorNamesById: { "p-Uday": "Uday" }, ...plan });
    const tip = buildAdvisorBriefing(snapshot).nextBestAction;
    assert.equal(tip, "₹34 a day towards ₹100 for Uday (due 15 Dec) and ₹125 a day towards ₹1,000 (due 20 Dec) are kept aside, so today's amount does not use them.");
  });
});
