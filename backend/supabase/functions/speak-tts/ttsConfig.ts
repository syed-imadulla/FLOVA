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
export const DEFAULT_VOICE_GENDER: VoiceGender = "female";

export function voiceGender(raw: string | undefined | null): VoiceGender {
  return raw?.trim().toLowerCase() === "male" ? "male" : DEFAULT_VOICE_GENDER;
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
  model: "bulbul:v3" | "bulbul:v4-flash";
  speaker: string;
}

export const SARVAM_TTS_ROUTES: Record<string, SarvamRoute> = {
  kn: { targetLanguageCode: "kn-IN", model: "bulbul:v3", speaker: "shubh" },
  hi: { targetLanguageCode: "hi-IN", model: "bulbul:v3", speaker: "shubh" },
  te: { targetLanguageCode: "te-IN", model: "bulbul:v3", speaker: "shubh" },
  ta: { targetLanguageCode: "ta-IN", model: "bulbul:v3", speaker: "shubh" },
  ml: { targetLanguageCode: "ml-IN", model: "bulbul:v3", speaker: "shubh" },
  en: { targetLanguageCode: "en-IN", model: "bulbul:v3", speaker: "shubh" },
  mr: { targetLanguageCode: "mr-IN", model: "bulbul:v3", speaker: "shubh" },
  gu: { targetLanguageCode: "gu-IN", model: "bulbul:v3", speaker: "shubh" },
  pa: { targetLanguageCode: "pa-IN", model: "bulbul:v3", speaker: "shubh" },
  hinglish: { targetLanguageCode: "hi-IN", model: "bulbul:v4-flash", speaker: "shubh_enhi_ads" },
};

/** Sarvam statuses that will not fix themselves on the next reply (bad key, no credit). */
export function isLastingSarvamFailure(status: number): boolean {
  return status === 401 || status === 402 || status === 403;
}
