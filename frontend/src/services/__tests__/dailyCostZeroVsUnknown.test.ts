// Said "zero" / "nothing" → ₹0 (known). Skipped / "don't know" → unknown, the same on every screen.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  addDailyCostAsk,
  missingDailyCost,
  missingDailyCostFromInputs,
  usualDailyCostPaise,
} from "../../app/dailyCost";
import { readAnswer, EMPTY_ANSWERS, isZeroAmount } from "../../onboarding/voiceOnboarding";

describe("daily cost: zero is known, skipped is unknown", () => {
  it("adds home and work only when both are known; ₹0 counts as known", () => {
    assert.equal(usualDailyCostPaise({ dailyLivingEstimate: 0, dailyWorkEstimate: 5000 }), 5000);
    assert.equal(usualDailyCostPaise({ dailyLivingEstimate: 0, dailyWorkEstimate: 0 }), 0);
    assert.equal(usualDailyCostPaise({ dailyLivingEstimate: 30000, dailyWorkEstimate: 5000 }), 35000);
    // Imad's phone case: work ₹50, home skipped → unknown, never ₹50 a day.
    assert.equal(usualDailyCostPaise({ dailyLivingEstimate: null, dailyWorkEstimate: 5000 }), null);
    assert.equal(usualDailyCostPaise({ dailyLivingEstimate: null, dailyWorkEstimate: null }), null);
    assert.equal(usualDailyCostPaise(null), null);
  });

  it("names exactly which cost is missing, and how to say nothing", () => {
    assert.equal(missingDailyCost({ dailyLivingEstimate: null, dailyWorkEstimate: 5000 }), "home");
    assert.equal(missingDailyCost({ dailyLivingEstimate: 0, dailyWorkEstimate: null }), "work");
    assert.equal(missingDailyCost({ dailyLivingEstimate: 0, dailyWorkEstimate: 0 }), null);
    assert.match(addDailyCostAsk("home")!, /daily home cost.*Put 0 if it is nothing/);
    assert.equal(addDailyCostAsk(null), null);
    assert.equal(
      missingDailyCostFromInputs(["Daily living estimate is not provided", "Daily work estimate is not provided"]),
      "both"
    );
    assert.equal(missingDailyCostFromInputs([]), null);
  });

  it("onboarding: zero words save ₹0, don't-know words save unknown", () => {
    for (const said of ["zero", "0", "nothing", "₹0", "kuch nahi", "कुछ नहीं", "ಏನೂ ಇಲ್ಲ", "I don't spend anything, zero"]) {
      const r = readAnswer("living", said, EMPTY_ANSWERS, "en");
      assert.equal(r.ok && r.answers.living, 0, said);
    }
    for (const said of ["I don't know", "skip", "pata nahi", "पता नहीं", "not sure", "ಗೊತ್ತಿಲ್ಲ"]) {
      const r = readAnswer("living", said, EMPTY_ANSWERS, "en");
      assert.ok(r.ok, said);
      assert.equal(r.ok && r.answers.living, null, said);
    }
    const r = readAnswer("workCost", "about 300", EMPTY_ANSWERS, "en");
    assert.equal(r.ok && r.answers.workCost, 30000);
    assert.equal(isZeroAmount("I don't know, maybe zero"), false);
  });
});
