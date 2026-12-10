import test from "node:test";
import assert from "node:assert/strict";
import { owedTotals } from "../../owed/owedTotals";
import { hubPathFromLegacyMoney } from "../../owed/udhaarPaths";
import { monthDebtProgress } from "../../stability/debtProgress";
import { formatSlowWeekAnswer, type SlowWeekStatusToolData } from "../../ai/financialTools";
import type { DebtSettlement, GroupExpenseSplit, PeerDebt } from "../../types/contracts";

function debt(id: string, o: Partial<PeerDebt> = {}): PeerDebt {
  return {
    id,
    user_id: "u1",
    person_id: "p1",
    direction: "you_owe",
    total_amount_paise: 200000,
    remaining_amount_paise: 200000,
    reason: null,
    status: "active",
    due_date: null,
    created_at: "2026-12-02T10:00:00Z",
    updated_at: "2026-12-02T10:00:00Z",
    ...o,
  };
}

function split(id: string, o: Partial<GroupExpenseSplit> = {}): GroupExpenseSplit {
  return {
    id,
    user_id: "u1",
    group_expense_id: "g1",
    is_self: true,
    person_id: null,
    direction: "you_owe",
    share_amount_paise: 30000,
    remaining_amount_paise: 30000,
    status: "active",
    created_at: "2026-12-03T10:00:00Z",
    updated_at: "2026-12-03T10:00:00Z",
    ...o,
  };
}

test("owedTotals: give and get are separate (people + group), never netted", () => {
  const t = owedTotals(
    [
      debt("ramesh", { remaining_amount_paise: 200000 }),
      debt("partly", { total_amount_paise: 100000, remaining_amount_paise: 40000, status: "partially_settled" }),
      debt("done", { remaining_amount_paise: 0, status: "settled" }),
      debt("suresh", { direction: "they_owe", total_amount_paise: 100000, remaining_amount_paise: 100000 }),
    ],
    [split("mine"), split("theirs", { direction: "they_owe", remaining_amount_paise: 15000 }), split("paid", { status: "settled", remaining_amount_paise: 0 })]
  );
  assert.equal(t.givePaise, 200000 + 40000 + 30000); // ₹2,700
  assert.equal(t.getPaise, 100000 + 15000); // ₹1,150
  assert.equal(t.groupGivePaise, 30000);
  assert.equal(t.groupGetPaise, 15000);
});

test("monthDebtProgress: still to give includes group shares; old udhaar dated last month is not 'taken this month'", () => {
  const prevTZ = process.env.TZ;
  process.env.TZ = "Asia/Kolkata";
  try {
    const debts = [
      // Taken in October, typed in today with "When was it?" = 15 Oct.
      debt("old", { total_amount_paise: 500000, remaining_amount_paise: 500000, created_at: "2026-10-15T12:00:00Z" }),
      debt("new", { total_amount_paise: 200000, remaining_amount_paise: 100000, created_at: "2026-12-05T12:00:00Z", status: "partially_settled" }),
    ];
    const settlements: DebtSettlement[] = [
      {
        id: "s1",
        user_id: "u1",
        debt_id: "new",
        direction: "repayment_out",
        amount_paise: 100000,
        settled_at: "2026-12-08T12:00:00Z",
        notes: null,
        created_at: "2026-12-08T12:00:00Z",
      } as DebtSettlement,
    ];
    const res = monthDebtProgress({ peerDebts: debts, settlements, todayISO: "2026-12-10", groupSplits: [split("trip")] });
    assert.equal(res.borrowedPaise, 200000); // only December's ₹2,000
    assert.equal(res.repaidPaise, 100000);
    assert.equal(res.owedNowPaise, 500000 + 100000 + 30000); // ₹6,300 incl. ₹300 group share

    const noGroup = monthDebtProgress({ peerDebts: debts, settlements, todayISO: "2026-12-10" });
    assert.equal(noGroup.owedNowPaise, 600000);
  } finally {
    if (prevTZ === undefined) delete process.env.TZ;
    else process.env.TZ = prevTZ;
  }
});

test("old /money links forward to the hub with their deep-link parameters", () => {
  assert.equal(hubPathFromLegacyMoney("?mode=borrow&personId=p1"), "/people?mode=borrow&personId=p1");
  assert.equal(hubPathFromLegacyMoney("?settle=d1"), "/people?settle=d1");
  assert.equal(hubPathFromLegacyMoney(""), "/people");
});

test("slow-week answer: took / gave back / still to give, in English and Hindi", () => {
  const base: SlowWeekStatusToolData = {
    status: "ready",
    savedPaise: 105000,
    targetPaise: 350000,
    coverDays: 2,
    percentReached: 30,
    normalWeekPaise: 305000,
    thisWeekEarnedPaise: 0,
    goodWeek: false,
    leanWeek: false,
    debtNetChangePaise: -80000,
    debtOwedNowPaise: 230000,
    debtBorrowedPaise: 200000,
    debtRepaidPaise: 120000,
  };
  const en = formatSlowWeekAnswer(base, "en");
  assert.match(en, /This month you took ₹2,000 and gave back ₹1,200\. Still to give: ₹2,300\./);
  assert.doesNotMatch(en, /Debt this month|owe nobody/);
  const hi = formatSlowWeekAnswer(base, "hi");
  assert.match(hi, /इस महीने ₹2,000 लिया, ₹1,200 लौटाया। देना है: ₹2,300।/);
  assert.doesNotMatch(hi, /उधार:/);

  const clear = formatSlowWeekAnswer({ ...base, debtOwedNowPaise: 0, debtBorrowedPaise: 0, debtRepaidPaise: 120000 }, "en");
  assert.match(clear, /Nothing left to give back\./);
  const quiet = formatSlowWeekAnswer({ ...base, debtOwedNowPaise: 0, debtBorrowedPaise: 0, debtRepaidPaise: 0 }, "en");
  assert.doesNotMatch(quiet, /give back|Still to give/);
});
