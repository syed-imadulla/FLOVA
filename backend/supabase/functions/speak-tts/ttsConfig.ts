// =====================================================================
// FLOVA 2.0 | Phase 7D: Sarvam Bulbul TTS Configuration & Validation
// Verified against live Sarvam AI Bulbul API (2026-11-29).
// Urdu is explicitly excluded per Phase 7D specification.
// =====================================================================

export interface SarvamTtsRoute {
  supported: true;
  languageKey: string;
  targetLanguageCode: string;
  model: "bulbul:v3" | "bulbul:v4-flash";
  speaker: string;
}

export interface SarvamTtsUnsupported {
  supported: false;
  languageKey: string;
  error: string;
}

export const SARVAM_TTS_ROUTES: Record<string, Omit<SarvamTtsRoute, "supported" | "languageKey">> = {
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

/**
 * Resolves a FLOVA language code or BCP-47 locale to a verified Sarvam Bulbul route.
 * Explicitly rejects unsupported languages (including Urdu 'ur' / 'ur-IN').
 */
export function resolveSarvamTtsRoute(
  language?: string
): SarvamTtsRoute | SarvamTtsUnsupported {
  const raw = (language ?? "en").trim().toLowerCase();
  if (!raw || raw === "auto") {
    return { supported: true, languageKey: "en", ...SARVAM_TTS_ROUTES.en };
  }

  const normalized = raw.endsWith("-in") ? raw.slice(0, -3) : raw;
  const route = SARVAM_TTS_ROUTES[normalized];
  if (!route) {
    return {
      supported: false,
      languageKey: normalized,
      error: `Language '${language}' is not supported by FLOVA TTS.`,
    };
  }
  return { supported: true, languageKey: normalized, ...route };
}
