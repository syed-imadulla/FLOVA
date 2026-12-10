import test from "node:test";
import assert from "node:assert/strict";
import { actionQuestion, applyActionAnswer, describeAction, detectVoiceActions, nextActionAsk, type VoiceAction } from "../../voice/voiceActions";

const ctx = { hasActiveGoal: false, activeGoalId: null, activeGoalTitle: null };
const TODAY = "2026-12-10";

function loanFrom(text: string): VoiceAction {
  const { actions } = detectVoiceActions(text, TODAY, ctx);
  assert.equal(actions.length, 1, `one action for "${text}"`);
  assert.equal(actions[0].kind, "loan");
  return actions[0];
}

function answer(a: VoiceAction, reply: string): VoiceAction {
  const ask = nextActionAsk([a]);
  assert.ok(ask, "a question is waiting");
  const next = applyActionAnswer(a, ask.field, reply, TODAY);
  assert.ok(next, `"${reply}" answers ${ask.field}`);
  return next;
}

test("amount + rate + years: asks who, flat or reducing, the next date; then ready with an estimated kisht", () => {
  let a = loanFrom("I took a bike on EMI, 80,000 at 12% for 2 years");
  assert.equal(nextActionAsk([a])?.field, "lender");
  assert.match(actionQuestion(a, "lender"), /bike loan/);
  a = answer(a, "Bajaj Finance");
  assert.equal(nextActionAsk([a])?.field, "rateType");
  a = answer(a, "reducing");
  assert.equal(nextActionAsk([a])?.field, "nextKisht", "kisht is worked out, so it is not asked");
  a = answer(a, "in 1 month");
  assert.equal(nextActionAsk([a]), null);
  const d = describeAction(a);
  assert.equal(d.title, "Bike");
  assert.match(d.detail, /Bajaj Finance · 24 kisht of about ₹3,766 · from 10 Jan.* · ₹10,384 interest$/);
  assert.equal(d.amountPaise, 376_600 * 24);
});

test("only 'took a loan on EMI': asks who, how many, how much each, when", () => {
  let a = loanFrom("I took a loan on EMI");
  for (const [field, reply] of [["lender", "SBI"], ["kishtCount", "2 saal"], ["kisht", "3200"], ["nextKisht", "15th"]] as const) {
    assert.equal(nextActionAsk([a])?.field, field);
    a = answer(a, reply);
  }
  assert.equal(nextActionAsk([a]), null);
  assert.equal(a.kind === "loan" && a.kishtCount, 24, "'2 saal' is 24 kisht");
  assert.equal(a.kind === "loan" && a.kishtPaise, 320_000);
  assert.equal(a.kind === "loan" && a.nextDue, "2026-12-15");
});

test("Hinglish sentence with kisht: no rate question; only who is missing → date", () => {
  let a = loanFrom("Bajaj se bike li EMI pe, 3200 ki kisht, 24 mahine");
  assert.equal(nextActionAsk([a])?.field, "nextKisht", "lender, count and kisht were all said");
  a = answer(a, "next month");
  assert.equal(nextActionAsk([a]), null);
});

test("unclear replies are asked again, never guessed", () => {
  const a = loanFrom("I took a loan on EMI");
  assert.equal(applyActionAnswer(a, "kishtCount", "lots", TODAY), null);
  assert.equal(applyActionAnswer(a, "kishtCount", "500", TODAY), null, "more than 120 kisht is refused");
  assert.equal(applyActionAnswer(a, "kisht", "15th December", TODAY), null, "a date never answers 'how much'");
  assert.equal(applyActionAnswer(a, "rateType", "maybe", TODAY), null);
  assert.equal(applyActionAnswer(a, "lender", "don't know", TODAY), null);
});

test("questions in Hindi and Hinglish", () => {
  const a = loanFrom("I took a loan on EMI");
  assert.equal(actionQuestion(a, "kishtCount", "hi"), "कितनी किस्त बाकी हैं?");
  assert.equal(actionQuestion(a, "nextKisht", "hinglish"), "Agli kisht kab hai?");
});

test("a loan sentence is not also udhaar or spending; paying a kisht is not a loan", () => {
  const { actions } = detectVoiceActions("Bajaj se bike li EMI pe, 3200 ki kisht", TODAY, ctx);
  assert.deepEqual(actions.map((x) => x.kind), ["loan"]);
  assert.ok(!detectVoiceActions("bike ki kisht di 3200", TODAY, ctx).actions.some((x) => x.kind === "loan"));
});
