// FLOVA Phase E3 | Voice commands in any script and localised spoken status lines.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isExplicitConfirmationUtterance } from "../../ai/sessionContext";
import { toPaise } from "../../lib/money";
import {
  MAX_AUTO_LISTENS,
  shouldListenAgain,
  shouldListenForReply,
} from "../../voice/conversationMode";
import { detectReplyLanguageCommand } from "../../voice/replyLanguage";
import {
  isBareYes,
  isConfirmCommand,
  isDiscardCommand,
  mayBypassEchoGuard,
  normalizeCommandText,
} from "../../voice/spokenCommands";
import {
  cancelledLine,
  confirmOrDiscardLine,
  savedLine,
} from "../../voice/voiceMessages";
import { resolveAnswerLanguage } from "../askFlova";

describe("Phase E3: normalizeCommandText", () => {
  it("normalises Indian-script command spellings back to English letters", () => {
    assert.equal(normalizeCommandText("कन्फर्म एंड सेव"), "confirm and save");
    assert.equal(normalizeCommandText("डिस्कार्ड"), "discard");
    assert.equal(normalizeCommandText("कैंसल करो"), "cancel करो");
    assert.equal(normalizeCommandText("रिप्लाई इन कन्नड़"), "reply in kannada");
    assert.equal(normalizeCommandText("ಕನ್ಫರ್ಮ್ ಮಾಡಿ"), "confirm ಮಾಡಿ");
    assert.equal(normalizeCommandText("ಕನ್ನಡದಲ್ಲಿ ಹೇಳು"), "ಕನ್ನಡದಲ್ಲಿ ಹೇಳು");
    assert.equal(normalizeCommandText("आज मैंने हजार रुपए कमाए"), "आज मैंने हजार रुपए कमाए");
    assert.equal(normalizeCommandText("Confirm and SAVE"), "confirm and save");
  });
});

describe("Phase E3: explicit confirmation with Hindi letters", () => {
  it("recognises normalised Devanagari confirmation phrases and rejects negations", () => {
    assert.equal(isExplicitConfirmationUtterance(normalizeCommandText("कन्फर्म एंड सेव")), true);
    assert.equal(isExplicitConfirmationUtterance(normalizeCommandText("यस सेव इट")), true);
    // The protected check misses "no" words in Indian letters; voice confirmation uses isConfirmCommand.
    for (const no of ["नहीं सेव मत करो", "मत सेव करो", "नहीं सेव करो", "ಬೇಡ ಸೇವ್ ಮಾಡಿ", "ಸೇವ್ ಮಾಡಬೇಡ", "వద్దు సేవ్", "வேண்டாம் சேவ்", "വേണ്ട സേവ്", "નહીં સેવ", "ਨਹੀਂ ਸੇਵ", "no save it", "don't save"]) {
      assert.equal(isConfirmCommand(normalizeCommandText(no)), false, no);
    }
    for (const yes of ["कन्फर्म एंड सेव", "यस सेव इट", "हाँ", "सेव करो ना", "ಹೌದು", "Confirm and save", "confirm karo"]) {
      assert.equal(isConfirmCommand(normalizeCommandText(yes)), true, yes);
    }
    assert.equal(isDiscardCommand(normalizeCommandText("मत सेव करो")), true);
  });
});

describe("Phase E3: isDiscardCommand", () => {
  it("accepts discard/cancel commands across English and Indian scripts", () => {
    for (const phrase of [
      "discard",
      "discard it",
      "please cancel",
      "delete this",
      "don't save it",
      normalizeCommandText("कैंसल करो"),
      normalizeCommandText("डिस्कार्ड"),
      normalizeCommandText("सेव मत करो"),
      "रद्द कर दो",
      "ಬೇಡ",
      normalizeCommandText("ಸೇವ್ ಮಾಡಬೇಡ"),
      "వద్దు",
      "வேண்டாம்",
      "വേണ്ട",
      "રદ કરો",
      "ਰੱਦ ਕਰੋ",
    ]) {
      assert.equal(isDiscardCommand(phrase), true, phrase);
    }
  });

  it("rejects confirmations, amounts with digits, questions, and long sentences", () => {
    for (const phrase of [
      "confirm and save",
      "spent 200 on petrol",
      "cancel 500",
      "How much did I earn today?",
      "I want to cancel my rent bill next month please",
    ]) {
      assert.equal(isDiscardCommand(phrase), false, phrase);
    }
  });
});

describe("Phase E3: isBareYes", () => {
  it("matches bare yes utterances and rejects longer or numeric utterances", () => {
    for (const phrase of [
      "yes",
      "हाँ",
      normalizeCommandText("यस"),
      "ಹೌದು",
      "ok",
      "ji haan",
    ]) {
      assert.equal(isBareYes(phrase), true, phrase);
    }
    assert.equal(isBareYes("yes I spent 200"), false);
    assert.equal(isBareYes("how much"), false);
  });
});

describe("Phase E3: reply language in other scripts", () => {
  it("detects reply language commands on normalised text", () => {
    const r1 = detectReplyLanguageCommand(normalizeCommandText("रिप्लाई इन कन्नड़"));
    assert.equal(r1?.kind, "set");
    assert.equal(r1?.kind === "set" ? r1.code : null, "kn");

    const r2 = detectReplyLanguageCommand(normalizeCommandText("कन्नड़ में बताओ"));
    assert.equal(r2?.kind, "set");
    assert.equal(r2?.kind === "set" ? r2.code : null, "kn");

    const r3 = detectReplyLanguageCommand(normalizeCommandText("इंग्लिश में जवाब दो"));
    assert.equal(r3?.kind, "set");
    assert.equal(r3?.kind === "set" ? r3.code : null, "en");

    const r4 = detectReplyLanguageCommand(normalizeCommandText("ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಹೇಳು"));
    assert.equal(r4?.kind, "set");
    assert.equal(r4?.kind === "set" ? r4.code : null, "en");

    const r5 = detectReplyLanguageCommand("reply in my language");
    assert.equal(r5?.kind, "clear");
  });
});

describe("Phase E3: mayBypassEchoGuard", () => {
  it("bypasses echo guard only for short commands heard after FLOVA stopped speaking", () => {
    assert.equal(
      mayBypassEchoGuard({
        normalised: "yes confirm and save it",
        listenStartedAt: 2000,
        lastSpeechEndedAt: 1000,
      }),
      true
    );
    assert.equal(
      mayBypassEchoGuard({
        normalised: "yes confirm and save it",
        listenStartedAt: 500,
        lastSpeechEndedAt: 1000,
      }),
      false
    );
    assert.equal(
      mayBypassEchoGuard({
        normalised: "please say confirm and save or yes save it to save",
        listenStartedAt: 2000,
        lastSpeechEndedAt: 1000,
      }),
      false
    );
  });
});

describe("Phase E3: shouldListenForReply", () => {
  it("allows listening with a waiting draft while keeping all other blockers and leaving shouldListenAgain unchanged", () => {
    const base = {
      spoken: true,
      keepListening: true,
      played: true,
      voiceMode: true,
      browserSpeech: true,
      visible: true,
      autoListens: 0,
    };
    assert.equal(shouldListenForReply(base), true);
    assert.equal(shouldListenForReply({ ...base, played: false }), false);
    assert.equal(shouldListenForReply({ ...base, keepListening: false }), false);
    assert.equal(shouldListenForReply({ ...base, autoListens: MAX_AUTO_LISTENS }), false);

    assert.equal(shouldListenAgain({ ...base, hasPendingAction: true }), false);
  });
});

describe("Phase E3: resolveAnswerLanguage with Hinglish chip", () => {
  it("keeps Hinglish when Devanagari text arrives on the Hinglish chip", () => {
    assert.equal(resolveAnswerLanguage("hinglish", "आज मैंने कितना कमाया?"), "hinglish");
    assert.equal(resolveAnswerLanguage("auto", "आज मैंने कितना कमाया?"), "hi");
    assert.equal(resolveAnswerLanguage("hinglish", "आज…", "kn"), "kn");
  });
});

describe("Phase E3: voiceMessages", () => {
  const SCRIPT_RANGES: Record<string, RegExp> = {
    hi: /^[\u0900-\u097F]$/,
    mr: /^[\u0900-\u097F]$/,
    kn: /^[\u0C80-\u0CFF]$/,
    te: /^[\u0C00-\u0C7F]$/,
    ta: /^[\u0B80-\u0BFF]$/,
    ml: /^[\u0D00-\u0D7F]$/,
    gu: /^[\u0A80-\u0AFF]$/,
    pa: /^[\u0A00-\u0A7F]$/,
  };
  const INDIAN_LETTER_RE = /[\u0900-\u0D7F]/;

  it("formats all 10 languages in their own script without double rupee signs", () => {
    const langs = ["en", "hinglish", "hi", "mr", "kn", "te", "ta", "ml", "gu", "pa"];
    const amt = toPaise("1000");

    for (const l of langs) {
      const lines = [
        confirmOrDiscardLine(l, "income", amt),
        confirmOrDiscardLine(l, "expense", amt),
        savedLine(l, "income", amt),
        savedLine(l, "expense", amt),
        cancelledLine(l),
      ];
      for (const line of lines) {
        assert.ok(line.length > 0, `empty line for ${l}`);
        assert.equal(line.includes("₹₹"), false, `double rupee in ${l}: ${line}`);

        if (l === "en" || l === "hinglish") {
          assert.equal(INDIAN_LETTER_RE.test(line), false, `unexpected Indian letter in ${l}: ${line}`);
        } else {
          const ownRe = SCRIPT_RANGES[l];
          for (const ch of line) {
            if (ch === "\u0964" || ch === "\u0965") continue; // danda
            if (INDIAN_LETTER_RE.test(ch)) {
              assert.equal(ownRe.test(ch), true, `foreign script char ${ch} (U+${ch.codePointAt(0)?.toString(16)}) in ${l}: ${line}`);
            }
          }
        }
      }
    }

    const enIncome = confirmOrDiscardLine("en", "income", amt);
    assert.ok(enIncome.includes("1,000"));
    assert.ok(enIncome.includes("Income"));
    assert.equal(cancelledLine("xx"), cancelledLine("en"));
  });
});

describe("Phase E3: the protected confirmation check spots 'no' in every script", () => {
  it("never treats a 'don't save' as a yes, before or after normalising", () => {
    for (const no of ["मत सेव करो", "नहीं सेव करो", "नहीं, हाँ", "ಬೇಡ ಸೇವ್ ಮಾಡಿ", "ಸೇವ್ ಮಾಡಬೇಡ", "వద్దు సేవ్", "வேண்டாம் சேவ்", "വേണ്ട സേവ്", "નહીં સેવ", "ਨਹੀਂ ਸੇਵ", "nahi save karo", "mat save karo"]) {
      assert.equal(isExplicitConfirmationUtterance(no), false, no);
      assert.equal(isExplicitConfirmationUtterance(normalizeCommandText(no)), false, `${no} (normalised)`);
    }
  });
  it("still accepts every real yes", () => {
    for (const yes of ["Yes, save it.", "Confirm and save", "हाँ", "सेव करो", "सेव करो ना", "ಹೌದು", "ಸೇವ್ ಮಾಡಿ", "అవును", "ஆம்", "അതെ"]) {
      assert.equal(isExplicitConfirmationUtterance(yes), true, yes);
    }
  });
});

import { conversationEndKind, isAcknowledgement, isConversationEnd as endsTalk } from "../../voice/conversationMode";
import { goodbyeLine } from "../../voice/voiceMessages";

describe("Phase E3: goodbye words stop the conversation", () => {
  it("recognises thanks, bye, stop and ok, alone or mixed, in any script", () => {
    const cases: Array<[string, string]> = [
      ["थैंक यू धन्यवाद", "thanks"], ["धन्यवाद", "thanks"], ["ठीक है धन्यवाद", "thanks"], ["ok thanks", "thanks"],
      ["thank you so much", "thanks"], ["ಸರಿ ಧನ್ಯವಾದಗಳು", "thanks"], ["நன்றி", "thanks"], ["शुक्रिया जी", "thanks"],
      ["ok bye", "bye"], ["बाय", "bye"], ["stop", "stop"], ["बस इतना ही", "stop"], ["ಸಾಕು", "stop"],
      ["ठीक है", "ok"], ["okay", "ok"], ["ಸರಿ", "ok"], ["अच्छा ठीक है", "ok"],
    ];
    for (const [t, kind] of cases) assert.equal(conversationEndKind(normalizeCommandText(t)), kind, t);
  });
  it("never ends on a real request", () => {
    for (const t of ["ok how much did I earn today", "thank you, and this week?", "stop the rent reminder", "ठीक है, कल कितना खर्च हुआ?", "spent 200 on petrol", "how much did I earn"]) {
      assert.equal(conversationEndKind(normalizeCommandText(t)), null, t);
    }
  });
  it("a plain ok is an acknowledgement, not a hard stop", () => {
    assert.equal(isAcknowledgement("ठीक है"), true);
    assert.equal(endsTalk("ठीक है"), false);
    assert.equal(endsTalk(normalizeCommandText("थैंक यू धन्यवाद")), true);
  });
  it("has a goodbye in every language, written in its own script", () => {
    const SCRIPTS: Record<string, RegExp> = {
      hi: /[\u0900-\u097F]/, mr: /[\u0900-\u097F]/, kn: /[\u0C80-\u0CFF]/, te: /[\u0C00-\u0C7F]/,
      ta: /[\u0B80-\u0BFF]/, ml: /[\u0D00-\u0D7F]/, gu: /[\u0A80-\u0AFF]/, pa: /[\u0A00-\u0A7F]/,
    };
    const ANY = /[\u0900-\u0963\u0966-\u0D7F]/g;
    for (const kind of ["thanks", "bye", "stop", "ok"] as const) {
      for (const [code, own] of Object.entries(SCRIPTS)) {
        const letters = goodbyeLine(code, kind).match(ANY) ?? [];
        assert.ok(letters.length > 0 && letters.every((c) => own.test(c)), `${code} ${kind}`);
      }
      assert.doesNotMatch(goodbyeLine("en", kind), ANY);
      assert.doesNotMatch(goodbyeLine("hinglish", kind), ANY);
    }
    assert.match(goodbyeLine("hinglish", "thanks"), /swagat/);
  });
});
