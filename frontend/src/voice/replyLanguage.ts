export const REPLY_LANG_KEY = "flova.replyLanguage";

export type ReplyLanguageCommand =
  | { kind: "set"; code: string; remaining: string }
  | { kind: "clear"; remaining: string };

export const REPLY_LANGUAGES: Record<string, string> = {
  en: "English",
  hi: "हिंदी",
  kn: "ಕನ್ನಡ",
  ta: "தமிழ்",
  te: "తెలుగు",
  ml: "മലയാളം",
  mr: "मराठी",
  gu: "ગુજરાતી",
  pa: "ਪੰਜਾਬੀ",
  hinglish: "Hinglish",
};

const NAME_TO_CODE: Record<string, string> = {
  english: "en",
  hindi: "hi",
  kannada: "kn",
  tamil: "ta",
  telugu: "te",
  malayalam: "ml",
  marathi: "mr",
  gujarati: "gu",
  punjabi: "pa",
  hinglish: "hinglish",
};

const CLEAR_EN_RE =
  /\b(?:reply|answer|respond|speak|talk|tell me)(?: to me)? in (?:my (?:own )?language|the same language|whatever (?:language )?i (?:speak|use)|the language i (?:speak|use))\b/i;

const CLEAR_AUTO_RE = /\bauto(?:matic)? (?:reply )?language\b/i;

const CLEAR_NATIVE_PHRASES = [
  "मेरी भाषा में",
  "ನನ್ನ ಭಾಷೆಯಲ್ಲಿ",
  "నా భాషలో",
  "என் மொழியில்",
] as const;

const SET_EN_RE =
  /\b(?:always |from now on,? )?(?:please )?(?:reply|answer|respond|speak|talk|tell me)(?: to me)?(?: only)? in (english|hindi|kannada|tamil|telugu|malayalam|marathi|gujarati|punjabi|hinglish)(?: from now on| always| please)?\b/i;

const SET_SWITCH_RE =
  /\b(?:change|switch|set)(?: the)?(?: reply)? language to (english|hindi|kannada|tamil|telugu|malayalam|marathi|gujarati|punjabi|hinglish)\b/i;

const NATIVE_RULES: ReadonlyArray<{ code: string; pattern: RegExp }> = [
  {
    code: "kn",
    pattern: /ಕನ್ನಡದಲ್ಲಿ\s?(?:ಹೇಳು|ಹೇಳಿ|ಉತ್ತರಿಸು|ಉತ್ತರಿಸಿ|ಮಾತಾಡು|ಮಾತನಾಡಿ)/,
  },
  {
    code: "hi",
    pattern: /(?:हिंदी में|हिन्दी में)\s?(?:बताओ|बताइए|बोलो|बोलिए|जवाब दो|जवाब दीजिए)/,
  },
  {
    code: "te",
    pattern: /తెలుగులో\s?(?:చెప్పు|చెప్పండి|మాట్లాడు|జవాబు)/,
  },
  {
    code: "ta",
    pattern: /தமிழில்\s?(?:சொல்லுங்கள்|சொல்லு|பேசு|பதில்)/,
  },
  {
    code: "ml",
    pattern: /മലയാളത്തിൽ\s?(?:പറയൂ|പറ)/,
  },
  {
    code: "mr",
    pattern: /मराठीत\s?(?:सांगा|सांग|बोला)/,
  },
  {
    code: "gu",
    pattern: /ગુજરાતીમાં\s?(?:કહો|બોલો)/,
  },
  {
    code: "pa",
    pattern: /ਪੰਜਾਬੀ ਵਿੱਚ\s?(?:ਦੱਸੋ|ਬੋਲੋ)/,
  },
  {
    code: "en",
    pattern: /(?:english mein|english में|इंग्लिश में)\s?(?:batao|bolo|बताओ|बोलो)/i,
  },
  {
    code: "hinglish",
    pattern: /(?:hinglish mein|hinglish में)\s?(?:batao|bolo|बताओ|बोलो)/i,
  },
];

const SET_HI_HINGLISH_RE =
  /\b(english|hindi|kannada|tamil|telugu|malayalam|marathi|gujarati|punjabi|hinglish)\s+(?:में|mein|me|mai)\s+(?:बताओ|बताइए|बोलो|बोलिए|जवाब दो|जवाब दीजिए|batao|bolo|jawab do|reply karo|reply|बात करो|baat karo)/i;

const KN_LANG_MAP: Record<string, string> = {
  "ಇಂಗ್ಲಿಷ್": "en",
  "ಇಂಗ್ಲೀಷ್": "en",
  "ಹಿಂದಿ": "hi",
  "ತಮಿಳು": "ta",
  "ತೆಲುಗು": "te",
  "ಮಲಯಾಳ": "ml",
  "ಮರಾಠಿ": "mr",
  english: "en",
  hindi: "hi",
  tamil: "ta",
  telugu: "te",
  malayalam: "ml",
  marathi: "mr",
};

const SET_KN_SUFFIX_RE =
  /(ಇಂಗ್ಲಿಷ್|ಇಂಗ್ಲೀಷ್|ಹಿಂದಿ|ತಮಿಳು|ತೆಲುಗು|ಮಲಯಾಳ|ಮರಾಠಿ|english|hindi|tamil|telugu|malayalam|marathi)(?:\u200c)?(?:ನಲ್ಲಿ|ದಲ್ಲಿ)\s?(?:ಹೇಳು|ಹೇಳಿ|ಉತ್ತರಿಸು|ಉತ್ತರಿಸಿ|ಮಾತಾಡು|ಮಾತನಾಡಿ)/i;

const CLEAR_EXTRA_RE = /\b(?:my language|whatever language i speak|same language)\b/i;

const CONFIRMATIONS: Record<string, string> = {
  en: "Okay. I will reply in English from now on. You can speak in any language.",
  hi: "ठीक है, अब से जवाब हिंदी में मिलेंगे। आप किसी भी भाषा में बोल सकते हैं।",
  kn: "ಸರಿ, ಇನ್ನು ಮುಂದೆ ಉತ್ತರಗಳು ಕನ್ನಡದಲ್ಲಿ ಬರುತ್ತವೆ. ನೀವು ಯಾವ ಭಾಷೆಯಲ್ಲಾದರೂ ಮಾತನಾಡಬಹುದು.",
  te: "సరే, ఇకపై జవాబులు తెలుగులో వస్తాయి. మీరు ఏ భాషలోనైనా మాట్లాడవచ్చు.",
  ta: "சரி, இனி பதில்கள் தமிழில் வரும். நீங்கள் எந்த மொழியிலும் பேசலாம்.",
  ml: "ശരി, ഇനി മറുപടികൾ മലയാളത്തിൽ ആയിരിക്കും. നിങ്ങൾക്ക് ഏത് ഭാഷയിലും സംസാരിക്കാം.",
  mr: "ठीक आहे, आता उत्तरे मराठीत मिळतील. तुम्ही कोणत्याही भाषेत बोलू शकता.",
  gu: "ઠીક છે, હવે જવાબ ગુજરાતીમાં મળશે. તમે કોઈ પણ ભાષામાં બોલી શકો છો.",
  pa: "ਠੀਕ ਹੈ, ਹੁਣ ਜਵਾਬ ਪੰਜਾਬੀ ਵਿੱਚ ਮਿਲਣਗੇ। ਤੁਸੀਂ ਕਿਸੇ ਵੀ ਭਾਸ਼ਾ ਵਿੱਚ ਬੋਲ ਸਕਦੇ ਹੋ।",
  hinglish: "Theek hai, ab se jawab Hinglish mein milenge. Aap kisi bhi bhasha mein bol sakte hain.",
};

const CLEAR_CONFIRMATION = "Okay. I will reply in the language you speak.";

function stripMatched(text: string, matched: string): string {
  return text
    .replace(matched, " ")
    .replace(/\s+/g, " ")
    .replace(/^[.,!?।\s]+|[.,!?।\s]+$/g, "");
}

export function readReplyLanguage(): string | null {
  try {
    const val = localStorage.getItem(REPLY_LANG_KEY);
    return val && Object.prototype.hasOwnProperty.call(REPLY_LANGUAGES, val) ? val : null;
  } catch {
    return null;
  }
}

export function saveReplyLanguage(code: string | null): void {
  try {
    if (code === null) {
      localStorage.removeItem(REPLY_LANG_KEY);
    } else {
      localStorage.setItem(REPLY_LANG_KEY, code);
    }
  } catch {
    // ignore storage errors
  }
}

export function detectReplyLanguageCommand(text: string): ReplyLanguageCommand | null {
  const clearEn = text.match(CLEAR_EN_RE);
  if (clearEn) {
    return { kind: "clear", remaining: stripMatched(text, clearEn[0]) };
  }

  const clearAuto = text.match(CLEAR_AUTO_RE);
  if (clearAuto) {
    return { kind: "clear", remaining: stripMatched(text, clearAuto[0]) };
  }

  for (const phrase of CLEAR_NATIVE_PHRASES) {
    if (text.includes(phrase)) {
      return { kind: "clear", remaining: stripMatched(text, phrase) };
    }
  }

  const setEn = text.match(SET_EN_RE);
  if (setEn) {
    const code = NAME_TO_CODE[setEn[1].toLowerCase()];
    if (code) {
      return { kind: "set", code, remaining: stripMatched(text, setEn[0]) };
    }
  }

  const setSwitch = text.match(SET_SWITCH_RE);
  if (setSwitch) {
    const code = NAME_TO_CODE[setSwitch[1].toLowerCase()];
    if (code) {
      return { kind: "set", code, remaining: stripMatched(text, setSwitch[0]) };
    }
  }

  for (const rule of NATIVE_RULES) {
    const m = text.match(rule.pattern);
    if (m) {
      return { kind: "set", code: rule.code, remaining: stripMatched(text, m[0]) };
    }
  }

  const setHiHinglish = text.match(SET_HI_HINGLISH_RE);
  if (setHiHinglish) {
    const code = NAME_TO_CODE[setHiHinglish[1].toLowerCase()];
    if (code) {
      return { kind: "set", code, remaining: stripMatched(text, setHiHinglish[0]) };
    }
  }

  const setKnSuffix = text.match(SET_KN_SUFFIX_RE);
  if (setKnSuffix) {
    const code = KN_LANG_MAP[setKnSuffix[1].toLowerCase()];
    if (code) {
      return { kind: "set", code, remaining: stripMatched(text, setKnSuffix[0]) };
    }
  }

  const clearExtra = text.match(CLEAR_EXTRA_RE);
  if (clearExtra) {
    return { kind: "clear", remaining: stripMatched(text, clearExtra[0]) };
  }

  return null;
}

export function replyLanguageConfirmation(code: string | null): string {
  if (code === null) return CLEAR_CONFIRMATION;
  return CONFIRMATIONS[code] ?? CLEAR_CONFIRMATION;
}
