import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DESIGN_WIDTH, fitScale } from "../../native/fitViewport";

describe("fit to every phone", () => {
  it("scales small phones down to the design width", () => {
    const { layoutWidth, scale } = fitScale(360);
    assert.equal(layoutWidth, DESIGN_WIDTH);
    assert.ok(scale > 0.9 && scale < 0.93);
  });
  it("never scales below 86% on very small phones", () => {
    const { layoutWidth, scale } = fitScale(320);
    assert.ok(scale >= 0.859 && scale <= 0.861);
    assert.ok(layoutWidth < DESIGN_WIDTH);
  });
  it("leaves phones near the design width and wider phones alone", () => {
    assert.equal(fitScale(393).scale, 1);
    assert.equal(fitScale(430).scale, 1);
    assert.equal(fitScale(800).scale, 1);
    assert.equal(fitScale(0).scale, 1);
  });
});

describe("privacy and consent", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  it("sign-up asks for 18+ consent before both email and Google sign-up", () => {
    const s = read("../../pages/auth/SignupPage.tsx");
    assert.match(s, /I am 18 or older/);
    assert.equal((s.match(/if \(!agreed\)/g) ?? []).length, 2);
  });
  it("Profile offers download and delete of all data", () => {
    const s = read("../../screens/ProfileScreen.tsx");
    assert.match(s, /Download full backup/);
    assert.match(s, /spreadsheet \(CSV\)/);
    assert.match(s, /Type DELETE to confirm/);
  });
  it("the APK never ships ad-tracking permissions or the Facebook SDK", () => {
    const m = read("../../../android/app/src/main/AndroidManifest.xml");
    for (const p of ["AD_ID", "ACCESS_ADSERVICES_TOPICS", "ACCESS_ADSERVICES_ATTRIBUTION"]) {
      assert.match(m, new RegExp(`${p}" tools:node="remove"`));
    }
    assert.match(read("../../../capacitor.config.ts"), /facebook: false/);
  });
  it("no Google Fonts request remains", () => {
    assert.doesNotMatch(read("../../../index.html"), /fonts\.googleapis/);
    assert.doesNotMatch(read("../../tactile.css"), /fonts\.googleapis/);
    assert.doesNotMatch(read("../../hero.css"), /fonts\.googleapis/);
  });
});

import { EMPTY_ANSWERS, questionFor, readAnswer, workWords } from "../../onboarding/voiceOnboarding";
import { mergeWorkUnderstanding, parseWorkUnderstanding } from "../workUnderstanding";

describe("any work can be described in onboarding", () => {
  it("keeps the person's own words", () => {
    assert.equal(workWords("I am a mehendi artist"), "Mehendi artist");
    assert.equal(workWords("i work as a tailor."), "Tailor");
    assert.equal(workWords("सिलाई का काम"), "सिलाई का काम");
    assert.equal(workWords("yes"), null);
    assert.equal(workWords("skip"), null);
    assert.equal(workWords("123"), null);
    assert.equal(workWords("other"), null);
  });
  it("accepts work no list could predict, as 'other' with their words", () => {
    const r = readAnswer("work", "I make bamboo baskets and sell at the weekly market", EMPTY_ANSWERS, "en");
    assert.ok(r.ok);
    if (r.ok) {
      assert.ok(r.answers.work === "other" || r.answers.work === "small_vendor");
      assert.match(r.answers.workLabel ?? "", /bamboo baskets/i);
    }
  });
  it("still knows common work instantly", () => {
    const r = readAnswer("work", "Swiggy delivery", EMPTY_ANSWERS, "en");
    assert.ok(r.ok && r.answers.work === "delivery");
  });
  it("a yes/no is still not a work answer", () => {
    assert.equal(readAnswer("work", "yes", EMPTY_ANSWERS, "en").ok, false);
  });
  it("the work-cost question uses costs of their own work", () => {
    assert.match(questionFor("workCost", "en", { ...EMPTY_ANSWERS, workCostHint: "henna cones or travel" }), /henna cones or travel/);
    assert.match(questionFor("workCost", "en", EMPTY_ANSWERS), /fuel or phone/);
    assert.match(questionFor("workCost", "hi", { ...EMPTY_ANSWERS, workCostHint: "धागा या कपड़ा" }), /धागा या कपड़ा/);
  });
  it("AI reading: known words win over an unsure 'other'; bad replies are ignored", () => {
    const cur = { work: "delivery" as const, workLabel: "Swiggy delivery", workCostHint: null };
    assert.equal(mergeWorkUnderstanding(cur, { category: "other", label: null, costExamples: null }).work, "delivery");
    const m = mergeWorkUnderstanding({ work: "other", workLabel: "Mehendi at weddings", workCostHint: null },
      { category: "service", label: "Mehendi artist", costExamples: "henna cones or travel" });
    assert.deepEqual(m, { work: "service", workLabel: "Mehendi artist", workCostHint: "henna cones or travel" });
    assert.equal(parseWorkUnderstanding({ category: "astronaut" }), null);
    assert.equal(parseWorkUnderstanding(null), null);
    assert.equal(parseWorkUnderstanding({ category: "driver", label: "Auto", cost_examples: "CNG or parking" })?.costExamples, "CNG or parking");
  });
});

describe("fillers are never taken as work", () => {
  it("ignores hmm, umm, hello, अच्छा", () => {
    for (const f of ["hmm", "Hmmm", "umm", "uh", "hello", "what?", "हम्म", "अच्छा", "ok"]) assert.equal(workWords(f), null, f);
    assert.equal(workWords("AC repair"), "AC repair");
  });
});

describe("work answers in Indian scripts", () => {
  it("keeps Hindi, Kannada, Tamil and Telugu answers", () => {
    for (const w of ["सिलाई का काम", "ಟೈಲರಿಂಗ್ ಕೆಲಸ", "தையல் வேலை", "కుట్టు పని"]) assert.equal(workWords(w), w, w);
  });
});
