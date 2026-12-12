// =====================================================================
// FLOVA | Voice check-in
// The phone asks how much cash is in hand, how much is in the bank / UPI and
// (for people who carry it) how much belongs to others, in the person's
// language. It reads back the total and saves only after a "yes".
// Pure rules only: the screen does the talking. "Zero" is a real answer here.
// =====================================================================

import { formatINR } from "../lib/money";
import { readRupees, readYesNo, type OnbLang } from "../onboarding/voiceOnboarding";

export type CheckinStep = "cash" | "bank" | "held" | "summary";

export interface CheckinAnswers {
  cash: number | null; // paise
  bank: number | null;
  held: number | null; // part of cash + bank that is not the person's
}

export const EMPTY_CHECKIN: CheckinAnswers = { cash: null, bank: null, held: null };

/** Money held for others is asked only of people who carry it (COD and similar). */
export function checkinSteps(asksHeld: boolean): CheckinStep[] {
  return asksHeld ? ["cash", "bank", "held", "summary"] : ["cash", "bank", "summary"];
}

export function nextCheckinStep(current: CheckinStep, asksHeld: boolean, a: CheckinAnswers): CheckinStep {
  const s = checkinSteps(asksHeld);
  let i = s.indexOf(current) + 1;
  // "500 cash and 2000 in bank" answers the bank question too.
  while (i < s.length - 1 && s[i] === "bank" && a.bank !== null) i++;
  return s[Math.min(i, s.length - 1)];
}

/** What is the person's own: cash + bank minus money held for others (never below 0). */
export function ownMoney(a: CheckinAnswers): number {
  return Math.max(0, (a.cash ?? 0) + (a.bank ?? 0) - (a.held ?? 0));
}

// ---------------------------------------------------------------------
// What FLOVA says
// ---------------------------------------------------------------------

type CheckinLines = {
  introFirst: string;
  intro: string;
  cash: string;
  bank: string;
  held: string;
  summary: (a: CheckinAnswers) => string;
  saved: string;
  retry: Record<Exclude<CheckinStep, "summary">, string>;
  tooMuchHeld: string;
  change: string;
  confirmRetry: string;
};

const R = (p: number | null) => formatINR(p ?? 0);

const LINES: Record<OnbLang, CheckinLines> = {
  en: {
    introFirst: "Now let us count your money, so I can tell you what you can spend.",
    intro: "Let us count today's money.",
    cash: "How much cash do you have in hand right now?",
    bank: "And how much is in your bank or UPI?",
    held: "Is any of this someone else's money, like customer cash? Say how much, or say no.",
    summary: (a) =>
      `You have ${R(a.cash)} cash and ${R(a.bank)} in bank.${a.held ? ` ${R(a.held)} is someone else's.` : ""} So ${R(ownMoney(a))} is yours. Shall I save it?`,
    saved: "Saved. Now I can tell you what you can spend each day.",
    retry: {
      cash: "Sorry, I did not get the amount. Say a number like 500. If you have no cash, say zero.",
      bank: "Sorry, I did not get the amount. Say a number like 2000. If nothing, say zero.",
      held: "Sorry, I did not get that. Say how much is someone else's, or say no.",
    },
    tooMuchHeld: "That is more than your cash and bank together. How much of it is someone else's?",
    change: "What should I change? Cash, bank, or someone else's money?",
    confirmRetry: "Say yes to save, or tell me what to change.",
  },
  hi: {
    introFirst: "अब आपके पैसे गिन लेते हैं, ताकि मैं बता सकूँ कि आप कितना खर्च कर सकते हैं।",
    intro: "चलिए आज के पैसे गिन लेते हैं।",
    cash: "अभी आपके हाथ में कितना कैश है?",
    bank: "और बैंक या UPI में कितना है?",
    held: "क्या इसमें किसी और का पैसा है, जैसे ग्राहक का कैश? कितना है बताइए, या बोलिए नहीं।",
    summary: (a) =>
      `आपके पास ${R(a.cash)} कैश और ${R(a.bank)} बैंक में है।${a.held ? ` ${R(a.held)} किसी और का है।` : ""} तो ${R(ownMoney(a))} आपका है। सेव कर दूँ?`,
    saved: "सेव हो गया। अब मैं बता सकता हूँ कि आप रोज़ कितना खर्च कर सकते हैं।",
    retry: {
      cash: "रकम समझ नहीं आई। जैसे 500 बोलिए। अगर कैश नहीं है, तो बोलिए ज़ीरो।",
      bank: "रकम समझ नहीं आई। जैसे 2000 बोलिए। कुछ नहीं है तो बोलिए ज़ीरो।",
      held: "समझ नहीं आया। किसी और का कितना है बताइए, या बोलिए नहीं।",
    },
    tooMuchHeld: "ये आपके कैश और बैंक से ज़्यादा है। इसमें किसी और का कितना है?",
    change: "क्या बदलना है? कैश, बैंक, या किसी और का पैसा?",
    confirmRetry: "सेव करने के लिए हाँ बोलिए, या बताइए क्या बदलना है।",
  },
  kn: {
    introFirst: "ಈಗ ನಿಮ್ಮ ಹಣ ಎಣಿಸೋಣ, ಆಗ ನೀವು ಎಷ್ಟು ಖರ್ಚು ಮಾಡಬಹುದು ಅಂತ ಹೇಳ್ತೀನಿ.",
    intro: "ಇವತ್ತಿನ ಹಣ ಎಣಿಸೋಣ.",
    cash: "ಈಗ ನಿಮ್ಮ ಕೈಯಲ್ಲಿ ಎಷ್ಟು ಕ್ಯಾಶ್ ಇದೆ?",
    bank: "ಬ್ಯಾಂಕ್ ಅಥವಾ UPI ಯಲ್ಲಿ ಎಷ್ಟಿದೆ?",
    held: "ಇದರಲ್ಲಿ ಬೇರೆಯವರ ಹಣ ಇದೆಯಾ, ಗ್ರಾಹಕರ ಕ್ಯಾಶ್ ತರ? ಎಷ್ಟು ಅಂತ ಹೇಳಿ, ಅಥವಾ ಇಲ್ಲ ಅನ್ನಿ.",
    summary: (a) =>
      `ನಿಮ್ಮ ಹತ್ರ ${R(a.cash)} ಕ್ಯಾಶ್ ಮತ್ತು ಬ್ಯಾಂಕ್ ನಲ್ಲಿ ${R(a.bank)} ಇದೆ.${a.held ? ` ${R(a.held)} ಬೇರೆಯವರದ್ದು.` : ""} ಅಂದ್ರೆ ${R(ownMoney(a))} ನಿಮ್ಮದು. ಉಳಿಸಲಾ?`,
    saved: "ಉಳಿಸಿದೆ. ಈಗ ದಿನಕ್ಕೆ ಎಷ್ಟು ಖರ್ಚು ಮಾಡಬಹುದು ಅಂತ ಹೇಳ್ತೀನಿ.",
    retry: {
      cash: "ಮೊತ್ತ ಅರ್ಥ ಆಗಲಿಲ್ಲ. 500 ತರ ಹೇಳಿ. ಕ್ಯಾಶ್ ಇಲ್ಲ ಅಂದ್ರೆ ಸೊನ್ನೆ ಅನ್ನಿ.",
      bank: "ಮೊತ್ತ ಅರ್ಥ ಆಗಲಿಲ್ಲ. 2000 ತರ ಹೇಳಿ. ಏನೂ ಇಲ್ಲ ಅಂದ್ರೆ ಸೊನ್ನೆ ಅನ್ನಿ.",
      held: "ಅರ್ಥ ಆಗಲಿಲ್ಲ. ಬೇರೆಯವರದ್ದು ಎಷ್ಟು ಅಂತ ಹೇಳಿ, ಅಥವಾ ಇಲ್ಲ ಅನ್ನಿ.",
    },
    tooMuchHeld: "ಅದು ನಿಮ್ಮ ಕ್ಯಾಶ್ ಮತ್ತು ಬ್ಯಾಂಕ್ ಗಿಂತ ಜಾಸ್ತಿ. ಬೇರೆಯವರದ್ದು ಎಷ್ಟು?",
    change: "ಏನು ಬದಲಾಯಿಸಲಿ? ಕ್ಯಾಶ್, ಬ್ಯಾಂಕ್, ಅಥವಾ ಬೇರೆಯವರ ಹಣ?",
    confirmRetry: "ಉಳಿಸಲು ಹೌದು ಅನ್ನಿ, ಅಥವಾ ಏನು ಬದಲಾಯಿಸಬೇಕು ಹೇಳಿ.",
  },
  ta: {
    introFirst: "இப்போது உங்கள் பணத்தை எண்ணலாம், அப்போது நீங்கள் எவ்வளவு செலவு செய்யலாம் என்று சொல்வேன்.",
    intro: "இன்றைய பணத்தை எண்ணலாம்.",
    cash: "இப்போது உங்கள் கையில் எவ்வளவு பணம் இருக்கிறது?",
    bank: "வங்கி அல்லது UPI யில் எவ்வளவு இருக்கிறது?",
    held: "இதில் வேறு யாருடைய பணமாவது இருக்கிறதா, வாடிக்கையாளர் பணம் போல? எவ்வளவு என்று சொல்லுங்கள், அல்லது இல்லை என்று சொல்லுங்கள்.",
    summary: (a) =>
      `உங்களிடம் ${R(a.cash)} கையில் மற்றும் வங்கியில் ${R(a.bank)} இருக்கிறது.${a.held ? ` ${R(a.held)} வேறு ஒருவருடையது.` : ""} அதனால் ${R(ownMoney(a))} உங்களுடையது. சேமிக்கட்டுமா?`,
    saved: "சேமித்தேன். இப்போது தினமும் எவ்வளவு செலவு செய்யலாம் என்று சொல்வேன்.",
    retry: {
      cash: "தொகை புரியவில்லை. 500 போல சொல்லுங்கள். பணம் இல்லையென்றால் பூஜ்யம் என்று சொல்லுங்கள்.",
      bank: "தொகை புரியவில்லை. 2000 போல சொல்லுங்கள். எதுவும் இல்லையென்றால் பூஜ்யம் என்று சொல்லுங்கள்.",
      held: "புரியவில்லை. வேறு ஒருவருடையது எவ்வளவு என்று சொல்லுங்கள், அல்லது இல்லை என்று சொல்லுங்கள்.",
    },
    tooMuchHeld: "அது உங்கள் கையிருப்பு மற்றும் வங்கியை விட அதிகம். வேறு ஒருவருடையது எவ்வளவு?",
    change: "எதை மாற்றட்டும்? கையில் உள்ள பணம், வங்கி, அல்லது வேறு ஒருவர் பணம்?",
    confirmRetry: "சேமிக்க ஆமாம் என்று சொல்லுங்கள், அல்லது எதை மாற்ற வேண்டும் என்று சொல்லுங்கள்.",
  },
  te: {
    introFirst: "ఇప్పుడు మీ డబ్బు లెక్కపెడదాం, అప్పుడు మీరు ఎంత ఖర్చు చేయవచ్చో చెబుతాను.",
    intro: "ఈరోజు డబ్బు లెక్కపెడదాం.",
    cash: "ఇప్పుడు మీ చేతిలో ఎంత క్యాష్ ఉంది?",
    bank: "బ్యాంక్ లేదా UPI లో ఎంత ఉంది?",
    held: "ఇందులో వేరేవాళ్ల డబ్బు ఉందా, కస్టమర్ క్యాష్ లాగా? ఎంతో చెప్పండి, లేదా లేదు అనండి.",
    summary: (a) =>
      `మీ దగ్గర ${R(a.cash)} క్యాష్, బ్యాంక్ లో ${R(a.bank)} ఉంది.${a.held ? ` ${R(a.held)} వేరేవాళ్లది.` : ""} అంటే ${R(ownMoney(a))} మీది. సేవ్ చేయనా?`,
    saved: "సేవ్ అయింది. ఇప్పుడు రోజుకు ఎంత ఖర్చు చేయవచ్చో చెబుతాను.",
    retry: {
      cash: "మొత్తం అర్థం కాలేదు. 500 లాగా చెప్పండి. క్యాష్ లేకపోతే సున్నా అనండి.",
      bank: "మొత్తం అర్థం కాలేదు. 2000 లాగా చెప్పండి. ఏమీ లేకపోతే సున్నా అనండి.",
      held: "అర్థం కాలేదు. వేరేవాళ్లది ఎంతో చెప్పండి, లేదా లేదు అనండి.",
    },
    tooMuchHeld: "అది మీ క్యాష్, బ్యాంక్ కంటే ఎక్కువ. వేరేవాళ్లది ఎంత?",
    change: "ఏమి మార్చాలి? క్యాష్, బ్యాంక్, లేదా వేరేవాళ్ల డబ్బు?",
    confirmRetry: "సేవ్ చేయడానికి అవును అనండి, లేదా ఏమి మార్చాలో చెప్పండి.",
  },
};

export function checkinLines(lang: OnbLang): CheckinLines {
  return LINES[lang] ?? LINES.en;
}

export function checkinQuestion(step: CheckinStep, lang: OnbLang, a: CheckinAnswers): string {
  const L = checkinLines(lang);
  return step === "summary" ? L.summary(a) : L[step];
}

// ---------------------------------------------------------------------
// Reading replies
// ---------------------------------------------------------------------

const ZERO_RE =
  /^\s*(?:0|₹\s*0|rs\.?\s*0)\s*(?:rs|rupees?)?\s*$|\b(zero|nothing|none|nil|no cash|no money|kuch nahi|kuch bhi nahi|khali|sunna|sonne|poojyam)\b|शून्य|ज़ीरो|जीरो|कुछ नहीं|कुछ भी नहीं|खाली|ಸೊನ್ನೆ|ಝೀರೋ|ಜೀರೋ|ಏನೂ ಇಲ್ಲ|ಏನು ಇಲ್ಲ|ಖಾಲಿ|பூஜ்யம்|பூஜ்ஜியம்|ஜீரோ|ஒன்றும் இல்லை|எதுவும் இல்லை|ஒண்ணும் இல்ல|సున్నా|జీరో|ఏమీ లేదు|ఏం లేదు|ఖాళీ/iu;

const CASH_RE = /\b(cash|in hand|hand|nakad|wallet)\b|नकद|कैश|हाथ|ಕ್ಯಾಶ್|ಕೈ|கையில்|கேஷ்|கை|చేతిలో|క్యాష్|చేతి/iu;
const BANK_RE = /\b(bank|account|upi|phonepe|phone pe|gpay|google pay|paytm)\b|बैंक|खाते|यूपीआई|ಬ್ಯಾಂಕ್|ಅಕೌಂಟ್|வங்கி|பேங்க்|బ్యాంక్|అకౌంట్/iu;
const HELD_RE = /\b(someone|other|others|customer|company|cod|not mine|platform)\b|किसी और|दूसरों|ग्राहक|कंपनी|ಬೇರೆ|ಗ್ರಾಹಕ|ಕಂಪನಿ|வேறு|வாடிக்கையாளர்|கம்பெனி|వేరే|కస్టమర్|కంపెనీ/iu;

/** An amount for a check-in question; "zero" / "nothing" is ₹0. Null when there is no amount. */
export function readCheckinAmount(text: string): number | null {
  const p = readRupees(text);
  if (p !== null) return p;
  return ZERO_RE.test(text) ? 0 : null;
}

/** "500 cash and 2000 in bank" in one breath → both amounts; null unless both are named. */
export function readCashAndBank(text: string): { cash: number; bank: number } | null {
  if (!CASH_RE.test(text) || !BANK_RE.test(text)) return null;
  let cash: number | null = null;
  let bank: number | null = null;
  for (const part of text.split(/\s+(?:and|aur|or|plus)\s+|,|और|ಮತ್ತು|மற்றும்|మరియు/iu)) {
    const p = readCheckinAmount(part);
    if (p === null) continue;
    if (BANK_RE.test(part)) bank = p;
    else if (CASH_RE.test(part)) cash = p;
  }
  return cash !== null && bank !== null ? { cash, bank } : null;
}

export type CheckinRead = { ok: true; answers: CheckinAnswers } | { ok: false; tooMuch?: boolean };

/** Reads one reply for one check-in question. Nothing is guessed. */
export function readCheckinAnswer(step: CheckinStep, text: string, a: CheckinAnswers): CheckinRead {
  const t = text.trim();
  if (!t) return { ok: false };
  switch (step) {
    case "cash": {
      const both = readCashAndBank(t);
      if (both) return { ok: true, answers: { ...a, cash: both.cash, bank: both.bank } };
      const p = readCheckinAmount(t);
      return p === null ? { ok: false } : { ok: true, answers: { ...a, cash: p } };
    }
    case "bank": {
      const p = readCheckinAmount(t);
      return p === null ? { ok: false } : { ok: true, answers: { ...a, bank: p } };
    }
    case "held": {
      const p = readRupees(t);
      if (p !== null) {
        if (p > (a.cash ?? 0) + (a.bank ?? 0)) return { ok: false, tooMuch: true };
        return { ok: true, answers: { ...a, held: p } };
      }
      if (ZERO_RE.test(t) || readYesNo(t) === false) return { ok: true, answers: { ...a, held: 0 } };
      return { ok: false };
    }
    case "summary":
      return { ok: false };
  }
}

/** Which answer to change: "change cash", "बैंक गलत है", "ಬೇರೆಯವರ ಹಣ". */
export function readCheckinChange(text: string): CheckinStep | null {
  if (HELD_RE.test(text)) return "held";
  if (BANK_RE.test(text)) return "bank";
  if (CASH_RE.test(text)) return "cash";
  return null;
}

/** True when the latest check-in was not made today (local date) — Home then offers a voice check-in. */
export function needsCheckinToday(checkedAt: string | null | undefined, todayISO: string): boolean {
  if (!checkedAt) return true;
  const d = new Date(checkedAt);
  if (Number.isNaN(d.getTime())) return true;
  const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return local !== todayISO;
}

export type CheckinReason = "first" | "stale" | "unmarked" | "negative";

/** Days between two local ISO dates (b − a). */
function daysBetweenISO(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/**
 * Whether Home should ask for a cash count, and why. A count is only worth asking for when FLOVA's
 * cash and bank figures may have drifted from the real ones; entries keep them current otherwise.
 * - never counted → ask once
 * - cash or bank below zero → ask, even if counted today: an entry spent more than FLOVA knew was
 *   there, so the figures are wrong for sure (money cannot be below zero in cash or a bank account)
 * - counted today or yesterday → otherwise never ask (no back-to-back asks)
 * - over 14 days old → ask
 * - money not marked cash or bank → ask
 */
export function checkinReason(input: {
  checkedAt: string | null | undefined;
  todayISO: string;
  unallocatedDeltaPaise?: number | null;
  cashPaise?: number | null;
  bankPaise?: number | null;
}): CheckinReason | null {
  if (!input.checkedAt) return "first";
  const d = new Date(input.checkedAt);
  if (Number.isNaN(d.getTime())) return "first";
  const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const age = daysBetweenISO(local, input.todayISO);
  if ((input.cashPaise ?? 0) < 0 || (input.bankPaise ?? 0) < 0) return "negative";
  if (age <= 1) return null;
  if (age > 14) return "stale";
  if ((input.unallocatedDeltaPaise ?? 0) !== 0) return "unmarked";
  return null;
}

/** The voice language saved by onboarding / the Voice screen, as one of the check-in languages. */
export function savedCheckinLang(stored: string | null): OnbLang {
  if (stored === "hi" || stored === "hinglish") return "hi";
  if (stored === "kn" || stored === "ta" || stored === "te") return stored;
  return "en";
}
