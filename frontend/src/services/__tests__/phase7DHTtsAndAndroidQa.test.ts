import test from "node:test";
import assert from "node:assert/strict";
import { bhashiniAudio, bhashiniTtsBody, isLastingSarvamFailure, resolveTtsRoute, SARVAM_TTS_ROUTES, voiceGender } from "../../../../backend/supabase/functions/speak-tts/ttsConfig";
import { createTtsController, isSupportedTtsLanguage } from "../tts";
import {
  applyLanguageContinuity,
  createEmptySession,
  resolveSpeechLocale,
} from "../../ai/sessionContext";

test("7D: Bhashini route mapping gives every language its own family voice, and rejects Urdu/unknown", () => {
  const D = "ai4bharat/indic-tts-coqui-dravidian-gpu--t4";
  const I = "ai4bharat/indic-tts-coqui-indo_aryan-gpu--t4";
  const expected: Array<[string, string, string]> = [
    ["kn", "kn", D], ["kn-IN", "kn", D], ["te", "te", D], ["ta", "ta", D], ["ml", "ml", D],
    ["hi", "hi", I], ["mr", "mr", I], ["gu", "gu", I], ["pa", "pa", I],
    ["en", "en", "ai4bharat/indic-tts-coqui-misc-gpu--t4"],
    ["hinglish", "hi", I],
  ];
  for (const [lang, code, serviceId] of expected) {
    const r = resolveTtsRoute(lang);
    assert.equal(r.supported, true, `Expected ${lang} supported`);
    if (r.supported) {
      assert.equal(r.sourceLanguage, code);
      assert.equal(r.serviceId, serviceId);
      assert.equal(r.fallbackServiceId, "Bhashini/IITM/TTS");
    }
  }

  const body = bhashiniTtsBody("Namaskara", "kn", D, voiceGender(undefined));
  assert.deepEqual(body.pipelineTasks[0].config, { language: { sourceLanguage: "kn" }, serviceId: D, gender: "male", samplingRate: 22050 });
  assert.equal(voiceGender("female"), "female");
  assert.equal(voiceGender("anything"), "male");
  assert.equal(bhashiniAudio({ pipelineResponse: [{ audio: [{ audioContent: "UklGRg==" }] }] }), "UklGRg==");
  assert.equal(bhashiniAudio({ pipelineResponse: [] }), null);

  // Sarvam Bulbul stays first for every FLOVA language; out of credit (402) or a bad key skips it for a while.
  for (const lang of ["kn", "hi", "te", "ta", "ml", "en", "mr", "gu", "pa", "hinglish"]) {
    const r = resolveTtsRoute(lang);
    assert.ok(r.supported && SARVAM_TTS_ROUTES[r.languageKey], `Sarvam route for ${lang}`);
  }
  assert.equal(SARVAM_TTS_ROUTES.hinglish.model, "bulbul:v4-flash");
  assert.equal(isLastingSarvamFailure(402), true);
  assert.equal(isLastingSarvamFailure(503), false);

  // Urdu explicitly excluded & unsupported languages never silently become English
  for (const bad of ["ur", "ur-IN", "fr", "es"]) {
    const r = resolveTtsRoute(bad);
    assert.equal(r.supported, false);
    assert.equal(isSupportedTtsLanguage(bad), false);
  }
});

test("7D: Fallback hierarchy Bhashini -> Android Native -> Browser Speech -> Text-only", async () => {
  // 1. Bhashini succeeds
  const c1 = createTtsController({
    invokeServerVoice: async () => ({ audioBase64: "UklGRg==", mimeType: "audio/wav" }),
    playAudioDataUrl: async () => {},
    isAndroidNative: () => true,
    androidSpeak: async () => {
      throw new Error("Should not call Android when Bhashini succeeds");
    },
  });
  const r1 = await c1.speak("ನಮಸ್ಕಾರ", "kn");
  assert.deepEqual(r1, { played: true, provider: "server_voice", locale: "kn-IN" });

  // 2. Bhashini fails -> Android native succeeds
  const c2 = createTtsController({
    invokeServerVoice: async () => {
      throw new Error("Bhashini 502");
    },
    isAndroidNative: () => true,
    androidSpeak: async () => {},
    browserSpeak: async () => {
      throw new Error("Should not call browser when Android succeeds");
    },
  });
  const r2 = await c2.speak("नमस्ते", "mr");
  assert.deepEqual(r2, { played: true, provider: "android_native", locale: "mr-IN" });

  // 3. Bhashini + Android fail -> Browser speech succeeds
  const c3 = createTtsController({
    invokeServerVoice: async () => null,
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
    invokeServerVoice: async () => {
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
    invokeServerVoice: async () => {
      throw new Error("Should not invoke Bhashini for unsupported language");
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
    invokeServerVoice: async (txt) => ({ audioBase64: txt, mimeType: "audio/wav" }),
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
    invokeServerVoice: async () => ({ audioBase64: "first", mimeType: "audio/wav" }),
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

test("tts: answers ask for the paid voice, prompts (the default) for the free one", async () => {
  const tiers: Array<string | undefined> = [];
  const c = createTtsController({
    invokeServerVoice: async (_t, _l, tier) => {
      tiers.push(tier);
      return { audioBase64: "AAAA", mimeType: "audio/wav" };
    },
    playAudioDataUrl: async () => {},
    isAndroidNative: () => false,
  });
  await c.speak("Cash or bank?", "en");
  await c.speak("You can spend ₹300 today.", "en", "answer");
  assert.deepEqual(tiers, ["prompt", "answer"]);
});

test("tts: English text is spoken by an English voice even when Hindi or Kannada is chosen", async () => {
  const { spokenLanguage } = await import("../tts");
  const server = await import("../../../../backend/supabase/functions/speak-tts/ttsConfig");
  for (const f of [spokenLanguage, server.spokenLanguage]) {
    assert.equal(f("Your bills are fine, but you have no safety money for slow days yet.", "hi"), "en");
    assert.equal(f("Your bills are fine.", "kn"), "en");
    assert.equal(f("आपके बिल ठीक हैं।", "hi"), "hi");
    assert.equal(f("Aaj aapne 200 kharch kiye, 300 bacha hai", "hi"), "hinglish");
    assert.equal(f("₹500", "kn"), "kn");
    assert.equal(f("Hello there", "en"), "en");
  }
});

test("tts: FLOVA is spoken as one word in each language, never spelt out", async () => {
  const { speakableBrand } = await import("../tts");
  const server = await import("../../../../backend/supabase/functions/speak-tts/ttsConfig");
  for (const f of [speakableBrand, server.speakableBrand]) {
    assert.equal(f("FLOVA counts ₹119 with you.", "en"), "Flowva counts ₹119 with you.");
    assert.equal(f("FLOVA के हिसाब से ₹119 है।", "hi"), "फ्लोवा के हिसाब से ₹119 है।");
    assert.equal(f("FLOVA's view", "kn"), "ಫ್ಲೋವಾ's view");
    assert.equal(f("FLOVAX", "en"), "FLOVAX");
  }
});

test("tts: the server voice and the phone voice both get the one-word name", async () => {
  const sent: string[] = [];
  const c = createTtsController({ invokeServerVoice: async (t) => { sent.push(t); return null; }, androidSpeak: async (t) => { sent.push(t); }, isAndroidNative: () => true, playAudioDataUrl: async () => {} });
  await c.speak("FLOVA के हिसाब से", "hi");
  assert.deepEqual(sent, ["फ्लोवा के हिसाब से", "फ्लोवा के हिसाब से"]);
});
