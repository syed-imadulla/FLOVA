import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { batchItemLabel, batchItemProblem, batchTotals, isFreshStatement, isRecordStatement } from "../../voice/voiceScreenModel";

const c = (x: Record<string, unknown>) => x as any;

describe("voice screen model", () => {
  it("adds up money in and money out in paise", () => {
    const t = batchTotals([c({ type: "income", amountPaise: 150000 }), c({ type: "expense", amount_paise: 8000 }), c({ type: "expense", amountPaise: 2000 })]);
    assert.deepEqual(t, { inPaise: 150000, outPaise: 10000 });
  });

  it("says what is still missing before saving, never guesses", () => {
    assert.equal(batchItemProblem(c({ type: "expense" })), "amount missing");
    assert.equal(batchItemProblem(c({ amountPaise: 500 })), "money in or out?");
    assert.equal(batchItemProblem(c({ type: "expense", amountPaise: 500 })), "home or work?");
    assert.equal(batchItemProblem(c({ type: "expense", amountPaise: 500, expenseType: "living" })), null);
    assert.equal(batchItemProblem(c({ type: "expense", amountPaise: 500, ownership: "not_mine" })), null);
    assert.equal(batchItemProblem(c({ type: "income", amountPaise: 500 })), null);
  });

  it("labels an entry by its note, or by its category when the note says nothing", () => {
    assert.equal(batchItemLabel(c({ description: "Chai with Ravi", category: "food" })), "Chai with Ravi");
    assert.equal(batchItemLabel(c({ description: "spent", category: "fuel" })), "fuel");
  });

  it("tells a new money sentence from a fix to the open entry", () => {
    assert.equal(isRecordStatement("spent 200 on petrol"), true);
    assert.equal(isFreshStatement("spent 200 on petrol"), true);
    assert.equal(isFreshStatement("no, it was 200 spent"), false);
    assert.equal(isFreshStatement("food"), false);
  });
});
