export const KEEP_LISTENING_KEY = "flova.keepListening";

export const FOLLOW_UP_LISTEN = {
  silenceMs: 1600,
  maxSeconds: 20,
  noSpeechMs: 6000,
} as const;

export const MAX_AUTO_LISTENS = 10;

export function readKeepListening(): boolean {
  try {
    return localStorage.getItem(KEEP_LISTENING_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveKeepListening(on: boolean): void {
  try {
    localStorage.setItem(KEEP_LISTENING_KEY, on ? "on" : "off");
  } catch {
    // ignore storage errors
  }
}

export type ConversationEndKind = "thanks" | "bye" | "stop" | "ok";

// Closing words, matched as whole phrases. A sentence made only of these (in any mix, any script)
// ends the conversation: "थैंक यू धन्यवाद", "ok thanks bye", "ठीक है धन्यवाद", "ಸರಿ ಧನ್ಯವಾದಗಳು".
// Text is normalised first (spokenCommands), so "थैंक यू" arrives as "thank you" and "ओके" as "ok".
const END_UNITS: ReadonlyArray<[ConversationEndKind, readonly string[]]> = [
  ["thanks", [
    "thank you very much", "thank you so much", "thanks a lot", "thank you", "thanks", "thank u", "thanku", "thankyou",
    "shukriya", "dhanyavad", "dhanyawad", "bahut dhanyavad",
    "शुक्रिया", "धन्यवाद", "बहुत धन्यवाद", "आभार", "थैंक्स",
    "ಧನ್ಯವಾದಗಳು", "ಧನ್ಯವಾದ", "ತುಂಬಾ ಧನ್ಯವಾದ",
    "ధన్యవాదాలు", "ధన్యవాదం", "థాంక్స్",
    "ரொம்ப நன்றி", "நன்றி",
    "വളരെ നന്ദി", "നന്ദി",
    "આભાર", "ધન્યવાદ",
    "ਧੰਨਵਾਦ", "ਸ਼ੁਕਰੀਆ",
  ]],
  ["bye", ["goodbye", "good bye", "bye bye", "bye", "बाय", "अलविदा", "ಬೈ", "బై", "பை", "ബൈ", "બાય", "ਬਾਏ"]],
  ["stop", [
    "that's all", "thats all", "that is all", "that's it", "thats it", "no more", "enough", "stop", "bas", "bus", "bas karo",
    "बस इतना ही", "बस करो", "बस", "हो गया", "बस इतकंच", "पुरे",
    "ಸಾಕು", "ಅಷ್ಟೇ", "ಸಾಕು ಬಿಡು",
    "చాలు", "అంతే",
    "போதும்", "அவ்வளவுதான்",
    "മതി", "അത്രേയുള്ളൂ",
    "બસ", "ਬੱਸ", "ਬਸ",
  ]],
  ["ok", [
    "ok", "okay", "okey", "alright", "all right", "fine", "got it", "theek hai", "thik hai", "accha", "achha", "samajh gaya", "samajh gayi",
    "ठीक है", "ठीक", "अच्छा", "समझ गया", "समझ गई", "चलो", "ठीक आहे",
    "ಸರಿ", "ಆಯ್ತು", "ಓಕೆ",
    "సరే", "అలాగే",
    "சரி",
    "ശരി",
    "બરાબર", "ઠીક છે",
    "ਠੀਕ ਹੈ",
  ]],
];
// Words that may sit around the closing words without changing them.
const FILLERS = ["ji", "जी", "sir", "madam", "bhai", "भाई", "flova", "फ्लोवा", "so", "very", "much", "बहुत", "and", "और"];

const KIND_ORDER: ConversationEndKind[] = ["thanks", "bye", "stop", "ok"];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function unitRe(phrases: readonly string[]): RegExp {
  const alts = [...phrases].sort((a, b) => b.length - a.length).map(escapeRe).join("|");
  return new RegExp(`(?<![\\p{L}\\p{M}])(?:${alts})(?![\\p{L}\\p{M}])`, "giu");
}

const UNIT_RES: Array<[ConversationEndKind, RegExp]> = END_UNITS.map(([k, p]) => [k, unitRe(p)]);
const FILLER_RE = unitRe(FILLERS);

/**
 * What kind of goodbye this is, or null when the sentence says anything else.
 * "thanks" wins over "bye", "bye" over "stop", "stop" over "ok" ("ठीक है धन्यवाद" is thanks).
 */
export function conversationEndKind(text: string): ConversationEndKind | null {
  let rest = text.toLowerCase().replace(/[’‘]/g, "'").replace(/[.,!?।"“”]+/g, " ").replace(/\s+/g, " ").trim();
  if (!rest || rest.split(" ").length > 8) return null;
  const found = new Set<ConversationEndKind>();
  for (const [kind, re] of UNIT_RES) {
    rest = rest.replace(re, () => {
      found.add(kind);
      return " ";
    });
  }
  rest = rest.replace(FILLER_RE, " ").replace(/\s+/g, " ").trim();
  if (rest || found.size === 0) return null;
  return KIND_ORDER.find((k) => found.has(k)) ?? null;
}

/** Thanks, bye or stop: always ends the conversation. A plain "ok" is checked separately. */
export function isConversationEnd(text: string): boolean {
  const kind = conversationEndKind(text);
  return kind !== null && kind !== "ok";
}

/** Only "ok" / "ठीक है" / "ಸರಿ": ends the conversation unless FLOVA just offered something. */
export function isAcknowledgement(text: string): boolean {
  return conversationEndKind(text) === "ok";
}

export function shouldListenAgain(s: {
  spoken: boolean;
  keepListening: boolean;
  played: boolean;
  hasPendingAction: boolean;
  voiceMode: boolean;
  browserSpeech: boolean;
  visible: boolean;
  autoListens: number;
}): boolean {
  return (
    s.spoken &&
    s.keepListening &&
    s.played &&
    !s.hasPendingAction &&
    s.voiceMode &&
    s.browserSpeech &&
    s.visible &&
    s.autoListens < MAX_AUTO_LISTENS
  );
}

/**
 * Listen again after FLOVA asked the worker something: "confirm or discard?", a missing detail,
 * the greeting's offer. Same safety as shouldListenAgain, but a waiting draft is allowed:
 * the mic opens only after FLOVA has finished speaking, and saving still needs an explicit "confirm".
 */
export function shouldListenForReply(s: {
  spoken: boolean;
  keepListening: boolean;
  played: boolean;
  voiceMode: boolean;
  browserSpeech: boolean;
  visible: boolean;
  autoListens: number;
}): boolean {
  return (
    s.spoken &&
    s.keepListening &&
    s.played &&
    s.voiceMode &&
    s.browserSpeech &&
    s.visible &&
    s.autoListens < MAX_AUTO_LISTENS
  );
}
