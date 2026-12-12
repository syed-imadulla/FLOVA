import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EMPTY_CHECKIN,
  checkinQuestion,
  checkinSteps,
  checkinReason,
  needsCheckinToday,
  nextCheckinStep,
  ownMoney,
  readCashAndBank,
  readCheckinAmount,
  readCheckinAnswer,
  readCheckinChange,
  savedCheckinLang,
} from "../../checkin/voiceCheckin";
import { readName, readPayout, readVariability, readWork, readYesNo } from "../../onboarding/voiceOnboarding";
import { firstGradientColor, isDarkColor, parseCssColor, surfaceColor, toHex } from "../../app/statusBar";

describe("Phase 22j: voice check-in", () => {
  it("asks money held for others only of people who carry it", () => {
    assert.deepEqual(checkinSteps(false), ["cash", "bank", "summary"]);
    assert.deepEqual(checkinSteps(true), ["cash", "bank", "held", "summary"]);
  });

  it("reads amounts, with zero as a real answer, in every language", () => {
    assert.equal(readCheckinAmount("500"), 50000);
    assert.equal(readCheckinAmount("five hundred rupees"), 50000);
    assert.equal(readCheckinAmount("पांच सौ"), 50000);
    assert.equal(readCheckinAmount("zero"), 0);
    assert.equal(readCheckinAmount("0"), 0);
    assert.equal(readCheckinAmount("कुछ नहीं"), 0);
    assert.equal(readCheckinAmount("ಏನೂ ಇಲ್ಲ"), 0);
    assert.equal(readCheckinAmount("ஒன்றும் இல்லை"), 0);
    assert.equal(readCheckinAmount("ఏమీ లేదు"), 0);
    assert.equal(readCheckinAmount("hello"), null);
  });

  it("a date is never an amount", () => {
    assert.equal(readCheckinAmount("9th December"), null);
  });

  it("takes cash and bank in one breath and skips the bank question", () => {
    assert.deepEqual(readCashAndBank("800 cash and 2000 in bank"), { cash: 80000, bank: 200000 });
    const r = readCheckinAnswer("cash", "800 cash and 2000 in bank", EMPTY_CHECKIN);
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(nextCheckinStep("cash", false, r.answers), "summary");
      assert.equal(nextCheckinStep("cash", true, r.answers), "held");
    }
  });

  it("goes cash → bank → held → summary", () => {
    let a = EMPTY_CHECKIN;
    let r = readCheckinAnswer("cash", "300", a);
    assert.ok(r.ok);
    if (r.ok) a = r.answers;
    assert.equal(nextCheckinStep("cash", true, a), "bank");
    r = readCheckinAnswer("bank", "1200", a);
    assert.ok(r.ok);
    if (r.ok) a = r.answers;
    assert.equal(nextCheckinStep("bank", true, a), "held");
    r = readCheckinAnswer("held", "no", a);
    assert.ok(r.ok);
    if (r.ok) a = r.answers;
    assert.equal(a.held, 0);
    assert.equal(ownMoney(a), 150000);
  });

  it("refuses held money above cash + bank", () => {
    const r = readCheckinAnswer("held", "5000", { cash: 10000, bank: 20000, held: null });
    assert.deepEqual(r, { ok: false, tooMuch: true });
    const ok = readCheckinAnswer("held", "200", { cash: 10000, bank: 20000, held: null });
    assert.ok(ok.ok && ok.answers.held === 20000);
  });

  it("reads what to change in the summary", () => {
    assert.equal(readCheckinChange("change the bank"), "bank");
    assert.equal(readCheckinChange("कैश गलत है"), "cash");
    assert.equal(readCheckinChange("customer money"), "held");
  });

  it("speaks the summary in the chosen language with the total", () => {
    const a = { cash: 50000, bank: 100000, held: 20000 };
    assert.match(checkinQuestion("summary", "en", a), /₹1,300 is yours/);
    assert.match(checkinQuestion("summary", "hi", a), /₹1,300 आपका है/);
    assert.match(checkinQuestion("cash", "kn", a), /ಕ್ಯಾಶ್/);
  });

  it("offers a check-in on Home when today's is not done", () => {
    assert.equal(needsCheckinToday(null, "2026-12-09"), true);
    const now = new Date(2026, 11, 9, 10, 0).toISOString();
    assert.equal(needsCheckinToday(now, "2026-12-09"), false);
    assert.equal(needsCheckinToday(new Date(2026, 11, 8, 22, 0).toISOString(), "2026-12-09"), true);
  });

  it("asks for a cash count only when figures may have drifted, never back to back", () => {
    const at = (d: number) => new Date(2026, 11, d, 10, 0).toISOString();
    const today = "2026-12-20";
    assert.equal(checkinReason({ checkedAt: null, todayISO: today }), "first");
    assert.equal(checkinReason({ checkedAt: at(20), todayISO: today, unallocatedDeltaPaise: 500 }), null);
    // Below zero is wrong for sure, so FLOVA asks even right after a count (phone test: ₹1,187 paid
    // from a bank FLOVA counted at ₹180 an hour earlier left Bank at −₹1,007 with no ask).
    assert.equal(checkinReason({ checkedAt: at(20), todayISO: today, bankPaise: -100700 }), "negative");
    assert.equal(checkinReason({ checkedAt: at(19), todayISO: today, cashPaise: -100 }), "negative");
    assert.equal(checkinReason({ checkedAt: at(15), todayISO: today, unallocatedDeltaPaise: 0, cashPaise: 100, bankPaise: 100 }), null);
    assert.equal(checkinReason({ checkedAt: at(15), todayISO: today, unallocatedDeltaPaise: 10000 }), "unmarked");
    assert.equal(checkinReason({ checkedAt: at(15), todayISO: today, cashPaise: -500, bankPaise: 1000 }), "negative");
    assert.equal(checkinReason({ checkedAt: new Date(2026, 11, 5, 10, 0).toISOString(), todayISO: today }), "stale");
  });

  it("uses the saved voice language", () => {
    assert.equal(savedCheckinLang("hinglish"), "hi");
    assert.equal(savedCheckinLang("ta"), "ta");
    assert.equal(savedCheckinLang(null), "en");
  });

  it("onboarding opens the voice check-in, and Home links to it", () => {
    const onb = readFileSync(new URL("../../screens/OnboardingScreen.tsx", import.meta.url), "utf8");
    assert.match(onb, /\/checkin\/voice\?first=1/);
    const home = readFileSync(new URL("../../screens/HomeScreen.tsx", import.meta.url), "utf8");
    assert.match(home, /to="\/checkin\/voice"/);
    const app = readFileSync(new URL("../../App.tsx", import.meta.url), "utf8");
    assert.match(app, /path="\/checkin\/voice"/);
  });
});

describe("Phase 22j: onboarding hears local-script words", () => {
  it("app and work names written in local script", () => {
    assert.equal(readWork("मैं स्विगी में काम करता हूं"), "delivery");
    assert.equal(readWork("ಸ್ವಿಗ್ಗಿ ಡೆಲಿವರಿ"), "delivery");
    assert.equal(readWork("ஓலா ஓட்டுகிறேன்"), "driver");
    assert.equal(readWork("ఉబర్ నడుపుతాను"), "driver");
  });
  it("English pay words written in local script", () => {
    assert.equal(readPayout("डेली मिलता है"), "daily");
    assert.equal(readPayout("वीकली"), "weekly");
  });
  it("names after 'I am' in Indian languages", () => {
    assert.equal(readName("मैं सैयद हूँ"), "सैयद");
    assert.equal(readName("ನಾನು ರಾಮು"), "ರಾಮು");
    assert.equal(readName("நான் ரவி"), "ரவி");
  });
  it("romanised yes / no and 'sometimes more, sometimes less'", () => {
    assert.equal(readYesNo("illa"), false);
    assert.equal(readYesNo("haudu"), true);
    assert.equal(readVariability("कभी कम कभी ज़्यादा"), "variable");
  });
  it("the reply bubble never shows the previous answer while listening", () => {
    const onb = readFileSync(new URL("../../screens/OnboardingScreen.tsx", import.meta.url), "utf8");
    assert.match(onb, /const bubble = listening \? `\$\{speech\.finalText\} \$\{speech\.interim\}`\.trim\(\) : heard;/);
    assert.match(onb, /setHeard\(""\); \/\/ a new question starts/);
  });
});

describe("Phase 22j: status bar follows the screen", () => {
  it("parses colours", () => {
    assert.deepEqual(parseCssColor("rgb(11, 93, 79)"), { r: 11, g: 93, b: 79, a: 1 });
    assert.equal(parseCssColor("rgba(0, 0, 0, 0)")?.a, 0);
    assert.equal(toHex(parseCssColor("#fbf6ec")!), "#FBF6EC");
  });
  it("picks the first solid layer, skipping see-through ones", () => {
    assert.equal(
      surfaceColor([
        { backgroundColor: "rgba(0, 0, 0, 0)", backgroundImage: "none" },
        { backgroundColor: "rgba(255, 255, 255, 0.1)", backgroundImage: "none" },
        { backgroundColor: "rgb(11, 93, 79)", backgroundImage: "radial-gradient(rgba(255,255,255,0.1) 1.4px, transparent 1.6px)" },
      ]),
      "#0B5D4F"
    );
    assert.equal(surfaceColor([{ backgroundColor: "rgba(0, 0, 0, 0)", backgroundImage: "linear-gradient(rgb(15, 92, 76), rgb(8, 70, 58))" }]), "#0F5C4C");
    assert.equal(firstGradientColor("none"), null);
  });
  it("chooses white icons on green and dark icons on cream", () => {
    assert.equal(isDarkColor("#0B5D4F"), true);
    assert.equal(isDarkColor("#FBF6EC"), false);
  });
  it("no per-screen colour list is left in the layout", () => {
    const layout = readFileSync(new URL("../../app/AppLayout.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(layout, /isPeacockTop/);
  });
});
