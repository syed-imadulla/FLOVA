import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { resolveTtsRoute } from "../speak-tts/ttsConfig.ts";

Deno.test("speak-tts ttsConfig: every FLOVA language and Hinglish has a Bhashini voice", () => {
  for (const lang of ["kn", "hi", "te", "ta", "ml", "en", "mr", "gu", "pa", "hinglish"]) {
    const res = resolveTtsRoute(lang);
    assertEquals(res.supported, true);
    if (res.supported) assertEquals(res.fallbackServiceId, "Bhashini/IITM/TTS");
  }
});

Deno.test("speak-tts ttsConfig: explicitly rejects Urdu and unknown languages", () => {
  for (const bad of ["ur", "ur-IN", "fr", "de"]) {
    assertEquals(resolveTtsRoute(bad).supported, false);
  }
});
