import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { classifyMoneyMovementClause, readTransferDirection } from "../../voice/moneyMovement";
import { detectMoneyMovements, isMoneyRecordStatement } from "../../voice/extractTransaction";
import { actionQuickAnswers, applyActionAnswer, nextActionAsk, type VoiceAction } from "../../voice/voiceActions";
import { saveVoiceAction } from "../../voice/voiceActionSave";
import { mockState, resetMockState } from "./mockSupabase";

const TODAY = "2026-12-12";
const move = (over: Partial<Extract<VoiceAction, { kind: "transfer" }>> = {}): VoiceAction => ({
  kind: "transfer",
  id: "11111111-1111-4111-8111-111111111111",
  from: "bank",
  to: "cash",
  amountPaise: 50000,
  heard: "ATM se 500 nikale",
  ...over,
});

describe("Which way own money moved", () => {
  it("ATM / withdraw / nikale is bank to cash", () => {
    for (const t of ["took 500 from ATM", "withdrew 500", "ATM se 500 nikale", "500 निकाले"]) {
      assert.deepEqual(readTransferDirection(t), { from: "bank", to: "cash" }, t);
    }
  });
  it("deposit / jama is cash to bank", () => {
    for (const t of ["deposited 500 in bank", "500 bank mein jama kiya"]) {
      assert.deepEqual(readTransferDirection(t), { from: "cash", to: "bank" }, t);
    }
  });
  it("explicit from X to Y", () => {
    assert.deepEqual(readTransferDirection("moved 500 from cash to my account"), { from: "cash", to: "bank" });
    assert.deepEqual(readTransferDirection("moved 500 from bank to wallet"), { from: "bank", to: "cash" });
  });
  it("unclear wording is not guessed", () => {
    assert.equal(readTransferDirection("moved 500"), null);
  });
});

describe("Phone test: more ways to say a move are heard as a move", () => {
  // Found on a real phone: these were answered as questions or asked "is this a loan?".
  const said: Array<[string, { from: "cash" | "bank"; to: "cash" | "bank" }]> = [
    ["Took out 200 from bank as cash", { from: "bank", to: "cash" }],
    ["took out 500 from my account", { from: "bank", to: "cash" }],
    ["bank se 200 nikale", { from: "bank", to: "cash" }],
    ["account se 1000 nikala", { from: "bank", to: "cash" }],
    ["200 bank me jama kiya", { from: "cash", to: "bank" }],
    ["bank mein 300 jama kiye", { from: "cash", to: "bank" }],
  ];
  for (const [text, dir] of said) {
    it(text, () => {
      assert.equal(classifyMoneyMovementClause(text)?.kind, "transfer");
      assert.equal(detectMoneyMovements(text)[0]?.kind, "transfer");
      assert.equal(isMoneyRecordStatement(text), true);
      assert.deepEqual(readTransferDirection(text), dir);
    });
  }
  it("a loan is never a move", () => {
    assert.equal(classifyMoneyMovementClause("took out a loan from bank")?.kind, "borrowed");
    assert.equal(classifyMoneyMovementClause("took out 5000 loan from the bank")?.kind, "borrowed");
  });
  it("plain spending and questions are not moves", () => {
    assert.equal(classifyMoneyMovementClause("spent 200 on food"), null);
    assert.equal(classifyMoneyMovementClause("how much is in my bank?"), null);
    assert.equal(classifyMoneyMovementClause("took out the trash"), null);
  });
});

describe("A move is confirmed before it is saved", () => {
  it("asks the amount first, then the direction", () => {
    assert.deepEqual(nextActionAsk([move({ amountPaise: null, from: null, to: null })]), { index: 0, field: "amount" });
    assert.deepEqual(nextActionAsk([move({ from: null, to: null })]), { index: 0, field: "transferDirection" });
    assert.equal(nextActionAsk([move()]), null);
  });
  it("direction buttons fill the move", () => {
    const answers = actionQuickAnswers("transferDirection");
    assert.equal(answers.length, 2);
    const filled = applyActionAnswer(move({ from: null, to: null }), "transferDirection", answers[1].value, TODAY);
    assert.ok(filled && filled.kind === "transfer");
    if (filled?.kind === "transfer") assert.deepEqual([filled.from, filled.to], ["cash", "bank"]);
  });
});

describe("Saving a move", () => {
  beforeEach(() => resetMockState());

  it("stores a transfer, never a transaction, and is idempotent by id", async () => {
    await saveVoiceAction(move());
    await saveVoiceAction(move());
    assert.equal(mockState.moneyTransfers.length, 1);
    assert.equal(mockState.transactions.length, 0);
    assert.equal(mockState.moneyTransfers[0].from_account, "bank");
    assert.equal(mockState.moneyTransfers[0].to_account, "cash");
  });

  it("refuses a move without a direction", async () => {
    await assert.rejects(() => saveVoiceAction(move({ from: null, to: null })));
    assert.equal(mockState.moneyTransfers.length, 0);
  });
});
