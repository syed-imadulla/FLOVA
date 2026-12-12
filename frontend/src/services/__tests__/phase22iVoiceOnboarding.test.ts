import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_ANSWERS,
  nextStep,
  readAnswer,
  readLanguage,
  readName,
  readPayout,
  readRupees,
  readVariability,
  readWork,
  readYesNo,
  stepsFor,
} from "../../onboarding/voiceOnboarding";

describe("Phase 22i: voice onboarding reads spoken answers in every language", () => {
  it("picks the language by name, in English or its own script", () => {
    assert.equal(readLanguage("Kannada"), "kn");
    assert.equal(readLanguage("ಕನ್ನಡ"), "kn");
    assert.equal(readLanguage("हिंदी में"), "hi");
    assert.equal(readLanguage("Tamil please"), "ta");
    assert.equal(readLanguage("తెలుగు"), "te");
    assert.equal(readLanguage("hello"), null);
  });
  it("reads names from natural replies", () => {
    assert.equal(readName("My name is ravi kumar"), "Ravi Kumar");
    assert.equal(readName("मेरा नाम सुनीता है"), "सुनीता");
    assert.equal(readName("ನನ್ನ ಹೆಸರು ರಾಮು"), "ರಾಮು");
    assert.equal(readName("I spent 500 on food today ok"), null);
  });
  it("reads work, pay timing and income pattern", () => {
    assert.equal(readWork("I do Swiggy delivery"), "delivery");
    assert.equal(readWork("ऑटो चलाता हूँ"), "driver");
    assert.equal(readWork("ನಾನು ಅಂಗಡಿ ನಡೆಸ್ತೀನಿ"), "small_vendor");
    assert.equal(readWork("விவசாயம்"), "seasonal_worker");
    assert.equal(readWork("కూలీ పని"), "daily_wage");
    assert.equal(readPayout("every week"), "weekly");
    assert.equal(readPayout("रोज़ मिलते हैं"), "daily");
    assert.equal(readPayout("ಪ್ರತಿ ಕೆಲಸ ಆದ ಮೇಲೆ"), "per_job");
    assert.equal(readVariability("it changes a lot"), "variable");
    assert.equal(readVariability("ஒரே மாதிரி"), "regular");
    assert.equal(readVariability("yes"), "regular");
    assert.equal(readYesNo("ಹೌದು"), true);
    assert.equal(readYesNo("లేదు"), false);
  });
  it("reads spoken amounts and never takes a date as money", () => {
    assert.equal(readRupees("about three hundred"), 30000);
    assert.equal(readRupees("तीन सौ रुपये"), 30000);
    assert.equal(readRupees("ಐನೂರು"), 50000);
    assert.equal(readRupees("9th of December"), null);
  });
  it("skips optional questions, never guesses required ones", () => {
    const skip = readAnswer("living", "पता नहीं", EMPTY_ANSWERS, "hi");
    assert.ok(skip.ok && skip.answers.living === null);
    assert.equal(readAnswer("work", "hmm", EMPTY_ANSWERS, "en").ok, false);
  });
  it("asks about cash for others only for work that handles it", () => {
    assert.ok(stepsFor({ ...EMPTY_ANSWERS, work: "delivery" }).includes("cod"));
    assert.ok(!stepsFor({ ...EMPTY_ANSWERS, work: "freelancer" }).includes("cod"));
    assert.equal(nextStep("variability", { ...EMPTY_ANSWERS, work: "freelancer" }), "living");
  });
});

import { localValue, stripEcho } from "../../onboarding/voiceOnboarding";
describe("Phase 22i: echo and local summary", () => {
  it("drops FLOVA's own words the mic caught before the answer", () => {
    assert.equal(stripEcho("बुलाऊँ रवि", "मैं आपको किस नाम से बुलाऊँ?"), "रवि");
    assert.equal(stripEcho("ठीक है पैसे कब मिलते हैं रोज", "ठीक है। पैसे कब मिलते हैं? रोज़, हर हफ्ते"), "रोज");
    assert.equal(stripEcho("Ravi", "What should I call you?"), "Ravi");
  });
  it("shows summary values in the person's language", () => {
    assert.equal(localValue("hi", "work", "freelancer"), "फ्रीलांस");
    assert.equal(localValue("kn", "payout", "per_job"), "ಪ್ರತಿ ಕೆಲಸದ ನಂತರ");
    assert.equal(localValue("en", "work", "delivery"), null);
  });
});

import { isSkip } from "../../onboarding/voiceOnboarding";
describe("Phase 22i: skip said anywhere in the reply", () => {
  it("reads 'I don't know, skip it' as skip", () => {
    assert.ok(isSkip("I don't know skip it"));
    assert.ok(isSkip("not sure"));
    assert.ok(!isSkip("about 500"));
  });

  it("reads 'everyday' as one word, hyphenated, and Hinglish daily words", () => {
    for (const said of ["everyday", "Everyday.", "every-day", "I get paid everyday", "har din", "roz ka paisa", "daily basis", "Every day."]) {
      assert.equal(readPayout(said), "daily", said);
    }
  });

  it("keeps per-job, weekly and monthly answers as they were", () => {
    assert.equal(readPayout("after each order"), "per_job");
    assert.equal(readPayout("per trip"), "per_job");
    assert.equal(readPayout("after every job, every day"), "per_job");
    assert.equal(readPayout("weekly"), "weekly");
    assert.equal(readPayout("every week"), "weekly");
    assert.equal(readPayout("monthly salary"), "milestone");
  });

  it("a daily word beats a loose 'trip' or 'after work'", () => {
    assert.equal(readPayout("Every day after my trips"), "daily");
    assert.equal(readPayout("I get paid every day after work"), "daily");
  });

  it("reads variability next to 'everyday'", () => {
    assert.equal(readVariability("it changes everyday"), "variable");
    assert.equal(readVariability("same everyday"), "regular");
  });
});
