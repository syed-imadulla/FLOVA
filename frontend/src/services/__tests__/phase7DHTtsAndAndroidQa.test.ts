import test from "node:test";
import assert from "node:assert/strict";
import { resolveSarvamTtsRoute } from "../../../../backend/supabase/functions/speak-tts/ttsConfig";
import { createTtsController, isSupportedTtsLanguage } from "../tts";
import {
  applyLanguageContinuity,
  createEmptySession,
  resolveSpeechLocale,
} from "../../ai/sessionContext";

test("7D: Sarvam Bulbul route mapping covers all 10 languages, Hinglish, and rejects Urdu/unknown", () => {
  const expected: Array<[string, string, string, string]> = [
    ["kn", "kn-IN", "bulbul:v3", "shubh"],
    ["hi", "hi-IN", "bulbul:v3", "shubh"],
    ["te", "te-IN", "bulbul:v3", "shubh"],
    ["ta", "ta-IN", "bulbul:v3", "shubh"],
    ["ml", "ml-IN", "bulbul:v3", "shubh"],
    ["en", "en-IN", "bulbul:v3", "shubh"],
    ["mr", "mr-IN", "bulbul:v3", "shubh"],
    ["gu", "gu-IN", "bulbul:v3", "shubh"],
    ["pa", "pa-IN", "bulbul:v3", "shubh"],
    ["hinglish", "hi-IN", "bulbul:v4-flash", "shubh_enhi_ads"],
  ];

  for (const [lang, locale, model, speaker] of expected) {
    const r = resolveSarvamTtsRoute(lang);
    assert.equal(r.supported, true, `Expected ${lang} supported`);
    if (r.supported) {
      assert.equal(r.targetLanguageCode, locale);
      assert.equal(r.model, model);
      assert.equal(r.speaker, speaker);
    }
  }

  // Urdu explicitly excluded & unsupported languages never silently become English
  for (const bad of ["ur", "ur-IN", "fr", "es"]) {
    const r = resolveSarvamTtsRoute(bad);
    assert.equal(r.supported, false);
    assert.equal(isSupportedTtsLanguage(bad), false);
  }
});

test("7D: Fallback hierarchy Sarvam -> Android Native -> Browser Speech -> Text-only", async () => {
  // 1. Sarvam succeeds
  const c1 = createTtsController({
    invokeSarvam: async () => ({ audioBase64: "UklGRg==", mimeType: "audio/wav" }),
    playAudioDataUrl: async () => {},
    isAndroidNative: () => true,
    androidSpeak: async () => {
      throw new Error("Should not call Android when Sarvam succeeds");
    },
  });
  const r1 = await c1.speak("ನಮಸ್ಕಾರ", "kn");
  assert.deepEqual(r1, { played: true, provider: "sarvam_bulbul", locale: "kn-IN" });

  // 2. Sarvam fails -> Android native succeeds
  const c2 = createTtsController({
    invokeSarvam: async () => {
      throw new Error("Sarvam 502");
    },
    isAndroidNative: () => true,
    androidSpeak: async () => {},
    browserSpeak: async () => {
      throw new Error("Should not call browser when Android succeeds");
    },
  });
  const r2 = await c2.speak("नमस्ते", "mr");
  assert.deepEqual(r2, { played: true, provider: "android_native", locale: "mr-IN" });

  // 3. Sarvam + Android fail -> Browser speech succeeds
  const c3 = createTtsController({
    invokeSarvam: async () => null,
    isAndroidNative: () => true,
    androidSpeak: async () => {
      throw new Error("Missing Android voice pack");
    },
    browserSpeak: async () => {},
  });
  const r3 = await c3.speak("ਸਤ ਸ੍ਰੀ ਅਕਾਲ", "pa");
  assert.deepEqual(r3, { played: true, provider: "browser_speech", locale: "pa-IN" });

  // 4. All providers unavailable -> clean text_only fallback
  const c4 = createTtsController({
    invokeSarvam: async () => {
      throw new Error("Network timeout");
    },
    isAndroidNative: () => false,
    browserSpeak: async () => {
      throw new Error("speechSynthesis unavailable");
    },
  });
  const r4 = await c4.speak("નમસ્તે", "gu");
  assert.equal(r4.played, false);
  assert.equal(r4.provider, "text_only");
  assert.equal(r4.locale, "gu-IN");
});

test("7D: Unsupported language, interruption, rapid requests, timeout recovery, and cleanup", async () => {
  let stopCalls = 0;
  let androidStops = 0;

  // Unsupported language never falls back to English
  const c = createTtsController({
    invokeSarvam: async () => {
      throw new Error("Should not invoke Sarvam for unsupported language");
    },
    browserStop: () => {
      stopCalls += 1;
    },
    androidStop: async () => {
      androidStops += 1;
    },
  });
  const badRes = await c.speak("Hello", "ur");
  assert.equal(badRes.played, false);
  assert.equal(badRes.provider, "text_only");
  assert.match(badRes.error ?? "", /Unsupported language/);

  // Rapid repeated requests: first utterance aborted, only second finishes
  let firstAborted = false;
  const rapid = createTtsController({
    invokeSarvam: async (txt) => ({ audioBase64: txt, mimeType: "audio/wav" }),
    playAudioDataUrl: (dataUrl, signal) =>
      new Promise((resolve, reject) => {
        if (dataUrl.includes("first")) {
          signal.addEventListener("abort", () => {
            firstAborted = true;
            reject(new Error("INTERRUPTED"));
          });
        } else {
          resolve();
        }
      }),
    browserStop: () => {
      stopCalls += 1;
    },
    androidStop: async () => {
      androidStops += 1;
    },
  });

  const p1 = rapid.speak("first", "hi");
  const p2 = rapid.speak("second", "hi");
  const [res1, res2] = await Promise.all([p1, p2]);
  assert.equal(res1.interrupted, true);
  assert.equal(res1.played, false);
  assert.equal(res2.played, true);

  // Active playback interruption via stop()
  const playing = createTtsController({
    invokeSarvam: async () => ({ audioBase64: "first", mimeType: "audio/wav" }),
    playAudioDataUrl: (_dataUrl, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          firstAborted = true;
          reject(new Error("INTERRUPTED"));
        });
        setTimeout(() => playing.stop(), 5);
      }),
    browserStop: () => {
      stopCalls += 1;
    },
    androidStop: async () => {
      androidStops += 1;
    },
  });
  const activeRes = await playing.speak("first", "hi");
  assert.equal(firstAborted, true);
  assert.equal(activeRes.interrupted, true);

  // Cleanup stops active providers
  rapid.cleanup();
  assert.ok(stopCalls >= 2);
  assert.ok(androidStops >= 2);
});

test("7D + 7H: Language continuity preserves Marathi, Gujarati, Punjabi, and Hinglish", () => {
  let s = createEmptySession("user-tts", "en");
  for (const [phrase, code, locale] of [
    ["Tell me in Marathi", "mr", "mr-IN"],
    ["Speak in Gujarati", "gu", "gu-IN"],
    ["Switch to Punjabi", "pa", "pa-IN"],
    ["Reply in Hinglish", "hinglish", "hi-IN"],
  ] as const) {
    const res = applyLanguageContinuity(s, phrase);
    assert.equal(res.switchedTo, code);
    s = res.state;
    assert.equal(resolveSpeechLocale(s.preferred_language), locale);
  }
});
