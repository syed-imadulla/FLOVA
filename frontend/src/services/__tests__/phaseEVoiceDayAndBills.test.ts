// FLOVA Phase E | "Tell me your day" and bills by voice.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectPeriod } from "../../ai/agents/fallbackComposer";
import { routeQuestion } from "../../ai/agents/router";
import { isMoneyRecordStatement } from "../../voice/extractTransaction";
import { askFlova } from "../askFlova";
import type { AgentContext } from "../../ai/agents/types";
import {
  detectBillSetup,
  detectDueDate,
  detectPaidRepeatingBill,
  detectRepeatRule,
  isPaidRepeatingBill,
} from "../../voice/billSetup";

const TODAY = "2027-01-20";

describe("Phase E: detectRepeatRule", () => {
  it("recognises English and multilingual repeat patterns", () => {
    assert.deepEqual(detectRepeatRule("Rent 3000 every month"), { unit: "month", every: 1 });
    assert.deepEqual(detectRepeatRule("school fee every 6 months"), { unit: "month", every: 6 });
    assert.deepEqual(detectRepeatRule("term fees 4500"), { unit: "month", every: 4 });
    assert.deepEqual(detectRepeatRule("insurance yearly 2400"), { unit: "year", every: 1 });
    assert.deepEqual(detectRepeatRule("tiffin 350 every week"), { unit: "week", every: 1 });
    assert.deepEqual(detectRepeatRule("हर महीने किराया 3000"), { unit: "month", every: 1 });
    assert.deepEqual(detectRepeatRule("ಪ್ರತಿ ತಿಂಗಳು ಬಾಡಿಗೆ 3000"), { unit: "month", every: 1 });
    assert.equal(detectRepeatRule("petrol 200"), null);
  });
});

describe("Phase E: detectDueDate", () => {
  it("resolves next local due dates on or after TODAY", () => {
    assert.equal(detectDueDate("on the 25th", TODAY), "2027-01-25");
    assert.equal(detectDueDate("on the 5th", TODAY), "2027-02-05");
    assert.equal(detectDueDate("on the 20th", TODAY), "2027-01-20");
    assert.equal(detectDueDate("31st of every month", TODAY), "2027-01-31");
    assert.equal(detectDueDate("10 June", TODAY), "2027-06-10");
    assert.equal(detectDueDate("jan 5", TODAY), "2028-01-05");
    assert.equal(detectDueDate("5 तारीख", TODAY), "2027-02-05");
    assert.equal(detectDueDate("no date here", TODAY), null);
  });
});

describe("Phase E: detectBillSetup", () => {
  it("extracts prefill drafts for repeating and future bills", () => {
    assert.deepEqual(detectBillSetup("Rent 3000 every month on the 5th", TODAY), {
      title: "Rent",
      amountRupees: "3000",
      dueDate: "2027-02-05",
      repeat: { unit: "month", every: 1 },
      kind: "bill",
    });

    assert.deepEqual(detectBillSetup("School fee 4500 every 6 months due 10 June", TODAY), {
      title: "School fee",
      amountRupees: "4500",
      dueDate: "2027-06-10",
      repeat: { unit: "month", every: 6 },
      kind: "bill",
    });

    assert.deepEqual(detectBillSetup("EMI 2500 every month on 10th", TODAY), {
      title: "EMI",
      amountRupees: "2500",
      dueDate: "2027-02-10",
      repeat: { unit: "month", every: 1 },
      kind: "debt",
    });

    assert.deepEqual(detectBillSetup("Electricity bill 800 due on the 28th", TODAY), {
      title: "Electricity bill",
      amountRupees: "800",
      dueDate: "2027-01-28",
      repeat: null,
      kind: "bill",
    });

    assert.deepEqual(detectBillSetup("हर महीने 5 तारीख को किराया 3000 देना है", TODAY), {
      title: "Rent",
      amountRupees: "3000",
      dueDate: "2027-02-05",
      repeat: { unit: "month", every: 1 },
      kind: "bill",
    });
  });

  it("returns null for past payments, questions, normal day entries, and income", () => {
    assert.equal(detectBillSetup("Paid rent 3000", TODAY), null);
    assert.equal(detectBillSetup("When is my rent due?", TODAY), null);
    assert.equal(detectBillSetup("Earned 1200 today, petrol 200", TODAY), null);
    assert.equal(detectBillSetup("Swiggy 900 every week", TODAY), null);
  });
});

describe("Phase E: isPaidRepeatingBill", () => {
  it("flags past-tense repeating bill payments without blocking them", () => {
    assert.equal(isPaidRepeatingBill("Paid rent 3000, it comes every month"), true);
    assert.equal(isPaidRepeatingBill("Paid rent 3000"), false);
  });
});

describe("Phase E: Router and composer for 'my day'", () => {
  it("routes 'How did my day go?' to money_flow and detects period 'today'", () => {
    assert.deepEqual(routeQuestion("How did my day go?"), ["money_flow"]);
    assert.equal(detectPeriod("How did my day go?"), "today");
  });
});

describe("Phase E review fixes", () => {
  it("never turns a day story with several amounts into one bill", () => {
    assert.equal(detectBillSetup("Earned 1200, petrol 200, rent 3000 is due on the 5th", TODAY), null);
    assert.equal(detectBillSetup("Rent 3000 and school fee 4500 every month", TODAY), null);
    assert.equal(detectBillSetup("किराया ३००० हर महीने 5 तारीख को देना है", TODAY)?.amountRupees, "3000", "Devanagari digits, one amount");
  });

  it("a paid repeating bill is offered for the NEXT due date, never today", () => {
    assert.deepEqual(detectPaidRepeatingBill("Paid rent 3000, it comes every month", TODAY), {
      title: "Rent",
      amountRupees: "3000",
      dueDate: "2027-02-20",
      repeat: { unit: "month", every: 1 },
      kind: "bill",
    });
    assert.equal(detectPaidRepeatingBill("Paid school fee 4500 every 6 months", TODAY)?.dueDate, "2027-07-20");
    assert.equal(detectPaidRepeatingBill("Paid rent 3000", TODAY), null);
  });
});

describe("Phase E: a paid bill is a record, not a question", () => {
  it("records statements with an amount, whatever the topic, and keeps real questions as questions", () => {
    assert.equal(isMoneyRecordStatement("Paid rent 3000, it comes every month"), true);
    assert.equal(isMoneyRecordStatement("Paid rent 3000"), true);
    for (const q of ["When is my rent due?", "I spent 500 today, how much is left?", "Can I pay rent 3000 on Saturday?", "Is my rent of 3000 paid?"]) {
      assert.equal(isMoneyRecordStatement(q), false, q);
    }
  });
});

describe("Phase E: a wrong-language AI answer is not shown", () => {
  const ctx: AgentContext = {
    snapshot: null,
    runwayInput: null,
    transactions: [
      { id: "t1", user_id: "u1", type: "income", amount: "900", category: "delivery_earnings", description: null, expense_type: null, inflow_category: "earned", payment_method: "upi", ownership: "mine", payout_id: null, source: "manual", transaction_date: TODAY, created_at: `${TODAY}T10:00:00Z`, updated_at: `${TODAY}T10:00:00Z` },
    ],
    todayISO: TODAY,
  };
  const ask = (answer: string, mismatch: boolean) =>
    askFlova({ question: "How much did I earn today?", language: "auto", ctx }, { invoke: async () => ({ data: { answer, ...(mismatch ? { language_mismatch: true } : {}) }, error: null }) });

  it("uses the offline English answer when the AI answered in Hindi", async () => {
    const r = await ask("आज आपने ₹900 कमाए।", true);
    assert.equal(r.source, "offline");
    assert.equal(r.fallbackReason, "wrong_language");
    assert.match(r.answer, /₹900/);
  });
  it("keeps a readable English answer even when flagged", async () => {
    const r = await ask("Today you earned ₹900.", true);
    assert.equal(r.source, "ai");
  });
});
