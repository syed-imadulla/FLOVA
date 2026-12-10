import test from "node:test";
import assert from "node:assert/strict";
import { summarizeLoan, summarizeLoans } from "../../owed/loanSummary";
import { owedTotals } from "../../owed/owedTotals";
import { monthDebtProgress } from "../../stability/debtProgress";
import { validateNewLoan } from "../loans";
import { classifyMoneyMovementClause } from "../../voice/moneyMovement";
import { calculateSafeToSpend } from "../../engine";
import type { LoanKisht, LoanWithKisht, RunwayInput } from "../../types/contracts";

function loan(id: string, kisht: Array<Partial<LoanKisht>>, o: Partial<LoanWithKisht> = {}): LoanWithKisht {
  return {
    id,
    user_id: "u1",
    lender_name: "Bajaj Finance",
    lender_kind: "finance",
    title: "Bike",
    kisht_every: "month",
    taken_on: null,
    status: "active",
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    kisht: kisht.map((k, i) => ({
      id: `${id}-k${i}`,
      loanId: id,
      amountPaise: 320000,
      dueDate: `2027-${String(i + 1).padStart(2, "0")}-05`,
      status: "upcoming",
      paidOn: null,
      ...k,
    })),
    ...o,
  };
}

const twelve = () => loan("bike", Array.from({ length: 12 }, () => ({})));

test("summarizeLoan: ₹38,400 left, 12 kisht left, next is the earliest upcoming", () => {
  const s = summarizeLoan(twelve(), "2026-12-10");
  assert.equal(s.leftPaise, 3840000);
  assert.equal(s.kishtLeft, 12);
  assert.equal(s.nextDue, "2027-01-05");
  assert.equal(s.nextKishtPaise, 320000);
  assert.equal(s.paidPercent, 0);
});

test("summarizeLoan: paid this month counts only kisht paid in this calendar month", () => {
  const l = loan("b", [
    { status: "paid", paidOn: "2026-11-30", dueDate: "2026-11-30" },
    { status: "paid", paidOn: "2026-12-01", dueDate: "2026-12-05" },
    { status: "upcoming", dueDate: "2027-01-05" },
    { status: "cancelled", dueDate: "2027-02-05" },
  ]);
  const s = summarizeLoan(l, "2026-12-10");
  assert.equal(s.paidThisMonthPaise, 320000);
  assert.equal(s.kishtLeft, 1);
  assert.equal(s.kishtPaid, 2);
  assert.equal(s.paidPercent, 66);
});

test("summarizeLoans: closed loans are not counted as still to give", () => {
  const t = summarizeLoans([twelve(), loan("old", [{}], { status: "closed" })], "2026-12-10");
  assert.equal(t.leftPaise, 3840000);
  assert.equal(t.activeCount, 1);
});

test("owedTotals: still to give includes loan kisht left", () => {
  const t = owedTotals([], [], [twelve()], "2026-12-10");
  assert.equal(t.givePaise, 3840000);
  assert.equal(t.loanGivePaise, 3840000);
  assert.equal(t.activeLoanCount, 1);
  assert.equal(owedTotals([], []).givePaise, 0);
});

test("monthDebtProgress: a loan taken this month counts as 'took'; an old one does not; paid kisht count as 'gave back'", () => {
  const fresh = loan("new", [{ status: "paid", paidOn: "2026-12-08", amountPaise: 100000 }, { amountPaise: 100000 }], { taken_on: "2026-12-02" });
  const old = twelve();
  old.kisht[0] = { ...old.kisht[0], status: "paid", paidOn: "2026-12-05" };
  const res = monthDebtProgress({ peerDebts: [], settlements: [], todayISO: "2026-12-10", loans: [fresh, old] });
  assert.equal(res.borrowedPaise, 200000);
  assert.equal(res.repaidPaise, 100000 + 320000);
  assert.equal(res.owedNowPaise, 100000 + 11 * 320000);
});

test("validateNewLoan: refuses 0 or >120 kisht and kisht above ₹10 lakh", () => {
  const ok = { lenderName: "SBI", lenderKind: "bank" as const, title: "Bike", kishtPaise: 320000, kishtLeft: 12, nextDue: "2027-01-05", kishtEvery: "month" as const };
  assert.equal(validateNewLoan(ok), null);
  assert.ok(validateNewLoan({ ...ok, kishtLeft: 0 }));
  assert.ok(validateNewLoan({ ...ok, kishtLeft: 121 }));
  assert.ok(validateNewLoan({ ...ok, kishtPaise: 100_000_001 }));
  assert.ok(validateNewLoan({ ...ok, lenderName: " " }));
});

test("voice: 'kisht' in Hinglish is an EMI payment, never udhaar", () => {
  assert.equal(classifyMoneyMovementClause("bike ki kisht di 3200"), null);
  assert.equal(classifyMoneyMovementClause("Bajaj ki kist bhari"), null);
});

test("engine (unchanged): a 12 × ₹3,200 loan holds back only the kisht due in the window, adds no cash", () => {
  const base: RunwayInput = {
    profile: { workProfile: "delivery", payoutPattern: "daily", incomeVariability: "variable", handlesCod: false, dailyLivingEstimate: 0, dailyWorkEstimate: 0, safeRunwayBuffer: 0 },
    latestCheckin: { cash: 500000, bank: 500000, notMine: 0, checkedAt: "2026-12-10T08:00:00Z" },
    transactionsSinceCheckin: [],
    payouts: [],
    commitments: [],
    peerDebts: [],
    debtSettlements: [],
    groupSplits: [],
    groupSettlements: [],
  };
  // One kisht a month starting 15 Dec: the way create_loan stores them (non-repeating debt rows).
  const kisht = Array.from({ length: 12 }, (_, i) => ({
    id: `k${i}`,
    title: "Bike kisht",
    amount: 320000,
    dueDate: i === 0 ? "2026-12-15" : `2027-${String(i).padStart(2, "0")}-15`,
    kind: "debt" as const,
  }));
  const without = calculateSafeToSpend({ runwayInput: base, todayISO: "2026-12-10" });
  const withLoan = calculateSafeToSpend({ runwayInput: { ...base, commitments: kisht }, todayISO: "2026-12-10" });
  assert.equal(withLoan.confirmedAvailableCashPaise, without.confirmedAvailableCashPaise, "no cash added");
  assert.equal(withLoan.inputs.upcomingCommitmentsMonthPaise, 320000, "only December's kisht is held back this month");
  assert.equal(withLoan.inputs.upcomingCommitmentsWeekPaise, 320000);
  assert.equal(
    (without.remainingMonthlyAllowancePaise ?? 0) - (withLoan.remainingMonthlyAllowancePaise ?? 0),
    320000,
    "month allowance drops by one kisht, not ₹38,400"
  );
});
