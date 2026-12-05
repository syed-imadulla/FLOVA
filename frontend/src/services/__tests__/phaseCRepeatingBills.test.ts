// FLOVA Phase C | Repeating bills: date rules, planning projection, agent facts.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runAgents } from "../../ai/agents/agents";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { expandUpcomingCommitments, nextDue, occurrence, repeatLabel } from "../recurrence";
import type { Commitment, RunwayInput } from "../../types/contracts";

const TODAY = "2027-01-20";

function bill(o: Partial<Commitment> & Pick<Commitment, "id" | "title" | "amount" | "due_date">): Commitment {
  return {
    user_id: "u1", category: "other", kind: "bill", status: "upcoming",
    repeat_unit: null, repeat_every: null, series_id: null, series_start: null,
    created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:00:00Z", ...o,
  };
}

describe("Phase C: repeat dates (same rule as the database)", () => {
  it("does not drift at month end", () => {
    const r = { unit: "month" as const, every: 1 };
    assert.equal(nextDue("2027-01-31", r, "2027-01-31"), "2027-02-28");
    assert.equal(nextDue("2027-01-31", r, "2027-02-28"), "2027-03-31");
    assert.equal(occurrence("2028-01-31", r, 1), "2028-02-29", "leap year");
  });
  it("handles weeks, school terms and years", () => {
    assert.equal(nextDue("2027-01-04", { unit: "week", every: 1 }, "2027-01-04"), "2027-01-11");
    assert.equal(nextDue("2027-06-10", { unit: "month", every: 4 }, "2027-06-10"), "2027-10-10");
    assert.equal(nextDue("2026-11-08", { unit: "year", every: 1 }, "2026-11-08"), "2027-11-08");
  });
  it("says it plainly", () => {
    assert.equal(repeatLabel({ unit: "month", every: 1 }), "every month");
    assert.equal(repeatLabel({ unit: "month", every: 6 }), "every 6 months");
    assert.equal(repeatLabel(null), null);
  });
});

describe("Phase C: planning projection", () => {
  const rent = bill({ id: "r1", title: "Room rent", amount: "3000", due_date: "2027-01-31", repeat_unit: "month", repeat_every: 1, series_id: "s1", series_start: "2027-01-31" });

  it("adds later occurrences inside 45 days, marked as projected", () => {
    const out = expandUpcomingCommitments([rent], TODAY);
    assert.deepEqual(out.map((c) => [c.dueDate, !!c.projected]), [["2027-01-31", false], ["2027-02-28", true]]);
    assert.equal(out[1].id, "r1::2027-02-28");
    assert.equal(out[1].amount, 300000);
  });

  it("never counts a date twice when the next row is already stored", () => {
    const next = bill({ ...rent, id: "r2", due_date: "2027-02-28" });
    const out = expandUpcomingCommitments([rent, next], TODAY);
    assert.equal(out.filter((c) => c.dueDate === "2027-02-28").length, 1);
    assert.equal(out.find((c) => c.dueDate === "2027-02-28")!.projected, undefined);
  });

  it("leaves one-time, paid and cancelled bills alone", () => {
    const once = bill({ id: "o1", title: "Repair", amount: "800", due_date: "2027-01-25" });
    const paid = bill({ ...rent, id: "p1", status: "paid" });
    const out = expandUpcomingCommitments([once, paid], TODAY);
    assert.deepEqual(out.map((c) => c.id), ["o1"]);
  });

  it("projects weekly bills several times and stops at the window", () => {
    const tiffin = bill({ id: "w1", title: "Tiffin", amount: "350", due_date: "2027-01-22", repeat_unit: "week", repeat_every: 1, series_id: "s2", series_start: "2027-01-22" });
    const out = expandUpcomingCommitments([tiffin], TODAY);
    assert.equal(out.length, 7, "22 Jan plus 6 more weeks up to 6 Mar");
    assert.ok(out.every((c) => c.dueDate <= "2027-03-06"));
  });

  it("a school fee far away is stored once and not projected yet", () => {
    const fee = bill({ id: "f1", title: "School fee", amount: "4500", due_date: "2027-02-10", repeat_unit: "month", repeat_every: 6, series_id: "s3", series_start: "2027-02-10" });
    assert.equal(expandUpcomingCommitments([fee], TODAY).length, 1);
  });
});

describe("Phase C: the Future agent knows a bill repeats and how to be ready", () => {
  it("adds 'every month' and a daily set-aside for the next bill", () => {
    const runwayInput: RunwayInput = {
      profile: { workProfile: "delivery", payoutPattern: "weekly", dailyLivingEstimate: 20000, dailyWorkEstimate: 10000, safeRunwayBuffer: 0, incomeVariability: "variable" },
      latestCheckin: { cash: 500000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
      transactionsSinceCheckin: [],
      payouts: [],
      commitments: expandUpcomingCommitments(
        [bill({ id: "f1", title: "School fee", amount: "4500", due_date: "2027-01-30", repeat_unit: "month", repeat_every: 6, series_id: "s3", series_start: "2027-01-30" })],
        TODAY
      ),
      peerDebts: [],
      debtSettlements: [],
      groupSplits: [],
    };
    const snapshot = composeFinancialIntelligence({ runwayInput, monthTransactions: [], historyTransactions: [], todayISO: TODAY });
    const facts = runAgents(["future"], { snapshot, runwayInput, transactions: [], todayISO: TODAY }).flatMap((r) => r.facts);
    const get = (id: string) => facts.find((f) => f.id === id);
    assert.equal(get("future.next1.name")?.text, "School fee");
    assert.equal(get("future.next1.repeats")?.text, "every 6 months");
    assert.equal(get("future.next1.days_left")?.value, 10);
    assert.equal(get("future.next1.daily_aside")?.paise, 45000, "₹4,500 over 10 days = ₹450 a day");
  });
});
