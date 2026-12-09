// FLOVA Phase E3 | Voice commands in any script.
// The Android recogniser writes English words in the letters of the chosen language
// ("confirm and save" → "कन्फर्म एंड सेव"). These helpers turn those spellings back into
// English letters, only for matching commands. The worker's original words are never replaced.

import { isExplicitConfirmationUtterance } from "../ai/sessionContext";
import { isConversationEnd } from "./conversationMode";
import { detectReplyLanguageCommand } from "./replyLanguage";

export const COMMAND_WORDS: ReadonlyArray<{ en: string; forms: readonly string[] }> = [
  {
    en: "confirm",
    forms: [
      "कन्फर्म", "कंफर्म", "कनफर्म", "कन्फ़र्म",
      "ಕನ್‌ಫರ್ಮ್", "ಕನ್ಫರ್ಮ್",
      "కన్ఫర్మ్",
      "கன்ஃபர்ம்", "கன்பார்ம்",
      "കൺഫർമ്", "കൺഫേം",
      "કન્ફર્મ",
      "ਕਨਫਰਮ", "ਕਨਫ਼ਰਮ",
    ],
  },
  {
    en: "save",
    forms: ["सेव्ह", "सेव", "सेफ", "ಸೇವ್", "సేవ్", "சேவ்", "സേവ്", "સેવ", "ਸੇਵ"],
  },
  {
    en: "and",
    forms: ["एंड", "ऐंड", "अँड", "एन्ड", "ಅಂಡ್", "ಆ್ಯಂಡ್", "అండ్", "அண்ட்", "ആൻഡ്", "એન્ડ", "ਐਂਡ"],
  },
  {
    en: "it",
    forms: ["इट", "ಇಟ್", "ఇట్", "இட்", "ഇറ്റ്", "ઇટ", "ਇਟ"],
  },
  {
    en: "discard",
    forms: [
      "डिस्कार्ड", "डिसकार्ड",
      "ಡಿಸ್ಕಾರ್ಡ್",
      "డిస్కార్డ్",
      "டிஸ்கார்ட்",
      "ഡിസ്കാർഡ്",
      "ડિસ્કાર્ડ",
      "ਡਿਸਕਾਰਡ",
    ],
  },
  {
    en: "cancel",
    forms: [
      "कैंसल", "कैंसिल", "केंसल", "कैन्सल",
      "ಕ್ಯಾನ್ಸಲ್",
      "క్యాన్సిల్", "క్యాన్సల్",
      "கேன்சல்",
      "ക്യാൻസൽ",
      "કેન્સલ",
      "ਕੈਂਸਲ",
    ],
  },
  {
    en: "delete",
    forms: ["डिलीट", "ಡಿಲೀಟ್", "డిలీట్", "டெலீட்", "ഡിലീറ്റ്", "ડિલીટ", "ਡਿਲੀਟ"],
  },
  {
    en: "yes",
    forms: ["यस", "येस", "ಯೆಸ್", "ಎಸ್", "యెస్", "யெஸ்", "യെസ്", "યસ", "ਯੈਸ"],
  },
  {
    en: "ok",
    forms: ["ओके", "ओक्के", "ಓಕೆ", "ఓకే", "ஓகே", "ഓക്കേ", "ઓકે", "ਓਕੇ"],
  },
  {
    en: "stop",
    forms: ["स्टॉप", "स्टोप", "ಸ್ಟಾಪ್", "స్టాప్", "ஸ்டாப்", "സ്റ്റോപ്പ്", "સ્ટોપ", "ਸਟਾਪ"],
  },
  {
    en: "reply",
    forms: ["रिप्लाई", "रिप्लाय", "ರಿಪ್ಲೈ", "రిప్లై", "ரிப்ளை", "റിപ്ലൈ", "રિપ્લાય", "ਰਿਪਲਾਈ"],
  },
  {
    en: "in",
    forms: ["इन", "ಇನ್", "ఇన్", "இன்", "ഇൻ", "ઇન", "ਇਨ"],
  },
  {
    en: "my",
    forms: ["माय", "माई", "ಮೈ", "మై", "மை", "മൈ", "માય", "ਮਾਈ"],
  },
  {
    en: "language",
    forms: [
      "लैंग्वेज", "लैंग्वेज़",
      "ಲ್ಯಾಂಗ್ವೇಜ್",
      "లాంగ్వేజ్",
      "லாங்குவேஜ்",
      "ലാംഗ്വേജ്",
      "લેંગ્વેજ",
      "ਲੈਂਗੁਏਜ",
    ],
  },
  {
    en: "english",
    forms: [
      "इंग्लिश", "इंगलिश",
      "ಇಂಗ್ಲಿಷ್", "ಇಂಗ್ಲೀಷ್",
      "ఇంగ్లీష్",
      "இங்கிலீஷ்",
      "ഇംഗ്ലീഷ്",
      "ઇંગ્લિશ",
      "ਇੰਗਲਿਸ਼",
    ],
  },
  {
    en: "hindi",
    forms: ["हिंदी", "हिन्दी", "ಹಿಂದಿ", "హిందీ", "இந்தி", "ഹിന്ദി", "હિન્દી", "ਹਿੰਦੀ"],
  },
  {
    en: "kannada",
    forms: [
      "कन्नड़", "कन्नडा", "कन्नड",
      "ಕನ್ನಡ",
      "కన్నడ",
      "கன்னடம்", "கன்னட",
      "കന്നഡ",
      "કન્નડ",
      "ਕੰਨੜ",
    ],
  },
  {
    en: "tamil",
    forms: ["तमिल", "ತಮಿಳು", "తమిళం", "తమిళ్", "தமிழ்", "തമിഴ്", "તમિલ", "ਤਮਿਲ"],
  },
  {
    en: "telugu",
    forms: ["तेलुगु", "तेलगु", "ತೆಲುಗು", "తెలుగు", "தெலுங்கு", "തെലുങ്ക്", "તેલુગુ", "ਤੇਲਗੂ"],
  },
  {
    en: "malayalam",
    forms: ["मलयालम", "ಮಲಯಾಳಂ", "మలయాళం", "மலையாளம்", "മലയാളം", "મલયાલમ", "ਮਲਿਆਲਮ"],
  },
  {
    en: "marathi",
    forms: ["मराठी", "ಮರಾಠಿ", "మరాఠీ", "மராத்தி", "മറാഠി", "મરાઠી", "ਮਰਾਠੀ"],
  },
  {
    en: "gujarati",
    forms: ["गुजराती", "ಗುಜರಾತಿ", "గుజరాతీ", "குஜராத்தி", "ഗുജറാത്തി", "ગુજરાતી", "ਗੁਜਰਾਤੀ"],
  },
  {
    en: "punjabi",
    forms: ["पंजाबी", "ಪಂಜಾಬಿ", "పంజాబీ", "பஞ்சாபி", "പഞ്ചാബി", "પંજાબી", "ਪੰਜਾਬੀ"],
  },
  {
    en: "hinglish",
    forms: ["हिंग्लिश", "ಹಿಂಗ್ಲಿಷ್", "హింగ్లీష్", "ஹிங்கிலீஷ்", "ഹിംഗ്ലീഷ്", "હિંગ્લિશ", "ਹਿੰਗਲਿਸ਼"],
  },
  {
    en: "thank you",
    forms: [
      "थैंक यू", "थैंक्यू",
      "ಥ್ಯಾಂಕ್ ಯೂ",
      "థాంక్ యూ",
      "தேங்க் யூ",
      "താങ്ക് യൂ",
      "થેંક યુ",
      "ਥੈਂਕ ਯੂ",
    ],
  },
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const WORD_RULES: ReadonlyArray<{ en: string; re: RegExp }> = COMMAND_WORDS.map((entry) => {
  const sorted = [...entry.forms].sort((a, b) => b.length - a.length).map(escapeRegex);
  return {
    en: entry.en,
    re: new RegExp(`(?<![\\p{L}\\p{M}])(?:${sorted.join("|")})(?![\\p{L}\\p{M}])`, "giu"),
  };
});

export function normalizeCommandText(text: string): string {
  let out = text;
  for (const rule of WORD_RULES) {
    out = out.replace(rule.re, rule.en);
  }
  return out.toLowerCase().replace(/\s+/g, " ").trim();
}

const ANY_DIGIT_RE = /[0-9०-९೦-೯౦-౯௦-௯൦-൯૦-૯੦-੯]/;

// Amount words: "confirm and save five hundred" is a correction, not a yes.
const AMOUNT_WORD_RE =
  /\b(?:hundred|thousand|lakh|lac|crore|rupees?|rs)\b|(?<![\p{L}\p{M}])(?:सौ|हजार|हज़ार|लाख|करोड़|रुपये|रुपए|रुपया|ನೂರು|ಸಾವಿರ|ಲಕ್ಷ|ರೂಪಾಯಿ|వంద|వేయి|వెయ్యి|లక్ష|రూపాయలు|நூறு|ஆயிரம்|லட்சம்|ரூபாய்|നൂറ്|ആയിരം|ലക്ഷം|രൂപ|સો|હજાર|લાખ|રૂપિયા|ਸੌ|ਹਜ਼ਾਰ|ਲੱਖ|ਰੁਪਏ)(?![\p{L}\p{M}])/iu;

/** True when the text names an amount: digits in any script, ₹, or an amount word. */
export function mentionsAmount(text: string): boolean {
  return ANY_DIGIT_RE.test(text) || text.includes("₹") || AMOUNT_WORD_RE.test(text);
}

const DISCARD_FILLER_RE =
  /(?<![\p{L}\p{M}])(?:please|pls|plz|now|abhi|अभी|कृपया|ji|जी|बस|ಈಗ|ಮತ್ತೆ|ದಯವಿಟ್ಟು|ఇప్పుడు|దయచేసి|இப்போ|தயவுசெய்து|ഇപ്പോൾ|ദയവായി|હમણાં|કૃપા કરીને|ਹੁਣ|ਕਿਰਪਾ ਕਰਕੇ)(?![\p{L}\p{M}])/giu;

const LEADING_NO_RE = /^(?:no|नहीं|नही)(?![\p{L}\p{M}])[,\s]*/iu;

const SAVE_DONT_WORD_RE =
  /\b(?:don'?t|do\s+not|dont)\b|(?<![\p{L}\p{M}])(?:मत|వద్దు|వేయవద్దు|வேண்டாம்|செய்யாதே|ചെയ്യരുത്|નહીં|ના કરો|ਨਾ ਕਰੋ|ਨਹੀਂ)(?![\p{L}\p{M}])|ಬೇಡ|വേണ്ട/iu;

const DISCARD_PHRASE_RE = new RegExp(
  `^(?:${[
    "(?:discard|cancel|delete|remove|stop|abort)(?:\\s+(?:it|this|that|the draft|the entry|the transaction))?",
    "(?:don't save|do not save|dont save)(?:\\s+(?:it|this|that|the draft|the entry|the transaction|this transaction|this entry|this draft))?",
    "no,?\\s+don'?t\\s+save(?:\\s+it)?",
    "forget it",
    "never mind",
    "leave it",
    "no,?\\s+(?:cancel|discard)(?:\\s+(?:it|this|that))?",
    "(?:discard|cancel|delete|remove)\\s*(?:it\\s*)?(?:करो|कर दो|कीजिए|करें|करा|कर|ಮಾಡಿ|ಮಾಡು|చేయి|చేయండి|பண்ணு|பண்ணுங்க|செய்|ചെയ്യൂ|ചെയ്യുക|કરો|ਕਰੋ|ਕਰ ਦਿਓ)",
    "रद्द करो|रद्द कर दो|रद्द करा|हटाओ|हटा दो|मत सेव करो|सेव मत करो|मत save करो|save मत करो|मत करो save|मत करो सेव|नहीं चाहिए|छोड़ दो|छोड़ो|रहने दो|नको save करू|नको सेव करू|नको",
    "ಬೇಡ ಬಿಡು|ಬೇಡ|ಬಿಟ್ಟುಬಿಡು|ಬಿಡು|ರದ್ದು ಮಾಡಿ|ರದ್ದು ಮಾಡು|ತೆಗೆದುಹಾಕು|save ಮಾಡಬೇಡ|ಸೇವ್ ಮಾಡಬೇಡ",
    "వద్దు|రద్దు చేయి|రద్దు చేయండి|తీసేయి",
    "வேண்டாம்|ரத்து செய்|ரத்து பண்ணு|நீக்கு",
    "വേണ്ട|റദ്ദാക്കൂ|റദ്ദാക്കുക|കളയൂ",
    "રદ કરો|નથી જોઈતું|રહેવા દો",
    "ਰੱਦ ਕਰੋ|ਨਹੀਂ ਚਾਹੀਦਾ|ਰਹਿਣ ਦਿਓ",
  ].join("|")})$`,
  "i"
);

export function isDiscardCommand(text: string): boolean {
  const q = text.trim();
  if (!q) return false;
  if (q.split(/\s+/).length > 8) return false;
  if (ANY_DIGIT_RE.test(q) || mentionsAmount(q)) return false;
  const cleaned = q
    .replace(/[.,!?।\s]+$/g, "")
    .replace(DISCARD_FILLER_RE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(LEADING_NO_RE, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return false;
  if (DISCARD_PHRASE_RE.test(cleaned)) return true;
  return /\bsave\b/i.test(cleaned) && SAVE_DONT_WORD_RE.test(cleaned);
}

const BARE_YES_SET = new Set([
  "yes", "yeah", "yep", "ok", "okay", "sure", "please",
  "haan", "ha", "han", "ji", "ji haan", "yes please",
  "ok explain", "yes explain", "explain",
  "हाँ", "हां", "जी", "जी हाँ", "हाँ जी", "ठीक है",
  "ಹೌದು", "ಸರಿ", "ಹಾ",
  "అవును", "సరే",
  "ஆம்", "சரி", "ஆமா", "ஆமாம்",
  "അതെ", "ശരി",
  "હા", "હાં",
  "ਹਾਂ", "ਜੀ",
]);

export function isBareYes(text: string): boolean {
  const q = text.trim();
  if (!q) return false;
  if (q.split(/\s+/).length > 3) return false;
  if (ANY_DIGIT_RE.test(q)) return false;
  const cleaned = q.replace(/[.,!?।\s]+$/g, "").toLowerCase();
  return BARE_YES_SET.has(cleaned);
}

export function isShortVoiceCommand(normalised: string): boolean {
  const q = normalised.trim();
  if (!q || q.split(/\s+/).length > 6) return false;
  return (
    isDiscardCommand(q) ||
    isConfirmCommand(q) ||
    isBareYes(q) ||
    detectReplyLanguageCommand(q) !== null ||
    isConversationEnd(q)
  );
}

export function mayBypassEchoGuard(s: {
  normalised: string;
  listenStartedAt: number;
  lastSpeechEndedAt: number;
}): boolean {
  return isShortVoiceCommand(s.normalised) && s.listenStartedAt >= s.lastSpeechEndedAt;
}

// "No" words in every script. The protected confirmation check finds "no" / "not" only in English
// letters (its \b does not work around Indian letters), so "मत सेव करो" (don't save) and
// "ಬೇಡ ಸೇವ್ ಮಾಡಿ" would pass it. Voice confirmation goes through isConfirmCommand instead.
const NEGATION_LATIN_RE = /\b(?:no|not|don'?t|do\s+not|never|nahi|nahin|mat)\b/i;
const NEGATION_WORD_RE =
  /(?<![\p{L}\p{M}])(?:नहीं|नही|मत|नको|नाही|వద్దు|కాదు|వద్ద|வேண்டாம்|இல்லை|வேணாம்|ഇല്ല|નહીં|ના|ਨਹੀਂ|ਨਾ|ਮਤ)(?![\p{L}\p{M}])/u;
// Kannada and Malayalam add "don't" as an ending ("ಮಾಡಬೇಡ", "വേണ്ടെങ്കിൽ"), so these match inside a word.
const NEGATION_PART_RE = /ಬೇಡ|ಇಲ್ಲ|ಬೇಡಾ|വേണ്ട/u;

export function hasNegation(text: string): boolean {
  return NEGATION_LATIN_RE.test(text) || NEGATION_WORD_RE.test(text) || NEGATION_PART_RE.test(text);
}

/** A spoken "yes, save it" (normalised text): explicit, short, and with no "no" word or amount in any script. */
export function isConfirmCommand(normalised: string): boolean {
  return !hasNegation(normalised) && !mentionsAmount(normalised) && isExplicitConfirmationUtterance(normalised);
}
