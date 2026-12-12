// Phone test (12 Dec 2026): "I took udhaar from my friend of rupees 500 and I need to pay within
// 3 days" saved the udhaar with no date and FLOVA asked "what is the due date?".
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectDueDate } from "../../voice/billSetup";
import { detectVoiceActions, nextActionAsk } from "../../voice/voiceActions";

const TODAY = "2026-12-12";
const ctx = { hasActiveGoal: false, activeGoalId: null, activeGoalTitle: null };
const udhaars = (t: string) =>
  detectVoiceActions(t, TODAY, ctx).actions.filter((a) => a.kind === "udhaar") as Array<{ kind: "udhaar"; dueDate: string | null; person: string | null; direction: string | null; amountPaise: number | null }>;

describe("The pay-back date said in the same sentence is used", () => {
  const cases: Array<[string, string, string | null]> = [
    ["I took Udhar from my friend of rupees 500 and I need to pay within 3 days", "2026-12-15", null],
    ["I took udhaar of 500 from Uday, I have to return it within 3 days", "2026-12-15", "Uday"],
    ["borrowed 500 from Uday, pay back in 3 days", "2026-12-15", "Uday"],
    ["borrowed 500 from Uday within three days", "2026-12-15", "Uday"],
    ["Uday se 500 udhaar liya, 3 din mein wapas dena hai", "2026-12-15", "Uday"],
    ["Uday se 500 udhaar liya, teen din ke andar lautana hai", "2026-12-15", "Uday"],
    ["lent 1000 to Ravi, he will return it in 2 weeks", "2026-12-26", "Ravi"],
  ];
  for (const [text, due, person] of cases) {
    it(text, () => {
      const u = udhaars(text);
      assert.equal(u.length, 1, "exactly one udhaar, no duplicate");
      assert.equal(u[0].dueDate, due);
      if (person) assert.equal(u[0].person, person);
      assert.equal(u[0].amountPaise, text.includes("1000") ? 100000 : 50000);
    });
  }
  it("so FLOVA does not ask for the date again", () => {
    const { actions } = detectVoiceActions("borrowed 500 from Uday, pay back in 3 days", TODAY, ctx);
    assert.notEqual(nextActionAsk(actions)?.field, "payBackDate");
  });
});

describe("No date said: still asked, never guessed", () => {
  it("took udhaar from Uday 500", () => {
    const u = udhaars("took udhaar from Uday 500");
    assert.equal(u.length, 1);
    assert.equal(u[0].dueDate, null);
  });
  it("a second money clause never gives its date away", () => {
    const { actions } = detectVoiceActions("borrowed 500 from Uday, spent 200 on food today", TODAY, ctx);
    const u = actions.find((a) => a.kind === "udhaar") as { dueDate: string | null } | undefined;
    assert.equal(u?.dueDate ?? null, null);
  });
});

describe("Date words", () => {
  const rows: Array<[string, string]> = [
    ["within 3 days", "2026-12-15"],
    ["within three days", "2026-12-15"],
    ["in the next 2 weeks", "2026-12-26"],
    ["within 1 month", "2027-01-12"],
    ["3 din mein", "2026-12-15"],
    ["do hafte me", "2026-12-26"],
    ["3 दिन में", "2026-12-15"],
    ["in 3 days", "2026-12-15"],
  ];
  for (const [t, d] of rows) it(t, () => assert.equal(detectDueDate(t, TODAY), d));
  it("'do' alone is not a number", () => assert.equal(detectDueDate("what do I owe", TODAY), null));
});
