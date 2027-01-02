// =====================================================================
// Flova | Spoken numbers and dates
// Speech often arrives as words: "five hundred", "पांच सौ", "ಐನೂರು",
// "1.5 lakh", "ninth of December", "9 ನೇ ತಾರೀಖು". These helpers turn them
// into digits and English date words so the rest of the voice code can read
// them. Pure text in, text out: no arithmetic on money here beyond turning
// a spoken number into its digits.
// =====================================================================

import { normalizeDigits } from "../ai/agents/numberGuard";

type NumWord = { v: number; mult?: boolean };

const NUM_WORDS: Record<string, NumWord> = {
  // English
  zero: { v: 0 }, one: { v: 1 }, two: { v: 2 }, three: { v: 3 }, four: { v: 4 }, five: { v: 5 }, six: { v: 6 },
  seven: { v: 7 }, eight: { v: 8 }, nine: { v: 9 }, ten: { v: 10 }, eleven: { v: 11 }, twelve: { v: 12 },
  thirteen: { v: 13 }, fourteen: { v: 14 }, fifteen: { v: 15 }, sixteen: { v: 16 }, seventeen: { v: 17 },
  eighteen: { v: 18 }, nineteen: { v: 19 }, twenty: { v: 20 }, thirty: { v: 30 }, forty: { v: 40 }, fifty: { v: 50 },
  sixty: { v: 60 }, seventy: { v: 70 }, eighty: { v: 80 }, ninety: { v: 90 },
  hundred: { v: 100, mult: true }, thousand: { v: 1000, mult: true }, lakh: { v: 100000, mult: true },
  lakhs: { v: 100000, mult: true }, lac: { v: 100000, mult: true }, lacs: { v: 100000, mult: true },
  crore: { v: 10000000, mult: true }, crores: { v: 10000000, mult: true },
  // Hinglish (Roman)
  ek: { v: 1 }, do: { v: 2 }, teen: { v: 3 }, char: { v: 4 }, chaar: { v: 4 }, paanch: { v: 5 }, panch: { v: 5 },
  chhe: { v: 6 }, che: { v: 6 }, saat: { v: 7 }, aath: { v: 8 }, nau: { v: 9 }, das: { v: 10 }, bees: { v: 20 },
  tees: { v: 30 }, chalis: { v: 40 }, pachas: { v: 50 }, sattar: { v: 70 }, assi: { v: 80 },
  nabbe: { v: 90 }, sau: { v: 100, mult: true }, hazaar: { v: 1000, mult: true }, hazar: { v: 1000, mult: true },
  hajar: { v: 1000, mult: true },
  // Hindi
  "एक": { v: 1 }, "दो": { v: 2 }, "तीन": { v: 3 }, "चार": { v: 4 }, "पांच": { v: 5 }, "पाँच": { v: 5 }, "छह": { v: 6 },
  "छः": { v: 6 }, "सात": { v: 7 }, "आठ": { v: 8 }, "नौ": { v: 9 }, "दस": { v: 10 }, "बीस": { v: 20 }, "पच्चीस": { v: 25 },
  "तीस": { v: 30 }, "चालीस": { v: 40 }, "पचास": { v: 50 }, "साठ": { v: 60 }, "सत्तर": { v: 70 }, "अस्सी": { v: 80 },
  "नब्बे": { v: 90 }, "सौ": { v: 100, mult: true }, "हजार": { v: 1000, mult: true }, "हज़ार": { v: 1000, mult: true },
  "लाख": { v: 100000, mult: true }, "करोड़": { v: 10000000, mult: true },
  // English said with Hindi chosen comes back in Hindi letters ("आई स्पेंट ट्वेंटी रुपीस")
  "वन": { v: 1 }, "टू": { v: 2 }, "थ्री": { v: 3 }, "फोर": { v: 4 }, "फाइव": { v: 5 }, "सिक्स": { v: 6 }, "सेवन": { v: 7 },
  "एट": { v: 8 }, "नाइन": { v: 9 }, "टेन": { v: 10 }, "इलेवन": { v: 11 }, "ट्वेल्व": { v: 12 }, "फिफ्टीन": { v: 15 },
  "ट्वेंटी": { v: 20 }, "थर्टी": { v: 30 }, "फोर्टी": { v: 40 }, "फिफ्टी": { v: 50 }, "सिक्सटी": { v: 60 },
  "सेवेंटी": { v: 70 }, "एटी": { v: 80 }, "नाइंटी": { v: 90 }, "हंड्रेड": { v: 100, mult: true }, "हन्ड्रेड": { v: 100, mult: true },
  "थाउजेंड": { v: 1000, mult: true }, "थाउज़ेंड": { v: 1000, mult: true }, "थाउसेंड": { v: 1000, mult: true },
  // Kannada
  "ಒಂದು": { v: 1 }, "ಎರಡು": { v: 2 }, "ಮೂರು": { v: 3 }, "ನಾಲ್ಕು": { v: 4 }, "ಐದು": { v: 5 }, "ಆರು": { v: 6 },
  "ಏಳು": { v: 7 }, "ಎಂಟು": { v: 8 }, "ಒಂಬತ್ತು": { v: 9 }, "ಹತ್ತು": { v: 10 }, "ಇಪ್ಪತ್ತು": { v: 20 }, "ಮೂವತ್ತು": { v: 30 },
  "ನಲವತ್ತು": { v: 40 }, "ಐವತ್ತು": { v: 50 }, "ನೂರು": { v: 100, mult: true }, "ಇನ್ನೂರು": { v: 200 }, "ಮುನ್ನೂರು": { v: 300 },
  "ನಾನೂರು": { v: 400 }, "ಐನೂರು": { v: 500 }, "ಆರುನೂರು": { v: 600 }, "ಏಳುನೂರು": { v: 700 }, "ಎಂಟುನೂರು": { v: 800 },
  "ಒಂಬೈನೂರು": { v: 900 }, "ಸಾವಿರ": { v: 1000, mult: true }, "ಲಕ್ಷ": { v: 100000, mult: true },
  // Tamil
  "ஒன்று": { v: 1 }, "இரண்டு": { v: 2 }, "மூன்று": { v: 3 }, "நான்கு": { v: 4 }, "ஐந்து": { v: 5 }, "ஆறு": { v: 6 },
  "ஏழு": { v: 7 }, "எட்டு": { v: 8 }, "ஒன்பது": { v: 9 }, "பத்து": { v: 10 }, "இருபது": { v: 20 }, "முப்பது": { v: 30 },
  "நாற்பது": { v: 40 }, "ஐம்பது": { v: 50 }, "நூறு": { v: 100, mult: true }, "இருநூறு": { v: 200 }, "முன்னூறு": { v: 300 },
  "நானூறு": { v: 400 }, "ஐநூறு": { v: 500 }, "அறுநூறு": { v: 600 }, "எழுநூறு": { v: 700 }, "எண்ணூறு": { v: 800 },
  "தொள்ளாயிரம்": { v: 900 }, "ஆயிரம்": { v: 1000, mult: true }, "இரண்டாயிரம்": { v: 2000 }, "மூவாயிரம்": { v: 3000 },
  "ஐயாயிரம்": { v: 5000 }, "பத்தாயிரம்": { v: 10000 }, "லட்சம்": { v: 100000, mult: true },
  // Telugu
  "ఒకటి": { v: 1 }, "రెండు": { v: 2 }, "మూడు": { v: 3 }, "నాలుగు": { v: 4 }, "ఐదు": { v: 5 }, "ఆరు": { v: 6 },
  "ఏడు": { v: 7 }, "ఎనిమిది": { v: 8 }, "తొమ్మిది": { v: 9 }, "పది": { v: 10 }, "ఇరవై": { v: 20 }, "ముప్పై": { v: 30 },
  "నలభై": { v: 40 }, "యాభై": { v: 50 }, "వంద": { v: 100, mult: true }, "వందలు": { v: 100, mult: true },
  "వెయ్యి": { v: 1000, mult: true }, "వేలు": { v: 1000, mult: true }, "లక్ష": { v: 100000, mult: true },
  "లక్షలు": { v: 100000, mult: true },
};

function lookup(token: string): NumWord | null {
  const t = token.toLowerCase().replace(/[.,!?।]+$/u, "");
  return NUM_WORDS[t] ?? null;
}

/**
 * Replaces spoken numbers with digits: "five hundred" → "500", "पांच सौ" → "500",
 * "1.5 lakh" → "150000", "2 thousand" → "2000". Other words are kept as they are.
 */
// Words Google's Hindi recogniser glues onto numbers ("आजहजार", "हजाररुपए").
const GLUE_WORDS = new Set(["आज", "कल", "रुपए", "रुपये", "रुपया", "रु", "मैंने", "के", "का", "की", "में", "पर", "खर्च", "किए", "किया"]);

/** Splits a word glued from number words and a few common words: "पांचसौ" → "पांच सौ", "आजहजार" → "आज हजार". */
function unglue(token: string): string {
  if (!/^[\u0900-\u097F]{3,}$/u.test(token) || lookup(token)) return token;
  const known = (w: string): boolean => Boolean(lookup(w)) || GLUE_WORDS.has(w);
  const split = (w: string, depth: number): string[] | null => {
    if (known(w)) return [w];
    if (depth === 0) return null;
    const chars = Array.from(w);
    for (let k = chars.length - 1; k >= 1; k--) {
      const head = chars.slice(0, k).join("");
      if (!known(head)) continue;
      const rest = split(chars.slice(k).join(""), depth - 1);
      if (rest) return [head, ...rest];
    }
    return null;
  };
  const parts = split(token, 3);
  // Only when a number word is in it, so ordinary words are never cut up.
  return parts && parts.length > 1 && parts.some((w) => lookup(w)) ? parts.join(" ") : token;
}

export function wordsToDigits(text: string): string {
  const tokens = text
    .split(/(\s+)/)
    .map((t) => (/^\s+$/.test(t) ? t : unglue(t)))
    .join("")
    .split(/(\s+)/);
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (/^\s+$/.test(tok) || tok === "") {
      out.push(tok);
      i++;
      continue;
    }
    // Run of number words (and digits followed by multipliers).
    let total = 0;
    let current = 0;
    let used = 0;
    let j = i;
    let lastWordIdx = -1;
    while (j < tokens.length) {
      const t = tokens[j];
      if (/^\s+$/.test(t) || t === "") {
        j++;
        continue;
      }
      const digit = /^(\d+(?:\.\d+)?)$/.exec(t.replace(/,/g, ""));
      const w = lookup(t);
      if (digit && used === 0) {
        // A digit only joins a run when a multiplier follows ("1.5 lakh", "2 thousand").
        let k = j + 1;
        while (k < tokens.length && /^\s+$/.test(tokens[k])) k++;
        const next = k < tokens.length ? lookup(tokens[k]) : null;
        if (!next?.mult) break;
        current = Number(digit[1]);
      } else if (w) {
        if (w.mult) {
          if (w.v === 100) current = (current || 1) * 100;
          else {
            total += (current || 1) * w.v;
            current = 0;
          }
        } else {
          current += w.v;
        }
      } else {
        break;
      }
      used++;
      lastWordIdx = j;
      j++;
    }
    if (used > 0 && lastWordIdx >= i) {
      const value = Math.round((total + current) * 100) / 100;
      // "one" alone in a sentence ("one bill", "a phone for one") is usually not money; keep words like that.
      const single = used === 1 && value < 10 && !/^\d/.test(tok);
      if (!single || /^\s*$/.test(text.replace(tok, ""))) {
        out.push(String(value));
        i = lastWordIdx + 1;
        continue;
      }
    }
    out.push(tok);
    i++;
  }
  return withFractionWords(out.join(""));
}

const ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17,
  eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30,
};

const MONTH_WORDS: Array<[RegExp, string]> = [
  [/जनवरी|ಜನವರಿ|ஜனவரி|జనవరి/gu, "jan"],
  [/फ़रवरी|फरवरी|ಫೆಬ್ರವರಿ|பிப்ரவரி|ఫిబ్రవరి/gu, "feb"],
  [/मार्च|ಮಾರ್ಚ್|மார்ச்|మార్చి/gu, "mar"],
  [/अप्रैल|ಏಪ್ರಿಲ್|ஏப்ரல்|ఏప్రిల్/gu, "apr"],
  [/मई|ಮೇ|மே|మే/gu, "may"],
  [/जून|ಜೂನ್|ஜூன்|జూన్/gu, "jun"],
  [/जुलाई|ಜುಲೈ|ஜூலை|జూలై/gu, "jul"],
  [/अगस्त|ಆಗಸ್ಟ್|ஆகஸ்ட்|ఆగస్టు/gu, "aug"],
  [/सितंबर|सितम्बर|ಸೆಪ್ಟೆಂಬರ್|செப்டம்பர்|సెప్టెంబర్/gu, "sep"],
  [/अक्टूबर|ಅಕ್ಟೋಬರ್|அக்டோபர்|అక్టోబర్/gu, "oct"],
  [/नवंबर|नवम्बर|ನವೆಂಬರ್|நவம்பர்|నవంబర్/gu, "nov"],
  [/दिसंबर|दिसम्बर|ಡಿಸೆಂಬರ್|டிசம்பர்|డిసెంబర్/gu, "dec"],
];

/**
 * Turns a spoken date into English words the date reader knows:
 * "ninth of December" → "9th of dec", "9 ನೇ ತಾರೀಖು" → "on the 9th", "आज" → "today",
 * "अगले हफ्ते" → "next week", "is mahine ki 9 tarikh" → "on the 9th".
 */
export function normalizeDateWords(text: string): string {
  let t = ` ${normalizeDigits(text).toLowerCase()} `;
  // Word ordinals: "twenty fifth" → "25th", "ninth" → "9th".
  t = t.replace(/\b(twenty|thirty)[\s-]+(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\b/g, (_, tens: string, unit: string) => {
    return `${(tens === "twenty" ? 20 : 30) + ORDINALS[unit]}th`;
  });
  t = t.replace(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth)\b/g, (w) => `${ORDINALS[w]}th`);
  for (const [re, en] of MONTH_WORDS) t = t.replace(re, ` ${en} `);
  t = wordsToDigits(t);
  t = t.replace(/\s+/g, " ");
  // "9th of dec" → "9 dec", "dec 9th" → "dec 9" (the date reader wants plain day numbers next to months)
  t = t.replace(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/g, " $1 $2 ");
  t = t.replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)\b/g, " $1 $2 ");
  // "9 tarikh", "9 तारीख", "9 ನೇ ತಾರೀಖು", "9ನೇ", "9ஆம் தேதி", "9వ తేదీ" → "on the 9th"
  t = t.replace(/(\d{1,2})\s*(?:ನೇ|ನೆ|ஆம்|ம்|వ|వది)?\s*(?:tarikh|tareekh|tarik|tareek|तारीख|तारीख़|ತಾರೀಖು|ತಾರೀಕು|ದಿನಾಂಕ|தேதி|తేదీ|తారీఖు)/gu, " on the $1th ");
  t = t.replace(/(\d{1,2})\s*(?:ನೇ|ನೆ|ஆம்|వ)(?=\s|$)/gu, " on the $1th ");
  // "9 of this month", "9th of this month": the day this month (or next, if it has passed)
  t = t.replace(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(?:this|the)\s+month\b/g, " on the $1th ");
  t = t.replace(/\bis mahine\b|इस महीने|ಈ ತಿಂಗಳು|ಈ ತಿಂಗಳ|இந்த மாதம்|ఈ నెల/gu, " this month ");
  t = t.replace(/\bmonth end\b|महीने के अंत|ತಿಂಗಳ ಕೊನೆ|மாத இறுதி|నెల చివర/gu, " end of month ");
  t = t.replace(/\baaj\b|आज|ಇಂದು|ಇವತ್ತು|இன்று|இன்னைக்கு|ఈరోజు|ఈ రోజు/gu, " today ");
  t = t.replace(/\bparso\b|परसों|ನಾಡಿದ್ದು|நாளை மறுநாள்|ఎల్లుండి/gu, " day after tomorrow ");
  t = t.replace(/ನಾಳೆ|நாளை|రేపు/gu, " tomorrow ");
  t = t.replace(/\bagle hafte\b|अगले हफ्ते|अगले हफ़्ते|ಮುಂದಿನ ವಾರ|அடுத்த வாரம்|వచ్చే వారం/gu, " next week ");
  t = t.replace(/\bagle mahine\b|अगले महीने|ಮುಂದಿನ ತಿಂಗಳು|அடுத்த மாதம்|వచ్చే నెల/gu, " next month ");
  t = t.replace(/(\d{1,2})\s*(?:din|दिन|ದಿನ|நாள்|நாட்கள்|రోజులు|రోజు)\s*(?:mein|में|ನಲ್ಲಿ|ல்|లో)?/gu, " in $1 days ");
  t = t.replace(/(\d{1,2})\s*(?:hafte|हफ्ते|हफ़्ते|ವಾರ|வாரம்|వారాలు|వారం)\s*(?:mein|में|ನಲ್ಲಿ|ல்|లో)?/gu, " in $1 weeks ");
  t = t.replace(/(\d{1,2})\s*(?:mahine|महीने|महीना|ತಿಂಗಳು|ತಿಂಗಳಲ್ಲಿ|மாதம்|மாதங்கள்|నెలలు|నెల)\s*(?:mein|में|ನಲ್ಲಿ|ல்|లో)?/gu, " in $1 months ");
  return t.replace(/\s+/g, " ").trim();
}

/** True when a reply is a date, not an amount ("9th of December", "9 तारीख", "next week"). */
export function looksLikeDate(text: string): boolean {
  const t = normalizeDateWords(text);
  return /\b\d{1,2}(?:st|nd|rd|th)\b|\bon the \d|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(today|tomorrow|next week|next month|end of month|this month|in \d+ (days|weeks|months))\b|\b(mon|tues|wednes|thurs|fri|satur|sun)day\b/i.test(t);
}

// "डेढ़ सौ" = 150, "ढाई हज़ार" = 2,500, "साढ़े तीन सौ" = 350, "सवा दो सौ" = 225, "पौने दो सौ" = 175.
// By here the number words are digits ("साढ़े 300"); the fraction word works on the hundred, thousand,
// lakh or crore the number counts in.
const FRACTION_RE = /(डेढ़|डेढ|dedh|derh|ढाई|dhai|dhaai|dhaayi|साढ़े|साढे|sadhe|saadhe|saade|सवा|sawa|sava|पौने|paune|pone)\s+(\d+)(?![\d.])/giu;

function countingUnit(n: number): number {
  for (const u of [10_000_000, 100_000, 1000, 100]) if (n >= u && n % u === 0) return u;
  return 0;
}

function withFractionWords(text: string): string {
  return text.replace(FRACTION_RE, (whole, word: string, digits: string) => {
    const n = Number(digits);
    const unit = countingUnit(n);
    if (!unit) return whole;
    const w = word.toLowerCase();
    let value: number;
    if (/डेढ|dedh|derh/u.test(w)) value = n === unit ? unit * 1.5 : NaN;
    else if (/ढाई|dhai|dhaa/u.test(w)) value = n === unit ? unit * 2.5 : NaN;
    else if (/साढ|sadhe|saadhe|saade/u.test(w)) value = n === unit ? NaN : n + unit / 2;
    else if (/सवा|sawa|sava/u.test(w)) value = n + unit / 4;
    else value = n === unit ? NaN : n - unit / 4;
    return Number.isFinite(value) && value > 0 ? String(value) : whole;
  });
}
