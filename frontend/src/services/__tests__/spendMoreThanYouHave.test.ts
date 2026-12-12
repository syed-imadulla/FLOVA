// A spend bigger than the money FLOVA counts is asked about before it is saved (phone test 12 Dec:
// ₹1,187 medical paid "from bank" when FLOVA counted ₹180 in bank and ₹500 in cash saved silently).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  fundsChoices,
  fundsQuestion,
  fundsShortFor,
  moneyBefore,
  readFundsAnswer,
  splitByFunds,
} from "../../voice/fundsCheck";
import { nextBatchAsk } from "../../voice/batchFollowUp";
import { applyActionAnswer, detectVoiceActions, nextActionAsk, type VoiceAction } from "../../voice/voiceActions";
import { calculatePeerDebtSummary } from "../../engine/peerDebtEngine";

const CTX = { hasActiveGoal: false, activeGoalId: null, activeGoalTitle: null };

const spend = (paise: number, method: string, extra: Record<string, unknown> = {}) => ({
  id: "c-1",
  type: "expense",
  amountPaise: paise,
  ownership: "mine",
  category: "medical",
  description: "Medical",
  expenseType: "living",
  paymentMethod: method,
  ...extra,
});

describe("spend more than you have: ask, never save silently", () => {
  const phone = { cashPaise: 50000, bankPaise: 18000, unmarkedPaise: 0 };

  it("bank short, cash covers the rest: asks how it was paid, offers part cash", () => {
    const s = fundsShortFor([spend(68000, "bank")], 0, phone)!;
    assert.equal(s.kind, "method");
    assert.equal(s.shortPaise, 50000);
    assert.equal(s.canSplit, true);
    assert.equal(nextBatchAsk([spend(68000, "bank")], phone)?.field, "funds");
    assert.match(fundsQuestion(s), /only ₹180 in bank \/ UPI.*₹500 in cash.*How did you pay ₹680/);
    assert.deepEqual(fundsChoices(s).map((c) => c.value), ["had_more", "split", "borrowed"]);
  });

  it("the phone case: ₹1,187 with ₹680 in all asks where the other ₹507 came from", () => {
    const s = fundsShortFor([spend(118700, "bank")], 0, phone)!;
    assert.equal(s.kind, "total");
    assert.equal(s.totalHasPaise, 68000);
    assert.equal(s.shortPaise, 50700);
    assert.equal(s.canSplit, false);
    assert.match(fundsQuestion(s), /only ₹680 with you in all.*other ₹507.*udhaar or a loan/);
    assert.deepEqual(fundsChoices(s).map((c) => c.value), ["had_more", "borrowed"]);
    assert.match(fundsQuestion(s, "hinglish"), /kul ₹680.*Baaki ₹507/);
  });

  it("no question when it fits, before a cash count, once answered, or for someone else's money", () => {
    assert.equal(fundsShortFor([spend(18000, "upi")], 0, phone), null);
    assert.equal(fundsShortFor([spend(118700, "bank")], 0, null), null);
    assert.equal(fundsShortFor([spend(118700, "bank", { fundsAnswer: "had_more" })], 0, phone), null);
    assert.equal(fundsShortFor([spend(118700, "bank", { ownership: "not_mine" })], 0, phone), null);
    assert.equal(nextBatchAsk([spend(118700, "bank")])?.field, undefined); // no count known → nothing to compare
    const none = fundsShortFor([spend(30000, "bank")], 0, { cashPaise: 50000, bankPaise: -100700, unmarkedPaise: 50000 })!;
    assert.match(fundsQuestion(none), /no money left with you.*Where did the ₹300 come from/);
  });

  it("money coming in earlier in the same sentence counts first", () => {
    const items = [
      { id: "in", type: "income", amountPaise: 100000, ownership: "mine", inflowCategory: "earned", paymentMethod: "upi" },
      spend(118700, "bank", { id: "out" }),
    ];
    assert.equal(moneyBefore(items, 1, phone).bankPaise, 118000);
    assert.equal(fundsShortFor(items, 1, phone)?.kind, "method"); // ₹1,180 bank + ₹500 cash cover ₹1,187
    const borrowed: VoiceAction[] = [
      { kind: "udhaar", id: "u", direction: "you_owe", person: "Uday", amountPaise: 110000, dueDate: null, heard: "", method: "bank" },
    ];
    assert.equal(fundsShortFor([spend(118700, "bank")], 0, phone, borrowed), null); // ₹180 + ₹1,100 borrowed into bank
  });

  it("part cash, part bank: two lines the person confirms; the first keeps the entry's id", () => {
    const item = spend(68000, "bank", { candidate_id: "c-1" });
    const s = fundsShortFor([item], 0, phone)!;
    const [a, b] = splitByFunds(item, s, "c-2");
    assert.equal(a.id, "c-1");
    assert.equal(a.amountPaise, 18000);
    assert.equal(a.paymentMethod, "bank");
    assert.equal(b.id, "c-2");
    assert.equal((b as { candidate_id?: string }).candidate_id, "c-2");
    assert.equal(b.amountPaise, 50000);
    assert.equal(b.paymentMethod, "cash");
    assert.equal(a.amountPaise + b.amountPaise, 68000);
    // Nothing in bank: the whole spend moves to cash, same id.
    const none = fundsShortFor([spend(30000, "bank")], 0, { cashPaise: 50000, bankPaise: 0, unmarkedPaise: 0 })!;
    const only = splitByFunds(spend(30000, "bank"), none, "c-9");
    assert.equal(only.length, 1);
    assert.equal(only[0].id, "c-1");
    assert.equal(only[0].paymentMethod, "cash");
  });

  it("reads spoken answers in plain words", () => {
    const s = fundsShortFor([spend(68000, "bank")], 0, phone)!;
    assert.equal(readFundsAnswer("I took udhaar from Uday", s), "borrowed");
    assert.equal(readFundsAnswer("dost se udhaar liya", s), "borrowed");
    assert.equal(readFundsAnswer("उधार लिया", s), "borrowed");
    assert.equal(readFundsAnswer("my bank had more", s), "had_more");
    assert.equal(readFundsAnswer("I had more cash", s), "had_more");
    assert.equal(readFundsAnswer("bank mein zyada the", s), "had_more");
    assert.equal(readFundsAnswer("part cash, part bank", s), "split");
    assert.equal(readFundsAnswer("dono se diye", s), "split");
    assert.equal(readFundsAnswer("the weather", s), null);
  });
});

describe("udhaar keeps cash or bank", () => {
  it("asks cash or bank after amount, in the person's words when said, skippable", () => {
    const [a] = detectVoiceActions("Uday gave me 500 udhaar", "2026-12-13", CTX).actions;
    assert.equal(a.kind, "udhaar");
    assert.equal(nextActionAsk([a])?.field, "udhaarMethod");
    const cash = applyActionAnswer(a, "udhaarMethod", "cash", "2026-12-13")!;
    assert.equal(cash.kind === "udhaar" && cash.method, "cash");
    const upi = applyActionAnswer(a, "udhaarMethod", "gpay", "2026-12-13")!;
    assert.equal(upi.kind === "udhaar" && upi.method, "bank");
    const skip = applyActionAnswer(a, "udhaarMethod", "skip", "2026-12-13")!;
    assert.notEqual(nextActionAsk([skip])?.field, "udhaarMethod");
    const [said] = detectVoiceActions("Uday gave me 500 udhaar on UPI", "2026-12-13", CTX).actions;
    assert.equal(said.kind === "udhaar" && said.method, "bank");
  });

  it("balance: borrowed into bank adds to bank; unsaid stays not marked", () => {
    const checkedAt = "2026-12-12T10:00:00.000Z";
    const base = { personId: "p", totalAmountPaise: 50000, remainingAmountPaise: 50000, status: "active" as const, dueDate: null, createdAt: "2026-12-12T11:00:00.000Z" };
    const sum = calculatePeerDebtSummary({
      peerDebts: [
        { ...base, id: "a", direction: "you_owe", moneyMethod: "bank" },
        { ...base, id: "b", direction: "you_owe", moneyMethod: "cash" },
        { ...base, id: "c", direction: "they_owe", moneyMethod: "cash" },
        { ...base, id: "d", direction: "you_owe" },
      ],
      debtSettlements: [],
      checkedAt,
    });
    assert.equal(sum.netCashDeltaSinceCheckinPaise, 100000);
    assert.deepEqual(sum.cashDeltaByMethod, { cashPaise: 0, bankPaise: 50000, unmarkedPaise: 50000 });
  });
});
