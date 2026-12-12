import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  actionQuickAnswers,
  applyActionAnswer,
  detectVoiceActions,
  nextActionAsk,
  type VoiceAction,
} from "../../voice/voiceActions";
import { detectDueDate } from "../../voice/billSetup";

const TODAY = "2026-12-10";
const NO_GOAL = { hasActiveGoal: false, activeGoalId: null, activeGoalTitle: null };
const kinds = (text: string) => detectVoiceActions(text, TODAY, NO_GOAL).actions;

describe("A plan to save is a new goal, never money already saved", () => {
  it("'I want to save 400 by end of this month for buying shoes' is a dated goal for shoes", () => {
    const a = kinds("I want to save 400 rupees by end of this month for buying shoes");
    assert.equal(a.length, 1);
    assert.equal(a[0].kind, "wish");
    if (a[0].kind !== "wish") return;
    assert.equal(a[0].targetPaise, 40000);
    assert.equal(a[0].targetDate, "2026-12-31");
    assert.match(a[0].title ?? "", /shoes/i);
  });

  it("a plan without a name asks what it is for", () => {
    const a = kinds("I want to save 400 by end of this month");
    assert.equal(a[0].kind, "wish");
    assert.deepEqual(nextActionAsk(a), { index: 0, field: "wishTitle" });
  });

  it("'save 400 for shoes by month end' has a date ahead, so it is a plan", () => {
    assert.equal(kinds("save 400 for shoes by month end")[0].kind, "wish");
  });

  it("Hinglish and Hindi plans", () => {
    const a = kinds("mujhe mahine ke end tak 400 bachana hai");
    assert.equal(a[0].kind, "wish");
    if (a[0].kind === "wish") assert.equal(a[0].targetDate, "2026-12-31");
    assert.equal(kinds("मुझे 500 बचाना है")[0].kind, "wish");
  });

  it("past tense stays a deposit, exactly as before", () => {
    const saved = kinds("I saved 400 today");
    assert.equal(saved[0].kind, "saving");
    if (saved[0].kind === "saving") assert.ok(!saved[0].intentUnclear);
    assert.equal(kinds("put 200 in gullak")[0].kind, "saving");
    assert.equal(kinds("aaj 300 bachaye")[0].kind, "saving");
  });
});

describe("An unclear 'save 400' asks instead of guessing", () => {
  it("asks first, with two tap answers", () => {
    const a = kinds("save 400");
    assert.equal(a[0].kind, "saving");
    assert.deepEqual(nextActionAsk(a), { index: 0, field: "saveIntent" });
    assert.deepEqual(
      actionQuickAnswers("saveIntent").map((q) => q.value),
      ["already saved", "want to save"]
    );
  });

  it("'already saved' keeps it a deposit", () => {
    const a = kinds("save 400")[0];
    const r = applyActionAnswer(a, "saveIntent", "already saved", TODAY) as VoiceAction;
    assert.equal(r.kind, "saving");
    if (r.kind === "saving") assert.equal(r.intentUnclear, false);
  });

  it("'want to save' turns it into a goal with the same amount and id", () => {
    const a = kinds("save 400")[0];
    const r = applyActionAnswer(a, "saveIntent", "want to save", TODAY) as VoiceAction;
    assert.equal(r.kind, "wish");
    assert.equal(r.id, a.id);
    if (r.kind === "wish") assert.equal(r.targetPaise, 40000);
  });

  it("a reply that says neither is not accepted", () => {
    const a = kinds("save 400")[0];
    assert.equal(applyActionAnswer(a, "saveIntent", "hmm", TODAY), null);
  });
});

describe("Dates for goals", () => {
  it("reads end of this month in several ways", () => {
    for (const s of ["by end of this month", "by month end", "end of the month", "this month end", "mahine ke end tak", "महीने के अंत तक"]) {
      assert.equal(detectDueDate(s, TODAY), "2026-12-31", s);
    }
  });

  it("reads 'in N weeks / months' and 'next month'", () => {
    assert.equal(detectDueDate("in 2 weeks", TODAY), "2026-12-24");
    assert.equal(detectDueDate("in 3 months", TODAY), "2027-03-10");
    assert.equal(detectDueDate("next month", TODAY), "2027-01-10");
    assert.equal(detectDueDate("in 3 days", TODAY), "2026-12-13");
  });

  it("on the last day of the month, month end is today", () => {
    assert.equal(detectDueDate("by month end", "2026-12-31"), "2026-12-31");
  });
});
