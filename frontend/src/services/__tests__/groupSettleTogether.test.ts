import { test } from "node:test";
import assert from "node:assert/strict";
import { allocateGroupSettlement } from "../groupExpenses";
import { groupSharesByPerson } from "../../owed/groupShares";
import { calculateGroupCashAndBalances } from "../../engine/groupSplitEngine";
import type { GroupExpense, GroupExpenseSplit, Person } from "../../types/contracts";

const split = (id: string, over: Partial<GroupExpenseSplit>): GroupExpenseSplit =>
  ({
    id,
    user_id: "u",
    group_expense_id: "e1",
    is_self: true,
    person_id: null,
    direction: "you_owe",
    share_amount_paise: 10000,
    remaining_amount_paise: 10000,
    status: "active",
    created_at: "2026-12-20T10:00:00Z",
    updated_at: "2026-12-20T10:00:00Z",
    ...over,
  }) as GroupExpenseSplit;

const expense = (id: string, payer: string | null): GroupExpense =>
  ({ id, paid_by_self: payer === null, paid_by_person_id: payer }) as GroupExpense;

const people = [{ id: "ravi", name: "Ravi" }, { id: "asha", name: "Asha" }] as Person[];

test("shares you owe are grouped under the person who paid; owed-to-you under the member", () => {
  const rows = groupSharesByPerson(
    [
      split("s1", { group_expense_id: "food", remaining_amount_paise: 30000 }),
      split("s2", { group_expense_id: "travel", remaining_amount_paise: 12000 }),
      split("s3", { group_expense_id: "mine", direction: "they_owe", person_id: "asha", is_self: false, remaining_amount_paise: 5000 }),
      split("s4", { group_expense_id: "food", status: "settled", remaining_amount_paise: 0 }),
    ],
    [expense("food", "ravi"), expense("travel", "ravi"), expense("mine", null)],
    people
  );
  assert.deepEqual(
    rows.map((r) => [r.personName, r.direction, r.remainingPaise, r.splits.length]),
    [["Ravi", "you_owe", 42000, 2], ["Asha", "they_owe", 5000, 1]]
  );
});

test("one payment is spread over a person's shares, oldest first", () => {
  const a = split("a", { remaining_amount_paise: 30000, created_at: "2026-12-20T10:00:00Z" });
  const b = split("b", { remaining_amount_paise: 12000, created_at: "2026-12-21T10:00:00Z" });
  assert.deepEqual(allocateGroupSettlement([b, a], 42000).map((p) => [p.split.id, p.amountPaise]), [["a", 30000], ["b", 12000]]);
  assert.deepEqual(allocateGroupSettlement([b, a], 35000).map((p) => [p.split.id, p.amountPaise]), [["a", 30000], ["b", 5000]]);
  assert.throws(() => allocateGroupSettlement([a, b], 42001), /more than/);
  assert.throws(() => allocateGroupSettlement([a], 0), /greater than/);
  assert.throws(() => allocateGroupSettlement([a, split("c", { direction: "they_owe" })], 100), /separately/);
});

test("group repayments marked cash or UPI move cash or bank; unmarked ones stay not marked", () => {
  const s = calculateGroupCashAndBalances({
    groupSplits: [],
    groupSettlements: [
      { id: "g1", groupExpenseSplitId: "a", direction: "repayment_out", amountPaise: 30000, settledAt: "2026-12-31T12:00:00Z", createdAt: "2026-12-31T12:00:00Z", paymentMode: "cash" },
      { id: "g2", groupExpenseSplitId: "b", direction: "repayment_out", amountPaise: 12000, settledAt: "2026-12-31T12:00:00Z", createdAt: "2026-12-31T12:00:00Z", paymentMode: "upi" },
      { id: "g3", groupExpenseSplitId: "c", direction: "repayment_in", amountPaise: 5000, settledAt: "2026-12-31T12:00:00Z", createdAt: "2026-12-31T12:00:00Z", paymentMode: null },
    ],
    checkedAt: "2026-12-30T00:00:00Z",
  });
  assert.equal(s.netCashDeltaSinceCheckinPaise, -37000);
  assert.deepEqual(s.cashDeltaByMethod, { cashPaise: -30000, bankPaise: -12000, unmarkedPaise: 5000 });
});

test("spoken replies stop asking Sarvam after a lasting failure, not after a passing one", async () => {
  const { isLastingTtsFailure } = await import("../tts");
  assert.equal(isLastingTtsFailure(502, { error: "Sarvam TTS error (402).", retryable: false }), true);
  assert.equal(isLastingTtsFailure(429, { code: "RATE_LIMITED" }), true);
  assert.equal(isLastingTtsFailure(502, { error: "Sarvam TTS error (503).", retryable: true }), false);
  assert.equal(isLastingTtsFailure(503, { code: "RATE_LIMIT_UNAVAILABLE" }), false);
});
