// =====================================================================
// Flova Phase A | Router: which agents does a question need?
// Deterministic and multilingual. A question can need several agents; they
// all run together. If nothing matches, the overview agents run.
// =====================================================================

import type { AgentId } from "./types";

interface RouteRule {
  agent: Exclude<AgentId, "capture">;
  en: RegExp;
  words: string[];
}

const RULES: RouteRule[] = [
  {
    agent: "money_flow",
    en: /\b(earn(ed|ing|ings)?|income|spen[dt]|spending|expenses?|where (did|does|has) (my )?money|money go|went|kept|profit|petrol|fuel|food|category|categories|today'?s|my day|the day go|this week|this month|last week|payouts? (came|received))\b/i,
    words: [
      "कमाई", "कमाए", "कमाया", "खर्च", "खर्चा", "पैसा कहाँ", "आमदनी",
      "ಗಳಿಕೆ", "ಗಳಿಸಿದೆ", "ಸಂಪಾದನೆ", "ಖರ್ಚು", "ಹಣ ಎಲ್ಲಿ", "ದುಡ್ಡು ಎಲ್ಲಿ", "ಆದಾಯ",
      "సంపాదన", "సంపాదించాను", "ఖర్చు", "ఆదాయం",
      "சம்பாதி", "செலவு", "வருமானம்",
      "വരുമാനം", "ചെലവ്", "സമ്പാദി",
      "کمائی", "خرچ", "آمدنی",
    ],
  },
  {
    agent: "future",
    en: /\b(bills?|due|upcoming|coming|next (week|month)|future|fees?|school|tuition|rent|emi|instal+ments?|festival|run (out|short)|short(fall|age)?|enough|cover|prepare|plan|expected|pending|payout|will i|going to)\b/i,
    words: [
      "बिल", "फीस", "किराया", "किस्त", "अगले", "आने वाले", "कम पड़", "त्योहार",
      "ಬಿಲ್", "ಫೀಸ್", "ಶುಲ್ಕ", "ಬಾಡಿಗೆ", "ಕಂತು", "ಮುಂದಿನ", "ಹಬ್ಬ", "ಕೊರತೆ", "ಸಾಕಾಗ",
      "బిల్లు", "ఫీజు", "అద్దె", "వాయిదా", "వచ్చే", "పండుగ", "సరిపో",
      "பில்", "கட்டணம்", "வாடகை", "தவணை", "அடுத்த", "பண்டிகை", "போதுமா",
      "ഫീസ്", "വാടക", "അടുത്ത", "ഉത്സവ",
      "فیس", "کرایہ", "قسط", "اگلے",
    ],
  },
  {
    agent: "savings",
    en: /\b(cut|cuts|reduce[sd]?|lower|affect|affects|impact|coming days|next days|upcoming days|safe money|limit|limits|over ?spen[dt]|overspending|spent (too much|more than)|more than (my|the|today)|cross(ed)? (my|the)|exceed(ed)?|go(ne)? over|tomorrow|sav(e|ed|ing|ings)|keep aside|set aside|put aside|safe(ly)?|can i (spend|use|buy|afford)|afford|how much can i|left to (spend|use)|balance|money (do i have|i have|in hand)|cash|bank|emergency|sudden|goal|goals|wish|reserve|buffer|cushion|safety|slow (weeks?|days?)|low (weeks?|income)|bad (weeks?|days?)|next week|kids?|children|family|pots?|festival|diwali|deepavali|eid|pongal|onam|ugadi)\b/i,
    words: [
      "लिमिट", "ज़्यादा खर्च", "ज्यादा खर्च", "कल", "zyada kharch", "jyada kharch", "limit",
      "ಮಿತಿ", "ಲಿಮಿಟ್", "ಹೆಚ್ಚು ಖರ್ಚು", "ನಾಳೆ", "పరిమితి", "లిమిట్", "ఎక్కువ ఖర్చు", "రేపు", "வரம்பு", "அதிகம் செலவு", "நாளை", "പരിധി", "കൂടുതൽ ചെലവ്", "നാളെ",
      "बचत", "बचा", "बचाऊं", "बचाना", "सुरक्षा", "अगले हफ्ते", "bachana", "bachat", "खर्च कर सकता", "पैसे कितने", "बैलेंस", "आपात", "बच्चों", "त्योहार", "दिवाली",
      "ಉಳಿತಾಯ", "ಉಳಿಸ", "ಉಳಿದಿದೆ", "ಎಷ್ಟು ಹಣ", "ಎಷ್ಟು ದುಡ್ಡು", "ಬ್ಯಾಲೆನ್ಸ್", "ತುರ್ತು", "ಮಕ್ಕಳ", "ಹಬ್ಬ",
      "పొదుపు", "మిగిలి", "బ్యాలెన్స్", "అత్యవసర", "పిల్లల", "పండుగ",
      "சேமி", "மீதம்", "இருப்பு", "அவசர", "குழந்தை", "பண்டிகை",
      "സമ്പാദ്യം", "ബാക്കി", "അടിയന്തര", "കുട്ടി", "ഉത്സവ",
      "بچت", "بچا", "بیلنس", "بچوں", "تہوار",
    ],
  },
  {
    agent: "debt_people",
    en: /\b(kisht|kist|emi|instal+ments?|owe[sd]?|owing|debt|debts|loan|loans|borrow(ed|ing)?|lent|lend|lending|repay|pay back|give back|who (owes|do i owe)|friend|friends|relative)\b/i,
    words: [
      "उधार", "कर्ज", "कर्ज़", "लोन", "वापस", "देना है", "लेना है",
      "ಸಾಲ", "ವಾಪಸ್", "ಕೊಡಬೇಕು", "ಬರಬೇಕು",
      "అప్పు", "తిరిగి", "ఇవ్వాలి",
      "கடன்", "திருப்பி", "கொடுக்க வேண்டும்",
      "കടം", "തിരികെ",
      "ادھار", "قرض", "واپس",
    ],
  },
];

const CAPTURE_RE = /\b(last entry|recorded|did i (add|record|save)|entries|check-?in)\b|दर्ज|ದಾಖಲ|నమోదు|பதிவு/i;

const DECISION_RE = /\b(limit|over ?spen[dt]|spent (too much|more than)|more than (my|the|today)|can i (spend|use|buy|afford)|how much can i|should i (save|keep|spend)|how (can|do|should) i save|save for|keep aside|set aside|put aside)\b/i;
const DECISION_WORDS = ["बचाऊं", "बचाना", "खर्च कर सकता", "ಉಳಿಸ", "ಉಳಿತಾಯ", "పొదుపు", "சேமி", "സമ്പാദ്യം", "بچت"];
const PAST_RE = /\b(did i|have i|i (earned|spent|kept)|went)\b/i;

/** Agents shown for a broad question like "how am I doing?". */
export const OVERVIEW_AGENTS: AgentId[] = ["money_flow", "future", "savings", "debt_people"];

export function routeQuestion(question: string): AgentId[] {
  const text = question.trim();
  const lower = text.toLowerCase();
  const picked: AgentId[] = [];
  for (const rule of RULES) {
    if (rule.en.test(text) || rule.words.some((w) => lower.includes(w.toLowerCase()))) picked.push(rule.agent);
  }
  if (CAPTURE_RE.test(text)) picked.push("capture");
  // "How much can I spend / save today?" is a decision, not a look back: lead with savings.
  if (DECISION_RE.test(text) || DECISION_WORDS.some((w) => lower.includes(w))) {
    const idx = picked.indexOf("savings");
    if (idx > 0) picked.splice(idx, 1);
    if (idx !== 0) picked.unshift("savings");
    if (!PAST_RE.test(text)) {
      const mf = picked.indexOf("money_flow");
      if (mf >= 0) picked.splice(mf, 1);
    }
  }
  // Saving or spending decisions always need to know what is coming.
  if (picked.includes("savings") && !picked.includes("future")) picked.push("future");
  return picked.length > 0 ? picked : [...OVERVIEW_AGENTS];
}
