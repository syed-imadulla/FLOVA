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

test("plain English questions get English answers; Hinglish and short phrases keep the chosen language", async () => {
  const { resolveAnswerLanguage, looksEnglish } = await import("../askFlova");
  assert.equal(resolveAnswerLanguage("hi", "How much can I spend today?"), "en");
  assert.equal(resolveAnswerLanguage("hi", "I spent more than my limit today, what happens tomorrow?"), "en");
  assert.equal(resolveAnswerLanguage("hi", "Aaj main kitna kharch kar sakta hoon?"), "hi");
  assert.equal(resolveAnswerLanguage("ta", "How much?"), "ta");
  assert.equal(resolveAnswerLanguage("hi", "How much can I spend today?", "kn"), "kn");
  assert.equal(looksEnglish("ನಾನು how much spend today ಮಾಡಬಹುದು"), false);
});

test("over-limit questions go to the savings agent first", async () => {
  const { routeQuestion } = await import("../../ai/agents/router");
  assert.equal(routeQuestion("I spent more than my limit today, what happens tomorrow?")[0], "savings");
  assert.equal(routeQuestion("What if I go over today's limit?")[0], "savings");
});

test("voice: lent on a promise, paybacks both ways, settling group shares, saving into a named wish", async () => {
  const { detectVoiceActions } = await import("../../voice/voiceActions");
  const ctx = { hasActiveGoal: false, activeGoalId: null, activeGoalTitle: null };
  const one = (t: string) => detectVoiceActions(t, "2026-12-31", ctx).actions.map((a: any) => [a.kind, a.direction ?? null, a.person ?? null, a.amountPaise ?? null]);
  assert.deepEqual(one("I gave Ravi 500 rupees, he will return next week"), [["udhaar", "they_owe", "Ravi", 50000]]);
  assert.deepEqual(one("Ravi ko 500 diya, wapas dega"), [["udhaar", "they_owe", "Ravi", 50000]]);
  assert.deepEqual(one("Ravi gave back 200"), [["repay", "repayment_in", "Ravi", 20000]]);
  assert.deepEqual(one("I paid back Ravi 300 in cash"), [["repay", "repayment_out", "Ravi", 30000]]);
  assert.deepEqual(one("I settled my group share with Ravi 420 by UPI"), [["repay", "repayment_out", "Ravi", 42000]]);
  assert.deepEqual(one("Put 200 in my phone wish"), [["saving", null, null, 20000]]);
  assert.deepEqual(one("I gave Ravi 500 for his bike"), []);
});

test("English statements also get English prompts; Hinglish statements keep the chosen language", async () => {
  const { resolveAnswerLanguage } = await import("../askFlova");
  assert.equal(resolveAnswerLanguage("hi", "Lunch 900 with Ravi and Asha, I paid, split equally"), "en");
  assert.equal(resolveAnswerLanguage("hi", "I gave Ravi 500 rupees, he will return next week"), "en");
  assert.equal(resolveAnswerLanguage("hi", "Ravi ko 500 diya, wapas dega"), "hi");
  assert.equal(resolveAnswerLanguage("hi", "Aaj maine lunch pe 200 kharch kiye"), "hi");
});

test("voice splits: people, payer and title; missing details are asked one at a time", async () => {
  const { detectVoiceActions, nextActionAsk, applyActionAnswer } = await import("../../voice/voiceActions");
  const ctx = { hasActiveGoal: false, activeGoalId: null, activeGoalTitle: null };
  const first = (t: string) => detectVoiceActions(t, "2026-12-31", ctx).actions[0] as any;
  const a = first("Lunch 900 with Ravi and Asha, I paid, split equally");
  assert.deepEqual([a.kind, a.title, a.amountPaise, a.people, a.payer], ["split", "Lunch", 90000, ["Ravi", "Asha"], "me"]);
  const b = first("Ravi paid 600 for travel for me and Asha, split three ways");
  assert.deepEqual([b.people, b.payer], [["Asha", "Ravi"], "Ravi"]);
  let c = first("Split the 1200 dinner bill");
  assert.equal(c.kind, "split");
  assert.equal(nextActionAsk([c])?.field, "splitPeople");
  c = applyActionAnswer(c, "splitPeople", "Ravi, Asha and Kiran", "2026-12-31");
  assert.equal(nextActionAsk([c])?.field, "splitPayer");
  c = applyActionAnswer(c, "splitPayer", "I paid", "2026-12-31");
  assert.deepEqual([c.people, c.payer, nextActionAsk([c])], [["Ravi", "Asha", "Kiran"], "me", null]);
  assert.equal(first("Spent 200 on lunch"), undefined);
});
