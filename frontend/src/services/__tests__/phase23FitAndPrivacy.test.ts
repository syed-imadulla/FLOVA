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
    assert.match(s, /Download my data/);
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
