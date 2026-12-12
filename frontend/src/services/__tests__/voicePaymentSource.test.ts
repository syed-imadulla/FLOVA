import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  countMissingPaymentMethod,
  fillStatedDetails,
  nextBatchAsk,
  readInflowReply,
  readInflowSource,
  readPaymentMethod,
  type FollowUpCandidate,
} from "../../voice/batchFollowUp";
import { batchAskLine } from "../../voice/voiceMessages";
import { confirmCandidateTransaction } from "../data";
import { mockState, resetMockState } from "./mockSupabase";
import type { VoiceTransactionCandidate } from "../../types/contracts";

const expense = (extra: Partial<FollowUpCandidate> = {}): FollowUpCandidate => ({
  type: "expense",
  amountPaise: 5000,
  category: "food",
  description: "Tea",
  ownership: "mine",
  expenseType: "living",
  ...extra,
});
const income = (extra: Partial<FollowUpCandidate> = {}): FollowUpCandidate => ({
  type: "income",
  amountPaise: 10000,
  category: "earnings",
  description: "Money",
  ownership: "mine",
  ...extra,
});

describe("Cash, UPI or bank is read only when it is said", () => {
  it("reads each method in several words and languages", () => {
    assert.equal(readPaymentMethod("paid 50 in cash"), "cash");
    assert.equal(readPaymentMethod("nakad diye"), "cash");
    assert.equal(readPaymentMethod("कैश से"), "cash");
    assert.equal(readPaymentMethod("by GPay"), "upi");
    assert.equal(readPaymentMethod("PhonePe se"), "upi");
    assert.equal(readPaymentMethod("UPI"), "upi");
    assert.equal(readPaymentMethod("from my bank account"), "bank");
    assert.equal(readPaymentMethod("card se"), "bank");
  });

  it("returns nothing when no method, or two different methods, are named", () => {
    assert.equal(readPaymentMethod("spent 50 on tea"), null);
    assert.equal(readPaymentMethod("200 cash for food and 300 UPI for travel"), null);
  });
});

describe("Earned or given is read only when it is said", () => {
  it("reads the source", () => {
    assert.equal(readInflowSource("papa ne 500 diye"), "family_support");
    assert.equal(readInflowSource("got 300 from my father"), "family_support");
    assert.equal(readInflowSource("pocket money 200"), "pocket_money");
    assert.equal(readInflowSource("birthday gift 1000"), "gift");
    assert.equal(readInflowSource("earned 260 from delivery"), "earned");
    assert.equal(readInflowSource("aaj 800 kamaye"), "earned");
  });

  it("returns nothing when it is not said, or when both are said", () => {
    assert.equal(readInflowSource("got 500 today"), null);
    assert.equal(readInflowSource("earned 500 and papa gave 200"), null);
  });

  it("reads the follow-up reply", () => {
    assert.equal(readInflowReply("I earned it"), "earned");
    assert.equal(readInflowReply("someone gave it"), "family_support");
    assert.equal(readInflowReply("ghar se mila"), "family_support");
    assert.equal(readInflowReply("hmm"), null);
  });
});

describe("Follow-up order: what for, home or work, earned or given, then cash or UPI", () => {
  it("an expense with everything but the method asks for the method", () => {
    assert.deepEqual(nextBatchAsk([expense()]), { index: 0, field: "paymentMethod" });
  });

  it("an expense with a method asks nothing", () => {
    assert.equal(nextBatchAsk([expense({ paymentMethod: "upi" })]), null);
  });

  it("an income asks earned or given first, then the method", () => {
    assert.deepEqual(nextBatchAsk([income()]), { index: 0, field: "inflowCategory" });
    assert.deepEqual(nextBatchAsk([income({ inflowCategory: "earned" })]), { index: 0, field: "paymentMethod" });
    assert.equal(nextBatchAsk([income({ inflowCategory: "earned", paymentMethod: "cash" })]), null);
  });

  it("home or work is still asked before the method", () => {
    assert.deepEqual(nextBatchAsk([expense({ expenseType: null })]), { index: 0, field: "expenseType" });
  });

  it("money held for others (COD) is not asked cash or UPI", () => {
    assert.equal(nextBatchAsk([income({ ownership: "not_mine" })]), null);
  });

  it("counts entries still waiting for a method, for 'all by cash'", () => {
    assert.equal(countMissingPaymentMethod([expense(), expense(), expense({ paymentMethod: "cash" })]), 2);
  });
});

describe("Stated details are filled only when certain", () => {
  it("one entry: the method and source named in the sentence are used", () => {
    const [c] = fillStatedDetails([income()], "earned 100 in cash today");
    assert.equal(c.paymentMethod, "cash");
    assert.equal(c.inflowCategory, "earned");
  });

  it("several entries: nothing is copied across from the sentence", () => {
    const out = fillStatedDetails([expense(), expense()], "200 cash for food and 300 for travel");
    assert.equal(out[0].paymentMethod, undefined);
    assert.equal(out[1].paymentMethod, undefined);
  });

  it("a method the server already read is kept", () => {
    const [c] = fillStatedDetails([expense({ paymentMethod: "upi" })], "paid in cash");
    assert.equal(c.paymentMethod, "upi");
  });
});

describe("The question is asked in the person's language", () => {
  it("asks about the direction of money", () => {
    assert.match(batchAskLine("en", "paymentMethod", 5000, "tea"), /pay the ₹50 in cash, or by UPI/);
    assert.match(batchAskLine("en", "paymentMethod", 10000, "money", true), /come as cash, or into UPI/);
    assert.match(batchAskLine("hi", "paymentMethod", 5000, "चाय"), /कैश/);
    assert.match(batchAskLine("en", "inflowCategory", 10000, ""), /earn it, or did someone give it/);
  });
});

describe("The saved row keeps what the person said", () => {
  it("a voice entry saves its cash / UPI method and its source", async () => {
    resetMockState();
    const c: VoiceTransactionCandidate = {
      id: "7c1a7e7a-1111-4a6b-9a33-2b0f1a5d0001",
      transcript: "papa ne 100 cash diye",
      type: "income",
      amountPaise: 10000,
      category: "earnings",
      expenseType: null,
      date: "2026-12-12",
      ownership: "mine",
      paymentMethod: "cash",
      inflowCategory: "family_support",
      needsReview: false,
      missingFields: [],
    };
    await confirmCandidateTransaction(c);
    const row = mockState.transactions[0] as unknown as Record<string, unknown>;
    assert.equal(row.payment_method, "cash");
    assert.equal(row.inflow_category, "family_support");
  });

  it("an unknown method stays unknown (never filled in)", async () => {
    resetMockState();
    await confirmCandidateTransaction({
      id: "7c1a7e7a-1111-4a6b-9a33-2b0f1a5d0002",
      transcript: "spent 50 on tea",
      type: "expense",
      amountPaise: 5000,
      category: "food",
      expenseType: "living",
      date: "2026-12-12",
      ownership: "mine",
      needsReview: false,
      missingFields: [],
    });
    const row = mockState.transactions[0] as unknown as Record<string, unknown>;
    assert.ok(row.payment_method === undefined || row.payment_method === null);
  });
});
