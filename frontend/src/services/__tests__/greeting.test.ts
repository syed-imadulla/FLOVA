import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { homeGreeting, timeGreeting } from "../../ui/greeting";
import { ONB_LANGS } from "../../onboarding/voiceOnboarding";
import { readFileSync } from "node:fs";

const at = (h: number) => new Date(2027, 0, 2, h, 30);

describe("greetings suit everyone", () => {
  it("greets by time of day", () => {
    assert.equal(timeGreeting(at(6)), "Good morning");
    assert.equal(timeGreeting(at(13)), "Good afternoon");
    assert.equal(timeGreeting(at(19)), "Good evening");
    assert.equal(timeGreeting(at(2)), "Good evening");
    assert.equal(homeGreeting("Syed", at(9)), "Good morning, Syed");
    assert.equal(homeGreeting("", at(9)), "Good morning");
  });

  it("uses no greeting word tied to one religion or region", () => {
    const words = /namaste|namaskar|नमस्ते|नमस्कार|ನಮಸ್ಕಾರ|வணக்கம்|నమస్కారం|sat sri akal|salaam|assalam/i;
    for (const l of ONB_LANGS) assert.doesNotMatch(l.hello, words, l.value);
    for (const f of ["src/screens/HomeScreen.tsx", "src/onboarding/voiceOnboarding.ts", "src/components/landing/PhoneAppPreview.tsx"]) {
      assert.doesNotMatch(readFileSync(f, "utf8"), words, f);
    }
  });
});
