import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { resolveSarvamTtsRoute } from "../speak-tts/ttsConfig.ts";

Deno.test("speak-tts ttsConfig: supports all 10 FLOVA languages and Hinglish", () => {
  const cases: Array<[string, string, string, string]> = [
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
  for (const [lang, locale, model, speaker] of cases) {
    const res = resolveSarvamTtsRoute(lang);
    assertEquals(res.supported, true);
    if (res.supported) {
      assertEquals(res.targetLanguageCode, locale);
      assertEquals(res.model, model);
      assertEquals(res.speaker, speaker);
    }
  }
});

Deno.test("speak-tts ttsConfig: explicitly rejects Urdu and unknown languages", () => {
  for (const bad of ["ur", "ur-IN", "fr", "de"]) {
    const res = resolveSarvamTtsRoute(bad);
    assertEquals(res.supported, false);
  }
});
