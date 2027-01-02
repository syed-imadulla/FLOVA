// Flova Phase QA-1 | Regression tests for web + phone QA bug fixes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { buildVoiceAdvisorGreeting, type AdvisorBriefing } from "../../app/financialAdvisor";
import {
  isConfirmCommand,
  isDiscardCommand,
  mentionsAmount,
  normalizeCommandText,
} from "../../voice/spokenCommands";

describe("QA-1: amount is never a confirmation", () => {
  it("rejects confirmation phrases that mention an amount", () => {
    for (const x of [
      "confirm and save 500",
      "yes save 200",
      "कन्फर्म एंड सेव ५००",
      "save it five hundred",
      "हाँ हजार",
      "confirm ₹300",
    ]) {
      assert.equal(isConfirmCommand(normalizeCommandText(x)), false, x);
    }
  });

  it("still accepts clean confirmation phrases without amounts", () => {
    for (const x of ["confirm and save", "yes save it", "कन्फर्म एंड सेव", "हाँ", "ಹೌದು"]) {
      assert.equal(isConfirmCommand(normalizeCommandText(x)), true, x);
    }
  });

  it("mentionsAmount detects digits, rupee symbol, and multilingual amount words", () => {
    for (const x of ["500", "५००", "₹20", "two hundred", "दो सौ", "ಸಾವಿರ"]) {
      assert.equal(mentionsAmount(x), true, x);
    }
    assert.equal(mentionsAmount("confirm and save"), false);
    assert.equal(mentionsAmount("discard it"), false);
  });
});

describe("QA-1: discard with extra words", () => {
  const discardPhrases = [
    "नहीं सेव मत करो",
    "अभी सेव मत करो",
    "कृपया सेव मत करो",
    "no please don't save",
    "don't save this transaction please",
    "ಮತ್ತೆ ಬೇಡ ಸೇವ್ ಮಾಡಬೇಡ",
    "please discard it now",
    // Phase E3 discard phrases
    "discard",
    "discard it",
    "please cancel",
    "delete this",
    "don't save it",
    "कैंसल करो",
    "डिस्कार्ड",
    "सेव मत करो",
    "रद्द कर दो",
    "ಬೇಡ",
    "ಸೇವ್ ಮಾಡಬೇಡ",
    "వద్దు",
    "வேண்டாம்",
    "വേണ്ട",
    "રદ કરો",
    "ਰੱਦ ਕਰੋ",
  ];

  it("accepts all discard phrases and never treats them as confirmations", () => {
    for (const x of discardPhrases) {
      const norm = normalizeCommandText(x);
      assert.equal(isDiscardCommand(norm), true, `expected discard: ${x}`);
      assert.equal(isConfirmCommand(norm), false, `must not confirm: ${x}`);
    }
  });

  it("rejects bare negations, ambiguous phrases, amounts, and long sentences", () => {
    for (const x of [
      "नहीं",
      "no",
      "नहीं सेव करो",
      "confirm and save",
      "don't save 500",
      "how much did I save this week",
      "I want to save money for my kids school fees next year",
    ]) {
      assert.equal(isDiscardCommand(normalizeCommandText(x)), false, x);
    }
  });
});

describe("QA-1: buildVoiceAdvisorGreeting matches watch priorityCategory", () => {
  // Minimal briefing stub: buildVoiceAdvisorGreeting only reads overallStatus and priorityCategory.
  const watchBriefing = (priorityCategory: AdvisorBriefing["priorityCategory"], nextBestAction = "") =>
    ({ overallStatus: "watch", priorityCategory, nextBestAction }) as unknown as AdvisorBriefing;

  it("returns distinct greetings for each watch priorityCategory", () => {
    assert.equal(
      buildVoiceAdvisorGreeting(watchBriefing("imminent_commitment")),
      "You have a few upcoming payments to keep in mind. Would you like me to explain what to prioritize?"
    );
    assert.equal(
      buildVoiceAdvisorGreeting(watchBriefing("affordable_debt")),
      "You have some money to pay back. Would you like me to explain a safe way to repay it?"
    );
    const lowInc = buildVoiceAdvisorGreeting(
      watchBriefing("low_income_protection", "Start safety money: log a few days of spending so Flova can work out how much you need.")
    );
    const withGoal = buildVoiceAdvisorGreeting({
      ...watchBriefing("low_income_protection", "Start safety money: a first goal of ₹700 (one week of your usual spending)."),
      safetyGoalPaise: 70000,
    });
    assert.match(withGoal ?? "", /A good first goal is ₹700, one week of your usual spending/);
    // Weak week / falling earnings with a cushion already set: never claim there is no safety money.
    const slowWeek = buildVoiceAdvisorGreeting(
      watchBriefing("low_income_protection", "Keep a small reserve from today's Safe-to-Spend to protect against a slower earning week.")
    );
    assert.equal(slowWeek, "Your bills are fine, but a slower week could make money tight. Would you like me to explain how to keep a small reserve?");
    assert.equal(/no safety money|obligation/i.test(slowWeek ?? ""), false);
    assert.equal(
      lowInc,
      "Your bills are fine, but you have no safety money for slow days yet. Would you like me to explain how to build some?"
    );
    assert.equal(/obligation|bill due/i.test(lowInc ?? ""), false);

    assert.equal(
      buildVoiceAdvisorGreeting(watchBriefing("general_stability")),
      "Your money needs a little care this week. Would you like me to explain?"
    );
  });
});

describe("QA-1: NotFoundScreen route", () => {
  it("routes unknown paths to NotFoundScreen instead of redirecting to /", () => {
    const appPath = path.resolve(process.cwd(), "src/App.tsx");
    const src = fs.readFileSync(appPath, "utf8");
    assert.match(src, /path="\*"\s+element=\{<NotFoundScreen\s*\/>\}/);
    assert.doesNotMatch(src, /path="\*"\s+element=\{<Navigate\s+to="\/"/);
  });
});

describe("Voice greeting speaks the chosen language", () => {
  it("Hindi and Kannada greetings are written in their own script; unknown languages fall back to English", () => {
    const b = { overallStatus: "watch", priorityCategory: "low_income_protection", nextBestAction: "Start safety money", safetyGoalPaise: 140000 } as unknown as AdvisorBriefing;
    const hi = buildVoiceAdvisorGreeting(b, "hi")!;
    assert.match(hi, /[\u0900-\u097F]/);
    assert.match(hi, /1,400/);
    assert.match(buildVoiceAdvisorGreeting(b, "kn")!, /[\u0C80-\u0CFF]/);
    assert.match(buildVoiceAdvisorGreeting(b, "gu")!, /^Your bills are fine/);
    assert.match(buildVoiceAdvisorGreeting(b)!, /^Your bills are fine/);
  });
});
