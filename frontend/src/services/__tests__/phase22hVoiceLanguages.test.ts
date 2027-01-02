import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyActionAnswer, actionQuestion, detectVoiceActions, readDateReply, type VoiceAction } from "../../voice/voiceActions";
import { looksLikeDate, wordsToDigits } from "../../voice/spokenNumbers";
import { localConfirmLine } from "../../voice/voiceActionText";

const T = "2026-12-09";
const G = { hasActiveGoal: false, activeGoalId: null, activeGoalTitle: null };
type Bill = Extract<VoiceAction, { kind: "bill" }>;

describe("Phase 22h: dates are dates, never money", () => {
  const [emi] = detectVoiceActions("I have upcoming EMI", T, G).actions as Bill[];
  it("a date reply to 'how much' is refused, so the amount is asked again", () => {
    for (const r of ["9th of December", "9th of this month", "on the 9th", "9 तारीख", "ಡಿಸೆಂಬರ್ 9"]) {
      assert.equal(applyActionAnswer(emi, "amount", r, T), null, r);
      assert.ok(looksLikeDate(r), r);
    }
  });
  it("the same replies answer 'when is it due'", () => {
    for (const r of ["9th of December", "9th of this month", "ninth of December", "December 9th", "9 तारीख", "9 ನೇ ತಾರೀಖು", "9 ஆம் தேதி", "9 వ తేదీ"]) {
      assert.equal((applyActionAnswer(emi, "dueDate", r, T) as Bill | null)?.dueDate, "2026-12-09", r);
    }
  });
  it("reads today, tomorrow, next week and months in every language", () => {
    assert.equal(readDateReply("कल", T), "2026-12-10");
    assert.equal(readDateReply("ನಾಳೆ", T), "2026-12-10");
    assert.equal(readDateReply("நாளை", T), "2026-12-10");
    assert.equal(readDateReply("రేపు", T), "2026-12-10");
    assert.equal(readDateReply("अगले हफ्ते", T), "2026-12-16");
    assert.equal(readDateReply("ಮುಂದಿನ ತಿಂಗಳು", T), "2027-01-09");
    assert.equal(readDateReply("20 दिसंबर", T), "2026-12-20");
    assert.equal(readDateReply("டிசம்பர் 20", T), "2026-12-20");
    assert.equal(readDateReply("3 महीने में", T), "2027-03-09");
  });
});

describe("Phase 22h: spoken numbers", () => {
  it("turns number words into digits in all languages", () => {
    assert.equal(wordsToDigits("five hundred"), "500");
    assert.equal(wordsToDigits("two thousand five hundred"), "2500");
    assert.equal(wordsToDigits("1.5 lakh"), "150000");
    assert.equal(wordsToDigits("पांच सौ"), "500");
    assert.equal(wordsToDigits("दो हजार"), "2000");
    assert.equal(wordsToDigits("ಐನೂರು"), "500");
    assert.equal(wordsToDigits("ಎರಡು ಸಾವಿರ"), "2000");
    assert.equal(wordsToDigits("ஐநூறு"), "500");
    assert.equal(wordsToDigits("ఐదు వందలు"), "500");
    assert.equal(wordsToDigits("ek hazaar"), "1000");
  });
  it("keeps small words that are not money", () => {
    assert.equal(wordsToDigits("I have one bill"), "I have one bill");
    assert.equal(wordsToDigits("Ravi ke saath gaya"), "Ravi ke saath gaya");
  });
  it("a spoken amount answers 'how much'", () => {
    const [emi] = detectVoiceActions("I have upcoming EMI", T, G).actions;
    assert.equal((applyActionAnswer(emi, "amount", "five thousand", T) as Bill).amountPaise, 500000);
    assert.equal((applyActionAnswer(emi, "amount", "पांच हजार", T) as Bill).amountPaise, 500000);
  });
});

describe("Phase 22h: questions and confirmations in the person's language", () => {
  const [emi] = detectVoiceActions("I have upcoming EMI", T, G).actions;
  it("asks in the person's language and keeps EMI in capitals in English", () => {
    assert.equal(actionQuestion(emi, "dueDate"), "When is the EMI due?");
    assert.equal(actionQuestion(emi, "amount"), "How much is the EMI?");
    assert.equal(actionQuestion(emi, "dueDate", "hi"), "EMI कब भरना है?");
    assert.equal(actionQuestion(emi, "dueDate", "kn"), "EMI ಯಾವಾಗ ಕಟ್ಟಬೇಕು?");
    assert.equal(actionQuestion(emi, "dueDate", "ta"), "EMI எப்போது கட்ட வேண்டும்?");
    assert.equal(actionQuestion(emi, "dueDate", "te"), "EMI ఎప్పుడు కట్టాలి?");
  });
  it("confirm lines in each language, English handled by the caller", () => {
    assert.match(localConfirmLine("kn", 1, "EMI ₹5,000")!, /ಹೌದು/);
    assert.match(localConfirmLine("hi", 3, "")!, /3/);
    assert.equal(localConfirmLine("en", 1, "x"), null);
  });
  it("Indian-language yes and once answer the repeat question", () => {
    const b = { ...emi, amountPaise: 500000, dueDate: "2026-12-20" } as Bill;
    assert.deepEqual((applyActionAnswer(b, "repeat", "ಹೌದು", T) as Bill).repeat, { unit: "month", every: 1 });
    assert.deepEqual((applyActionAnswer(b, "repeat", "हर महीने", T) as Bill).repeat, { unit: "month", every: 1 });
    assert.deepEqual((applyActionAnswer(b, "repeat", "ஒரு முறை", T) as Bill).skipped, ["repeat"]);
  });
});

describe("Phase 22h: the voice screen answers the open question first", () => {
  const voice = readFileSync(new URL("../../screens/VoiceScreen.tsx", import.meta.url), "utf8");
  it("only a sentence with its own money word becomes a new entry while asking", () => {
    assert.match(voice, /const isStrongStatement = isNewStatement && STRONG_RECORD_RE\.test\(text\);/);
    assert.match(voice, /cur\.actionAsk && !isStrongStatement && !wantsCancel && answerAction\(text, spoken, l\)/);
    assert.match(voice, /localRetryPrefix\(l\) \+ batchPromptLine\(cur, l\)/);
  });
  it("drops entries whose amount was never said", () => {
    assert.match(voice, /const spokenAmounts = amountsSaid\(said\);/);
  });
});

describe("Phase 22h: coming money and cash count work without the online helper", () => {
  it("reads coming money with who and when, and asks what is missing", () => {
    const [p] = detectVoiceActions("Swiggy will pay me 3000 on Friday", T, G).actions;
    assert.equal(p.kind, "payout");
    assert.deepEqual(p.kind === "payout" && [p.amountPaise, p.source, p.expectedDate], [300000, "Swiggy", "2026-12-11"]);
    const [q] = detectVoiceActions("3000 payment is coming", T, G).actions;
    assert.equal(q.kind, "payout");
    assert.ok(!detectVoiceActions("Ravi will pay me back 500", T, G).actions.some((a) => a.kind === "payout"));
  });
  it("reads a cash count, and never a spend as one", () => {
    const [c] = detectVoiceActions("I have 800 cash and 2000 in bank", T, G).actions;
    assert.deepEqual(c.kind === "cash" && [c.cashPaise, c.bankPaise], [80000, 200000]);
    assert.equal(detectVoiceActions("spent 200 cash on tea", T, G).actions.length, 0);
  });
});

it("an answer Flova did not understand gets 'sorry' and the question again, in the person's language", async () => {
  const { localRetryPrefix, localAmountQuestion } = await import("../../voice/voiceActionText");
  assert.match(localRetryPrefix("hi"), /^माफ़ कीजिए/);
  assert.match(localRetryPrefix("en"), /^Sorry/);
  assert.match(localRetryPrefix("ml"), /ക്ഷമിക്കണം/);
  assert.match(localAmountQuestion("kn"), /ರೂಪಾಯಿ/);
});

it("Hindi fraction amounts: डेढ़, ढाई, साढ़े, सवा, पौने", async () => {
  const { wordsToDigits } = await import("../../voice/spokenNumbers");
  assert.equal(wordsToDigits("आज डेढ़ हज़ार खर्च किए"), "आज 1500 खर्च किए");
  assert.equal(wordsToDigits("ढाई सौ"), "250");
  assert.equal(wordsToDigits("साढ़े तीन सौ"), "350");
  assert.equal(wordsToDigits("सवा दो सौ"), "225");
  assert.equal(wordsToDigits("पौने दो सौ"), "175");
  assert.equal(wordsToDigits("dedh lakh"), "150000");
  assert.equal(wordsToDigits("साढ़े 3 बजे"), "साढ़े 3 बजे");
});

it("'मैंने आज 1000 रुपए खर्च किए' asks what it was for before home or work; a real purpose does not", async () => {
  const { needsCategory, nextBatchAsk } = await import("../../voice/batchFollowUp");
  const c = (description: string) => ({ type: "expense", category: "other", description, amountPaise: 100000 }) as any;
  assert.equal(needsCategory(c("मैंने आज 1000 रुपए खर्च किए")), true);
  assert.equal(needsCategory(c("रुपए खर्च किए")), true);
  assert.equal(needsCategory(c("ಇವತ್ತು 1000 ರೂಪಾಯಿ ಖರ್ಚು ಮಾಡಿದೆ")), true);
  assert.equal(needsCategory(c("चाय")), false);
  assert.equal(needsCategory(c("ಊಟ")), false);
  assert.equal(nextBatchAsk([c("रुपए खर्च किए")])?.field, "category");
});

it("Google's Hindi output: glued number words are split, 'हां' and 'हजार' say nothing about the purpose", async () => {
  const { wordsToDigits } = await import("../../voice/spokenNumbers");
  const { needsCategory } = await import("../../voice/batchFollowUp");
  assert.equal(wordsToDigits("मैंने आजहजार रुपए"), "मैंने आज 1000 रुपए");
  assert.equal(wordsToDigits("हजाररुपए खर्च किया"), "1000 रुपए खर्च किया");
  assert.equal(wordsToDigits("आज पांचसौ रुपए"), "आज 500 रुपए");
  assert.equal(wordsToDigits("सौदा किया"), "सौदा किया");
  assert.equal(wordsToDigits("हजारों लोग"), "हजारों लोग");
  assert.equal(needsCategory({ type: "expense", category: "other", description: "हां मैंने आज हजार रुपए खर्च किया" } as any), true);
});

it("English said with Hindi chosen ('आई स्पेंट ट्वेंटी रुपीस') is not a purpose: ask what it was for", async () => {
  const { needsCategory } = await import("../../voice/batchFollowUp");
  const c = (description: string) => ({ type: "expense", category: "other", description, amountPaise: 2000 }) as any;
  assert.equal(needsCategory(c("आई स्पेंट ट्वेंटी रुपीस")), true);
  assert.equal(needsCategory(c("I spent twenty rupees")), true);
  assert.equal(needsCategory(c("maine bees rupaye kharch kiye")), true);
  assert.equal(needsCategory(c("आई स्पेंट 20 रुपीस ऑन पेट्रोल")), false);
});

it("English numbers in Hindi letters are read ('ट्वेंटी रुपीस' = 20), so the AI's ₹20 is kept", async () => {
  const { amountsSaid } = await import("../../voice/amountsSaid");
  assert.deepEqual([...amountsSaid("आई स्पेंट ट्वेंटी रुपीस")], [2000]);
  assert.deepEqual([...amountsSaid("फाइव हंड्रेड")], [50000]);
});

it("save question uses हाँ / नहीं and leaves out a zero side", async () => {
  const { batchConfirmLine } = await import("../../voice/voiceMessages");
  const hi = batchConfirmLine("hi", 1, 0, 2000);
  assert.ok(hi.includes("हाँ या नहीं"));
  assert.ok(!hi.includes("0 आए") && !hi.includes("कन्फर्म") && !hi.includes("रद्द"));
  assert.ok(batchConfirmLine("en", 2, 10000, 2000).includes("Say yes or no"));
});

it("a note that only copies the sentence is never a purpose ('50 खर्च हुए' asks what it was for)", async () => {
  const { needsCategory, dropCopiedNote } = await import("../../voice/batchFollowUp");
  const c = (description: string, category: string | null = null) => ({ type: "expense", category, description, amountPaise: 5000 }) as any;
  assert.equal(needsCategory(c("50 खर्च हुए")), true);
  assert.equal(dropCopiedNote(c("50 खर्च हुए"), "50 खर्च हुए।").description, null);
  assert.equal(dropCopiedNote(c("कुछ नया शब्द 50 वाला"), "कुछ नया शब्द 50 वाला").description, null);
  assert.equal(dropCopiedNote(c("50 पेट्रोल"), "आज 50 पेट्रोल में गए").description, null);
  assert.equal(dropCopiedNote(c("पेट्रोल"), "आज 50 पेट्रोल में गए").description, "पेट्रोल");
  assert.equal(dropCopiedNote(c("50 खर्च हुए", "food"), "50 खर्च हुए").description, "50 खर्च हुए");
});
