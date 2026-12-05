// FLOVA V0 | Lending, borrowing, repayments and transfers never become income or spending.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { detectMoneyMovements, extractTransaction } from "../../voice/extractTransaction";
import {
  classifyMoneyMovementClause,
  describeMoneyMovements,
  stripMovementSuggestions,
} from "../../voice/moneyMovement";
import type { VoiceTransactionCandidate } from "../../types/contracts";
import type { ExtractedTransactionData } from "../../engine/extractionTypes";

function txs(text: string): ExtractedTransactionData[] {
  const d = extractTransaction(text, "en");
  return d.transactions?.length ? d.transactions : d.transaction ? [d.transaction] : [];
}

describe("V0 money movement guard: on-device extractor", () => {
  const cases: Array<[string, string, string | null]> = [
    ["I lent 500 to Ravi", "lent", "500"],
    ["I borrowed 2000 from my brother", "borrowed", "2000"],
    ["Moved 500 from bank to cash", "transfer", "500"],
    ["Withdrew 2000 cash from ATM", "transfer", "2000"],
    ["Ravi paid me back 300", "repaid_to_me", "300"],
    ["I paid back 1000 to Suresh", "repaid_by_me", "1000"],
    ["ನನ್ನ ಅಣ್ಣನಿಂದ 2000 ಸಾಲ ತಗೊಂಡೆ", "borrowed", "2000"],
    ["रवि को 500 उधार दिए", "lent", "500"],
    ["భాయ్ దగ్గర 1500 అప్పు తీసుకున్నాను", "borrowed", "1500"],
    ["நண்பனிடம் 800 கடன் வாங்கினேன்", "borrowed", "800"],
    ["Took a loan of 5000", "borrowed", "5000"],
  ];

  for (const [text, kind, amount] of cases) {
    it(`"${text}" is a ${kind}, never income or expense`, () => {
      const m = detectMoneyMovements(text);
      assert.equal(m.length, 1);
      assert.equal(m[0].kind, kind);
      assert.equal(m[0].amount, amount);
      assert.deepEqual(txs(text), [], "must not be staged as a transaction");
      const dto = extractTransaction(text, "en");
      assert.notEqual(dto.entry_intent, "transaction");
    });
  }

  it("keeps the real transaction when a loan is mentioned in the same sentence", () => {
    const list = txs("Earned 900 and lent 300 to Ravi");
    assert.equal(list.length, 1);
    assert.equal(list[0].type, "income");
    assert.equal(list[0].amount, "900");
    const m = detectMoneyMovements("Earned 900 and lent 300 to Ravi");
    assert.equal(m.length, 1);
    assert.equal(m[0].kind, "lent");
    assert.equal(m[0].counterparty, "Ravi");
  });

  it("does not change normal income and spending", () => {
    const list = txs("Today I earned 900 and spent 150 on petrol");
    assert.equal(list.length, 2);
    assert.equal(list[0].type, "income");
    assert.equal(list[1].type, "expense");
    assert.equal(list[1].expense_type, "work");
    assert.deepEqual(detectMoneyMovements("Today I earned 900 and spent 150 on petrol"), []);
    assert.deepEqual(detectMoneyMovements("Spent 150 on food"), []);
    assert.deepEqual(detectMoneyMovements("Gave 300 to my son for school"), []);
  });

  it("leaves EMI payments as bill expenses and questions alone", () => {
    assert.equal(classifyMoneyMovementClause("Paid 2000 loan EMI"), null);
    assert.deepEqual(detectMoneyMovements("How much did I lend Ravi?"), []);
    assert.deepEqual(detectMoneyMovements("I borrowed ₹2,000. How should I divide it?"), []);
  });

  it("reads the other person in plain words", () => {
    assert.equal(detectMoneyMovements("I borrowed 2000 from my brother")[0].counterparty, "your brother");
    assert.equal(detectMoneyMovements("Moved 500 from bank to cash")[0].counterparty, null);
  });
});

describe("V0 money movement guard: AI result filtering", () => {
  const cand = (id: string, paise: number, type: "income" | "expense"): VoiceTransactionCandidate =>
    ({ id, transcript: "", type, amountPaise: paise, category: "other", ownership: "mine", confidence: 0.9, needsReview: false, missingFields: [] }) as unknown as VoiceTransactionCandidate;
  const tx = (amount: string, type: "income" | "expense"): ExtractedTransactionData => ({
    type, amount, category: "other", expense_type: null, ownership: "mine", date: null, description: null,
  });

  it("drops an AI suggestion that is really a loan (matched by amount)", () => {
    const movements = detectMoneyMovements("I borrowed 2000 from my brother");
    const out = stripMovementSuggestions([cand("a", 200000, "income")], [tx("2000", "income")], movements);
    assert.deepEqual(out.candidates, []);
    assert.deepEqual(out.transactions, []);
  });

  it("keeps the other suggestions", () => {
    const movements = detectMoneyMovements("Earned 900 and lent 300 to Ravi");
    const out = stripMovementSuggestions(
      [cand("a", 90000, "income"), cand("b", 30000, "expense")],
      [tx("900", "income"), tx("300", "expense")],
      movements
    );
    assert.deepEqual(out.candidates.map((c) => c.id), ["a"]);
    assert.deepEqual(out.transactions.map((t) => t.amount), ["900"]);
  });

  it("drops everything when the loan amount is unknown", () => {
    const movements = detectMoneyMovements("I lent some money to Ravi");
    assert.equal(movements.length, 1);
    const out = stripMovementSuggestions([cand("a", 50000, "expense")], [tx("500", "expense")], movements);
    assert.deepEqual(out.candidates, []);
  });

  it("explains in short, plain sentences and says nothing was saved", () => {
    const text = describeMoneyMovements(detectMoneyMovements("I lent 500 to Ravi"));
    assert.match(text, /not spending/);
    assert.match(text, /Ravi has to give it back/);
    assert.match(text, /Nothing was saved/);
    assert.match(text, /People/);
    const transfer = describeMoneyMovements(detectMoneyMovements("Moved 500 from bank to cash"));
    assert.match(transfer, /not income or spending/);
    assert.doesNotMatch(transfer, /People/);
  });
});

describe("V0: statements that record money are not answered as questions", () => {
  // Imported lazily to keep the suite header unchanged.
  it("recognises records versus questions", async () => {
    const { isMoneyRecordStatement } = await import("../../voice/extractTransaction");
    assert.equal(isMoneyRecordStatement("Earned 850 today"), true);
    assert.equal(isMoneyRecordStatement("Today I earned 900 and spent 150 on petrol"), true);
    assert.equal(isMoneyRecordStatement("Earned 900 and lent 300 to Ravi"), true);
    assert.equal(isMoneyRecordStatement("How much did I earn this week?"), false);
    assert.equal(isMoneyRecordStatement("What's my money flow?"), false);
    assert.equal(isMoneyRecordStatement("money flow"), false);
  });
});
