// FLOVA | The microphone must never confirm a save by hearing FLOVA's own voice.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyConfirmTransition,
  createEmptySession,
  isExplicitConfirmationUtterance,
  stagePendingTransaction,
} from "../../ai/sessionContext";
import { isEchoOfAssistant, rememberSpoken } from "../../voice/echoGuard";

const FLOVA_PROMPTS = [
  "Ready to save income of ₹500. Confirm to save.",
  "Details completed. Say 'Yes, save it' or tap Confirm & Save.",
  "Please say 'Confirm and save' or 'Yes, save it' to save, or 'Cancel' to discard.",
  "Updated draft to ₹500. Please confirm before saving.",
  "say yes save it",
  "confirm to save",
  "tap confirm and save",
];

describe("Voice self-confirmation guard", () => {
  for (const p of FLOVA_PROMPTS) {
    it(`FLOVA's own words never count as a yes: "${p}"`, () => {
      assert.equal(isExplicitConfirmationUtterance(p), false);
    });
  }

  for (const yes of ["Yes, save it", "Yes, save it.", "Confirm and save", "Confirm and save it", "save it", "ಹೌದು", "हाँ सेव करो", "అవును"]) {
    it(`a real short yes still works: "${yes}"`, () => {
      assert.equal(isExplicitConfirmationUtterance(yes), true);
    });
  }

  it("a long sentence that happens to contain 'save' is not a yes", () => {
    assert.equal(isExplicitConfirmationUtterance("I want to save money for my kids school fees next month"), false);
  });

  it("the confirm step refuses to save when it hears FLOVA's prompt", async () => {
    const t0 = Date.now();
    let s = createEmptySession("u1", "en", t0);
    s = stagePendingTransaction(s, "c1", { type: "income", amount: "500", category: "earnings", expenseType: "", ownership: "mine", date: "2026-12-03", note: "" }, t0);
    let saved = 0;
    const res = await applyConfirmTransition(s, "Ready to save income of ₹500. Confirm to save.", async () => ((saved += 1), {}), t0 + 10);
    assert.equal(res.status, "rejected_ambiguous");
    assert.equal(saved, 0);
  });
});

describe("Echo guard", () => {
  const now = 1_000_000;
  const spoken = rememberSpoken([], "Ready to save income of ₹500. Confirm to save.", now);

  it("ignores the mic hearing FLOVA's sentence", () => {
    assert.equal(isEchoOfAssistant("ready to save income of 500 confirm to save", spoken, now + 2000), true);
    assert.equal(isEchoOfAssistant("You have an upcoming payment that needs attention", rememberSpoken([], "You have an upcoming payment that needs attention. Would you like me to explain?", now), now + 1000), true);
  });

  it("keeps short real answers and new sentences", () => {
    const ask = rememberSpoken([], "Was this a living cost (food/home) or a work cost (fuel/tools)?", now);
    assert.equal(isEchoOfAssistant("work cost", ask, now + 1000), false);
    assert.equal(isEchoOfAssistant("yes save it", spoken, now + 1000), false);
    assert.equal(isEchoOfAssistant("I spent 200 on petrol today", spoken, now + 1000), false);
  });

  it("forgets what FLOVA said after 30 seconds", () => {
    assert.equal(isEchoOfAssistant("ready to save income of 500 confirm to save", spoken, now + 31_000), false);
  });
});

describe("Echo guard: an answer that reuses the question's words is not an echo", () => {
  it("'यह काम के लिए था' answers 'घर के लिए या काम के लिए?'; hearing the whole question back is still an echo", () => {
    const now = 1_000_000;
    const ask = rememberSpoken([], "₹5,000 खाने पर: घर के लिए या काम के लिए?", now);
    assert.equal(isEchoOfAssistant("यह काम के लिए था", ask, now + 2000), false);
    assert.equal(isEchoOfAssistant("ये तो काम के लिए है", ask, now + 2000), false);
    assert.equal(isEchoOfAssistant("it was for work only", rememberSpoken([], "₹5,000 on food: was it for home or for work?", now), now + 2000), false);
    assert.equal(isEchoOfAssistant("5000 खाने पर घर के लिए या काम के लिए", ask, now + 2000), true);
  });
});
