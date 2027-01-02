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

Deno.test("speak-tts: FLOVA's voice is Bulbul v3 Shubh in every language (Hinglish: its V4 Flash voice)", async () => {
  const { SARVAM_TTS_ROUTES } = await import("../speak-tts/ttsConfig.ts");
  for (const [lang, r] of Object.entries(SARVAM_TTS_ROUTES)) {
    if (lang === "hinglish") assertEquals([r.model, r.speaker], ["bulbul:v4-flash", "shubh_enhi_ads"]);
    else assertEquals([r.model, r.speaker], ["bulbul:v3", "shubh"], lang);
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

Deno.test("speak-tts: FLOVA sounds like Flo-va and UPI is spelt out, in the text's script", async () => {
  const { speakableBrand, speakableTerms } = await import("../speak-tts/ttsConfig.ts");
  const say = (t: string, l: string) => speakableTerms(speakableBrand(t, l), l);
  assertEquals(say("Flova counts ₹119 with you.", "en"), "Flowva counts ₹119 with you.");
  assertEquals(say("FLOVA counts no money in cash.", "en"), "Flowva counts no money in cash.");
  assertEquals(say("Did you pay the ₹50 in cash, or by UPI / bank?", "en"), "Did you pay the ₹50 in cash, or by U P I / bank?");
  assertEquals(say("₹500 कैश में मिले या UPI / बैंक में?", "hi"), "₹500 कैश में मिले या यू पी आई / बैंक में?");
  assertEquals(say("फ्लोवा में UPIX नहीं", "hi"), "फ्लोवा में UPIX नहीं");
});
