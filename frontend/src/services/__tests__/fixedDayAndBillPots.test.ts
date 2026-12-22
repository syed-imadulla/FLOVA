// Phone test (22 Dec 2026): earned ₹100, spent ₹28 then ₹65, bills ₹59 (29 Dec) and ₹99 (11 Jan).
// "You can spend today" said ₹44, then ₹9 after spending ₹65: the number was worked out again
// from the money left, so spending ₹65 lowered it by only ₹35 and nobody could tell why.
// Now: today's number is a fixed limit that spending counts down, and later bills fill up a pot
// from the day they were added. Generic fixtures; no amounts are hardcoded in the app.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateSafeToSpend } from "../../engine/safeToSpend";
import { buildSpendPlanInputs } from "../../app/spendPlanInputs";
import { buildSpendExplanation } from "../../app/spendExplanation";
import { expandUpcomingCommitments } from "../recurrence";
import { runAgents } from "../../ai/agents/agents";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { composeFallbackAnswer } from "../../ai/agents/fallbackComposer";
import type { Commitment, RunwayInput } from "../../types/contracts";

const TODAY = "2026-12-22";
type Tx = RunwayInput["transactionsSinceCheckin"][number];
const tx = (type: "income" | "expense", paise: number, at: string, date = TODAY): Tx => ({
  id: `t-${type}-${paise}-${at}`, type, amount: paise, ownership: "mine", expenseType: type === "expense" ? "living" : null,
  inflowCategory: type === "income" ? "earned" : null, paymentMethod: "upi", payoutId: null, date, createdAt: `${date}T${at}:00Z`,
});
const bill = (title: string, paise: number, due: string, startDate: string | null = null) => ({
  id: `b-${title}`, title, amount: paise, dueDate: due, kind: "bill" as const, startDate,
});

function input(rest: Partial<RunwayInput> = {}): RunwayInput {
  return {
    profile: {
      workProfile: "other", payoutPattern: "daily", incomeVariability: "regular",
      dailyLivingEstimate: null, dailyWorkEstimate: null, safeRunwayBuffer: null,
    },
    latestCheckin: { cash: 0, bank: 4000, notMine: 0, checkedAt: "2026-12-22T02:00:00Z" },
    transactionsSinceCheckin: [],
    payouts: [],
    commitments: [bill("Bill", 5900, "2026-12-29"), bill("Upcoming bill", 9900, "2027-01-11")],
    ...rest,
  };
}

function spend(runwayInput: RunwayInput) {
  const { rhythm: _r, slowPeriods: _s, ...plan } = buildSpendPlanInputs({ runwayInput, transactions: [], wishGoals: [], todayISO: TODAY });
  return calculateSafeToSpend({ runwayInput, todayISO: TODAY, ...plan });
}

const earned = tx("income", 10000, "04:00");
// ₹140 before spending; bills keep ₹18 + ₹10 = ₹28; ₹112 over 2 days = ₹56 for today.
const LIMIT = 5600;

describe("Today's number is a fixed limit that spending counts down", () => {
  it("before any spending, the number is the day's limit", () => {
    const r = spend(input({ transactionsSinceCheckin: [earned] }));
    assert.equal(r.dailySpendingAllowancePaise, LIMIT);
    assert.deepEqual(r.today, { limitPaise: LIMIT, spentPaise: 0, leftPaise: LIMIT, overPaise: 0, tomorrowLessPaise: 0 });
  });

  it("spending ₹28 lowers it by exactly ₹28", () => {
    const r = spend(input({ transactionsSinceCheckin: [earned, tx("expense", 2800, "05:00")] }));
    assert.equal(r.today?.limitPaise, LIMIT);
    assert.equal(r.today?.spentPaise, 2800);
    assert.equal(r.dailySpendingAllowancePaise, LIMIT - 2800);
  });

  it("the phone case: ₹93 spent against ₹56 is ₹37 over, shown plainly, and nothing goes below 0", () => {
    const r = spend(input({ transactionsSinceCheckin: [earned, tx("expense", 2800, "05:00"), tx("expense", 6500, "12:00")] }));
    assert.equal(r.confirmedAvailableCashPaise, 4700);
    assert.deepEqual(r.today, { limitPaise: LIMIT, spentPaise: 9300, leftPaise: 0, overPaise: 3700, tomorrowLessPaise: 1900 });
    assert.equal(r.dailySpendingAllowancePaise, 0);
    const why = buildSpendExplanation({ breakdown: r.breakdown!, dailyAllowancePaise: r.dailySpendingAllowancePaise, usualDailyPaise: null, usualFrom: null });
    assert.equal(why.rows[0].label, "You had today, before spending (cash + bank, yours)");
    assert.equal(why.rows[0].amountPaise, 14000);
    assert.equal(
      why.todayLine,
      "Today's limit was ₹56. You spent ₹93, ₹37 more than that. It comes out of the coming days, so tomorrow will be about ₹19 lower."
    );
    assert.match(why.daysLine, /That is ₹56 a day\./);
  });

  it("money coming in later today raises the limit", () => {
    const r = spend(input({ transactionsSinceCheckin: [earned, tx("expense", 2800, "05:00"), tx("income", 4000, "09:00")] }));
    assert.equal(r.today?.limitPaise, LIMIT + 2000);
    assert.equal(r.dailySpendingAllowancePaise, LIMIT + 2000 - 2800);
  });

  it("paying a bill marked paid today is not counted as spending", () => {
    const r = spend(
      input({
        transactionsSinceCheckin: [earned, tx("expense", 5900, "05:00")],
        commitments: [bill("Upcoming bill", 9900, "2027-01-11")],
        billsPaidToday: [{ amount: 5900 }],
      })
    );
    assert.equal(r.today?.spentPaise, 0);
    // ₹81 left after the bill, ₹10 kept for the other bill, over 2 days.
    assert.equal(r.dailySpendingAllowancePaise, Math.floor((8100 - 1000) / 2));
  });

  it("udhaar paid back is not spending either (it is not an expense entry)", () => {
    const r = spend(input({ transactionsSinceCheckin: [earned] }));
    assert.equal(r.today?.spentPaise, 0);
  });

  it("off by default: other callers keep the plain number", () => {
    const runwayInput = input({ transactionsSinceCheckin: [earned, tx("expense", 2800, "05:00")] });
    const r = calculateSafeToSpend({ runwayInput, todayISO: TODAY });
    assert.equal(r.today, undefined);
  });
});

describe("Later bills fill up a pot from the day they were added", () => {
  it("a bill added 21 days ago keeps what it has filled so far, not only 2 days' share", () => {
    // ₹3,000 added 1 Dec, due 31 Dec: 30 days at ₹100 a day; by tomorrow 23 days = ₹2,300.
    const r = spend(input({ latestCheckin: { cash: 0, bank: 500000, notMine: 0, checkedAt: "2026-12-22T02:00:00Z" }, commitments: [bill("Rent", 300000, "2026-12-31", "2026-12-01")] }));
    assert.deepEqual(r.breakdown?.billShares?.[0], {
      title: "Rent", dueDate: "2026-12-31", amountPaise: 300000, perDayPaise: 10000, keptPaise: 230000, startDate: "2026-12-01",
    });
    const why = buildSpendExplanation({ breakdown: r.breakdown!, dailyAllowancePaise: r.dailySpendingAllowancePaise, usualDailyPaise: null, usualFrom: null });
    assert.deepEqual(why.billLines, ["Rent ₹3,000 is due 31 Dec. Since 1 Dec, ₹100 a day goes into it, so ₹2,300 of it is kept now."]);
  });

  it("a bill added today keeps the plain daily share, as before", () => {
    const r = spend(input({ transactionsSinceCheckin: [earned] }));
    assert.deepEqual(r.breakdown?.billShares?.map((b) => [b.keptPaise, b.perDayPaise, b.startDate]), [
      [1800, 900, undefined],
      [1000, 500, undefined],
    ]);
  });

  it("never keeps less than the plain share when the bill was added recently", () => {
    // Added yesterday, due in 2 weeks: the pot is still small, so the plain 2-day share is kept.
    const r = spend(input({ latestCheckin: { cash: 0, bank: 500000, notMine: 0, checkedAt: "2026-12-22T02:00:00Z" }, commitments: [bill("Fees", 150000, "2027-01-05", "2026-12-21")] }));
    const line = r.breakdown!.billShares![0];
    assert.ok(line.keptPaise >= Math.ceil(150000 / 14 / 100) * 100 * 2);
  });
});

describe("Bills get their start day from when they were added", () => {
  const row = (over: Partial<Commitment>): Commitment => ({
    id: "c1", user_id: "u", title: "Rent", amount: "3000", due_date: "2026-12-31", category: "rent", kind: "bill", status: "upcoming",
    repeat_unit: null, repeat_every: null, series_id: null, series_start: null, created_at: "2026-12-01T06:00:00Z", updated_at: "2026-12-01T06:00:00Z",
    ...over,
  });

  it("a stored bill starts on the day it was added", () => {
    const [c] = expandUpcomingCommitments([row({})], TODAY);
    assert.equal(c.startDate, "2026-12-01");
  });

  it("a later repeat of a monthly bill starts on the previous due day", () => {
    const out = expandUpcomingCommitments([row({ repeat_unit: "month", repeat_every: 1, series_id: "s1", series_start: "2026-12-31" })], TODAY);
    const next = out.find((c) => c.projected);
    assert.equal(next?.dueDate, "2027-01-31");
    assert.equal(next?.startDate, "2026-12-31");
  });

  it("a bill added after its due day gets no start day", () => {
    const [c] = expandUpcomingCommitments([row({ created_at: "2027-01-02T06:00:00Z" })], TODAY);
    assert.equal(c.startDate, null);
  });
});

describe("Ask FLOVA's bill tip uses the same pot as the spend number", () => {
  // ₹59 added 19 Dec, due 29 Dec: ₹6 a day goes into it; ₹30 kept by tomorrow (as on the phone).
  const runwayInput = input({
    transactionsSinceCheckin: [earned],
    commitments: [bill("Bill", 5900, "2026-12-29", "2026-12-19")],
  });
  const { rhythm: _r, slowPeriods: _s, ...plan } = buildSpendPlanInputs({ runwayInput, transactions: [], wishGoals: [], todayISO: TODAY });
  const snapshot = composeFinancialIntelligence({ runwayInput, monthTransactions: [], historyTransactions: [], todayISO: TODAY, ...plan });
  const facts = runAgents(["future"], { snapshot, runwayInput, transactions: [], todayISO: TODAY }).flatMap((r) => r.facts);
  const get = (id: string) => facts.find((f) => f.id === id);

  it("the daily amount and what is kept match the sheet, not the plain ₹9 split", () => {
    assert.equal(get("future.next1.daily_aside")?.paise, 600);
    assert.equal(get("future.next1.kept_now")?.paise, 3000);
  });

  it("the plain answer says the same", () => {
    const reports = runAgents(["future"], { snapshot, runwayInput, transactions: [], todayISO: TODAY });
    assert.match(composeFallbackAnswer("When is my next bill?", reports), /₹6 a day goes into it; ₹30 is already kept aside\./);
  });

  it("a bill not in the spend number keeps the plain split", () => {
    const ri = input({ commitments: [bill("Bill", 5900, "2026-12-29")] });
    const snap = composeFinancialIntelligence({ runwayInput: ri, monthTransactions: [], historyTransactions: [], todayISO: TODAY });
    const f = runAgents(["future"], { snapshot: snap, runwayInput: ri, transactions: [], todayISO: TODAY }).flatMap((r) => r.facts);
    assert.equal(f.find((x) => x.id === "future.next1.daily_aside")?.paise, 900);
    assert.equal(f.find((x) => x.id === "future.next1.kept_now"), undefined);
  });
});
