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

Deno.test("speak-tts: every Sarvam route is Bulbul V4 Flash with a voice of its own language", async () => {
  const { SARVAM_TTS_ROUTES } = await import("../speak-tts/ttsConfig.ts");
  for (const [lang, r] of Object.entries(SARVAM_TTS_ROUTES)) {
    assertEquals(r.model, "bulbul:v4-flash", lang);
    const tag = lang === "hinglish" ? "enhi" : lang;
    assertEquals(r.speaker.split("_")[1], tag, `${lang} speaker ${r.speaker}`);
  }
});

Deno.test("speak-tts: answers use the paid voice, everything else is a prompt; only short number-free prompts are saved", async () => {
  const { ttsTier, isCacheablePrompt, promptCachePath } = await import("../speak-tts/ttsConfig.ts");
  assertEquals(ttsTier("answer"), "answer");
  assertEquals(ttsTier("prompt"), "prompt");
  assertEquals(ttsTier(undefined), "answer");
  assertEquals(isCacheablePrompt("prompt", "Did you pay in cash, or from your bank / UPI?"), true);
  assertEquals(isCacheablePrompt("prompt", "₹500 कैश में दिए?"), false);
  assertEquals(isCacheablePrompt("prompt", "५०० रुपये"), false);
  assertEquals(isCacheablePrompt("answer", "Did you pay in cash?"), false);
  assertEquals(isCacheablePrompt("prompt", "a".repeat(201)), false);
  const a = await promptCachePath("hi", "svc", "male", "हाँ बोलिए");
  const b = await promptCachePath("hi", "svc", "female", "हाँ बोलिए");
  assertEquals(a.startsWith("hi/") && a.endsWith(".wav") && !a.includes("हाँ"), true);
  assertEquals(a === b, false);
});
