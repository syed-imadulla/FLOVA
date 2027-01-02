// =====================================================================
// speak-tts voice routes: Bhashini (Government of India) text-to-speech.
// Each language uses a voice trained for that language family (AI4Bharat
// Indic-TTS on Bhashini), with IIT Madras's Bhashini voice as the backup.
// Model list: https://dibd-bhashini.gitbook.io/bhashini-apis/available-models-for-usage
// =====================================================================

export type VoiceGender = "female" | "male";

export interface BhashiniTtsRoute {
  supported: true;
  languageKey: string;
  /** Bhashini language code (ISO-639-1). */
  sourceLanguage: string;
  /** Voice model tried first: trained for this language family. */
  serviceId: string;
  /** Voice model tried when the first one fails. */
  fallbackServiceId: string;
}

export interface BhashiniTtsUnsupported {
  supported: false;
  languageKey: string;
  error: string;
}

const DRAVIDIAN = "ai4bharat/indic-tts-coqui-dravidian-gpu--t4";
const INDO_ARYAN = "ai4bharat/indic-tts-coqui-indo_aryan-gpu--t4";
const ENGLISH = "ai4bharat/indic-tts-coqui-misc-gpu--t4";
const IITM = "Bhashini/IITM/TTS";

export const BHASHINI_TTS_ROUTES: Record<string, Omit<BhashiniTtsRoute, "supported" | "languageKey">> = {
  kn: { sourceLanguage: "kn", serviceId: DRAVIDIAN, fallbackServiceId: IITM },
  ta: { sourceLanguage: "ta", serviceId: DRAVIDIAN, fallbackServiceId: IITM },
  te: { sourceLanguage: "te", serviceId: DRAVIDIAN, fallbackServiceId: IITM },
  ml: { sourceLanguage: "ml", serviceId: DRAVIDIAN, fallbackServiceId: IITM },
  hi: { sourceLanguage: "hi", serviceId: INDO_ARYAN, fallbackServiceId: IITM },
  mr: { sourceLanguage: "mr", serviceId: INDO_ARYAN, fallbackServiceId: IITM },
  gu: { sourceLanguage: "gu", serviceId: INDO_ARYAN, fallbackServiceId: IITM },
  pa: { sourceLanguage: "pa", serviceId: INDO_ARYAN, fallbackServiceId: IITM },
  bn: { sourceLanguage: "bn", serviceId: INDO_ARYAN, fallbackServiceId: IITM },
  or: { sourceLanguage: "or", serviceId: INDO_ARYAN, fallbackServiceId: IITM },
  en: { sourceLanguage: "en", serviceId: ENGLISH, fallbackServiceId: IITM },
  // Hinglish replies are written in Latin or Devanagari Hindi: the Hindi voice reads both best.
  hinglish: { sourceLanguage: "hi", serviceId: INDO_ARYAN, fallbackServiceId: IITM },
};

/** Every Bhashini TTS model a request may ask for by name (voice comparison and switching). */
export const BHASHINI_TTS_MODELS = [
  DRAVIDIAN,
  INDO_ARYAN,
  ENGLISH,
  IITM,
  "Bhashini/IISC/TTS",
  "bhashini/bodhan/indic-tts",
  "bhashini/ai4b/indicf5-tts",
] as const;

export function allowedModel(raw: unknown): string | null {
  return typeof raw === "string" && (BHASHINI_TTS_MODELS as readonly string[]).includes(raw) ? raw : null;
}

/** Voice used for every language unless BHASHINI_TTS_GENDER says otherwise. */
// Male, to sound like the Sarvam voices (all male) that speak the answers.
export const DEFAULT_VOICE_GENDER: VoiceGender = "male";

export function voiceGender(raw: string | undefined | null): VoiceGender {
  return raw?.trim().toLowerCase() === "female" ? "female" : DEFAULT_VOICE_GENDER;
}

/**
 * Resolves a FLOVA language code or BCP-47 locale (kn, kn-IN, hinglish) to a Bhashini voice route.
 * Unknown languages (Urdu included, which FLOVA does not speak) are rejected.
 */
export function resolveTtsRoute(language?: string): BhashiniTtsRoute | BhashiniTtsUnsupported {
  const raw = (language ?? "en").trim().toLowerCase();
  if (!raw || raw === "auto") {
    return { supported: true, languageKey: "en", ...BHASHINI_TTS_ROUTES.en };
  }
  const normalized = raw.endsWith("-in") ? raw.slice(0, -3) : raw;
  const route = BHASHINI_TTS_ROUTES[normalized];
  if (!route) {
    return { supported: false, languageKey: normalized, error: `Language '${language}' is not supported by FLOVA TTS.` };
  }
  return { supported: true, languageKey: normalized, ...route };
}

/** The Bhashini compute request for one sentence or reply. */
export function bhashiniTtsBody(text: string, sourceLanguage: string, serviceId: string, gender: VoiceGender) {
  return {
    pipelineTasks: [
      {
        taskType: "tts",
        config: { language: { sourceLanguage }, serviceId, gender, samplingRate: 22050 },
      },
    ],
    inputData: { input: [{ source: text }] },
  };
}

/** The base64 WAV in a Bhashini compute answer, or null. */
export function bhashiniAudio(data: unknown): string | null {
  const audio = (data as { pipelineResponse?: Array<{ audio?: Array<{ audioContent?: unknown }> }> })?.pipelineResponse?.[0]
    ?.audio?.[0]?.audioContent;
  return typeof audio === "string" && audio.length > 0 ? audio : null;
}

// ---------------------------------------------------------------------
// Sarvam Bulbul: the first choice (most natural voice). Bhashini is the
// backup when Sarvam is out of credit, slow or down.
// ---------------------------------------------------------------------
export interface SarvamRoute {
  targetLanguageCode: string;
  model: "bulbul:v4-flash";
  speaker: string;
}

// Bulbul V4 Flash costs a third less than v3 and answers faster. Its voices belong to one language each
// (v3 names such as "shubh" are refused), so each language gets a male voice of its own.
export const SARVAM_TTS_ROUTES: Record<string, SarvamRoute> = {
  kn: { targetLanguageCode: "kn-IN", model: "bulbul:v4-flash", speaker: "chetan_kn_conversation" },
  hi: { targetLanguageCode: "hi-IN", model: "bulbul:v4-flash", speaker: "shubh_hi_customer" },
  te: { targetLanguageCode: "te-IN", model: "bulbul:v4-flash", speaker: "srinath_te_customer" },
  ta: { targetLanguageCode: "ta-IN", model: "bulbul:v4-flash", speaker: "arun_ta_customer" },
  ml: { targetLanguageCode: "ml-IN", model: "bulbul:v4-flash", speaker: "sreejith_ml_customer" },
  en: { targetLanguageCode: "en-IN", model: "bulbul:v4-flash", speaker: "shubh_en_numbers" },
  mr: { targetLanguageCode: "mr-IN", model: "bulbul:v4-flash", speaker: "nilesh_mr_conversation" },
  gu: { targetLanguageCode: "gu-IN", model: "bulbul:v4-flash", speaker: "bhavik_gu_conversation" },
  pa: { targetLanguageCode: "pa-IN", model: "bulbul:v4-flash", speaker: "anand_pa_conversation" },
  hinglish: { targetLanguageCode: "hi-IN", model: "bulbul:v4-flash", speaker: "shubh_enhi_ads" },
};

/** Sarvam statuses that will not fix themselves on the next reply (bad key, no credit). */
export function isLastingSarvamFailure(status: number): boolean {
  return status === 401 || status === 402 || status === 403;
}

// ---------------------------------------------------------------------
// Tiers: answers to the person's questions use the paid voice (Sarvam);
// FLOVA's own questions and prompts use Bhashini, which is free.
// ---------------------------------------------------------------------
export type TtsTier = "answer" | "prompt";

/** Apps before 2.11.3 send no tier: treat them as before (answers), so their voice does not change. */
export function ttsTier(raw: unknown): TtsTier {
  return raw === "prompt" ? "prompt" : "answer";
}

const ANY_DIGIT = /[0-9\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F]/;
export const MAX_CACHED_CHARS = 200;

/**
 * Prompt audio worth saving and replaying: short lines with no number in them ("Cash or bank?",
 * "Say yes to save it"). Lines with amounts are personal and rarely repeat; answers are never saved.
 */
export function isCacheablePrompt(tier: TtsTier, text: string): boolean {
  return tier === "prompt" && text.length > 0 && text.length <= MAX_CACHED_CHARS && !ANY_DIGIT.test(text);
}

/** Storage path for saved audio: a hash of everything that shapes the sound, never the text itself. */
export async function promptCachePath(language: string, serviceId: string, gender: string, text: string): Promise<string> {
  const bytes = new TextEncoder().encode(`v1|${language}|${serviceId}|${gender}|${text}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${language}/${hex}.wav`;
}

// ---------------------------------------------------------------------
// The voice must match the script the text is written in: English text
// sent with "hi" was read by a Hindi voice and sounded like no language.
// ---------------------------------------------------------------------
const INDIC_LETTER = /[\u0900-\u0D7F]/;
const LATIN_LETTER = /[A-Za-z]/;
const HINGLISH_WORD = /\b(hai|hain|kya|aap|aapne|aapka|mein|main|maine|ka|ki|ke|ko|nahi|nahin|kar|karo|diya|diye|liya|rupaye|rupay|paisa|paise|aaj|kal|bacha|kharch|wapas|bolo|bataiye)\b/gi;

/** The language to speak `text` in: the chosen one, unless the text is plain Latin script (then English, or Hinglish). */
export function spokenLanguage(text: string, chosen: string): string {
  const base = chosen.trim().toLowerCase().split(/[-_]/)[0];
  if (base === "en" || base === "hinglish") return chosen;
  if (INDIC_LETTER.test(text) || !LATIN_LETTER.test(text)) return chosen;
  const hinglish = (text.match(HINGLISH_WORD) ?? []).length;
  return base === "hi" && hinglish >= 2 ? "hinglish" : "en";
}

// "FLOVA" in capitals is spelt out letter by letter by the voices. Say it as one word, in the text's script.
const BRAND_SPOKEN: Record<string, string> = {
  hi: "फ्लोवा", mr: "फ्लोवा", kn: "ಫ್ಲೋವಾ", te: "ఫ్లోవా", ta: "ஃப்ளோவா", ml: "ഫ്ലോവ", gu: "ફ્લોવા", pa: "ਫਲੋਵਾ",
};

/** Writes FLOVA so it is spoken as one word ("Flova", "फ्लोवा"), never as letters. */
export function speakableBrand(text: string, language: string): string {
  const base = language.trim().toLowerCase().split(/[-_]/)[0];
  // "Flova" in English is read "Flah-va"; "Flowva" sounds like the name (Flo-va).
  const word = BRAND_SPOKEN[base] ?? "Flowva";
  return text.replace(/(?<![A-Za-z])FLOVA(?![A-Za-z])/gi, word);
}

// Letter names the voices read as one word ("UPI" → "appy"): spell them out, in the text's script.
const UPI_SPOKEN: Record<string, string> = { hi: "यू पी आई", mr: "यू पी आई" };

/** Writes short forms so they are spoken letter by letter: "UPI" → "U P I" / "यू पी आई". */
export function speakableTerms(text: string, language: string): string {
  const base = language.trim().toLowerCase().split(/[-_]/)[0];
  return text.replace(/(?<![A-Za-z])UPI(?![A-Za-z])/g, UPI_SPOKEN[base] ?? "U P I");
}
