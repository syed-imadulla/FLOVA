// =====================================================================
// Flova V0 | Money movement guard
// Lending, borrowing, repayments and own-account transfers are NOT income or
// spending. This module recognises them in a spoken/typed clause so the voice
// flow never stages them as ordinary transactions. Nothing here writes data.
// =====================================================================

import { toPaise, formatINR } from "../lib/money";
import type { VoiceTransactionCandidate } from "../types/contracts";
import type { ExtractedTransactionData } from "../engine/extractionTypes";

export type MoneyMovementKind =
  | "lent" // I gave money expecting it back
  | "borrowed" // I took money I must return
  | "repaid_by_me" // I paid back money I owed
  | "repaid_to_me" // someone paid me back
  | "debt_unclear" // a loan is mentioned, but who gave whom is unclear
  | "transfer"; // moved between my own cash / bank / wallet

export interface DetectedMoneyMovement {
  kind: MoneyMovementKind;
  /** Decimal rupee string, or null when no amount was heard. */
  amount: string | null;
  /** Other person, when it could be read from the clause (English only for now). */
  counterparty: string | null;
  clause: string;
}

// Paying an EMI / instalment stays a normal (bill) expense in the current data model.
const EMI_RE = /\b(emi|instal+ments?|kisht|kist|qist|kishth)\b|किस्त|ಕಂತು|వాయిదా|தவணை|ഗഡു|قسط/i;

const QUESTION_RE =
  /\?|^\s*(how|what|who|when|why|did|do|does|show|tell|list|can|should)\b|\bhow (much|many)\b|कितना|कितने|ಎಷ್ಟು|ఎంత|எவ்வளவு|എത്ര|کتنا|کتنے/i;

interface Rule {
  kind: MoneyMovementKind;
  re?: RegExp;
  words?: string[];
}

// Order matters: the first matching rule wins.
const RULES: Rule[] = [
  {
    kind: "repaid_to_me",
    // "Ravi gave back 200" / "he returned the money": someone else is the one paying back.
    re: /^\s*(?!(?:i|we)\b)[a-z][a-z'-]+\s+(?:has\s+|have\s+)?(?:paid|gave|returned|sent)\s+(?:it\s+|the\s+money\s+|my\s+money\s+)?back\b|^\s*(?!(?:i|we)\b)[a-z][a-z'-]+\s+(?:has\s+)?returned\b(?!.*\bto\b)|\b(paid|gave|returned|sent)\s+(me\s+)?back\s+(to\s+)?me\b|\b(paid|gave|returned|sent)\s+me\s+back\b|\b(returned|repaid)\s+(me|my)\b|\bgot\s+(my\s+)?(money\s+)?back\b|\bwapas\s+(mile|mila)\b/i,
    words: ["वापस मिले", "वापस मिला", "मुझे वापस", "ವಾಪಸ್ ಬಂತು", "ವಾಪಸ್ ಸಿಕ್ತು", "తిరిగి వచ్చింది", "திரும்ப கிடைத்தது", "واپس ملے", "واپس ملا"],
  },
  {
    kind: "repaid_by_me",
    re: /\bsettled?\s+(?:up\s+)?(?:my\s+|the\s+)?(?:group\s+)?(?:share|shares|split|dues?)\b|\bsettled?\s+up\s+with\b|\b(paid|gave|sent)\s+back\b|\b(paid|gave|sent|returned)\s+(?!me\b)[A-Za-z][A-Za-z'-]+\s+back\b|\brepaid\b|\breturned\b.*\bto\b|\bcleared\s+(the\s+|my\s+)?(loan|debt)\b|\bwapas\s+(kiye|kiya|diye|diya)\b/i,
    words: ["वापस किए", "वापस किया", "वापस दिए", "वापस दिया", "लौटाए", "लौटा दिए", "ವಾಪಸ್ ಕೊಟ್ಟೆ", "ಹಿಂದಿರುಗಿಸಿದೆ", "ಸಾಲ ತೀರಿಸಿದೆ", "అప్పు తీర్చాను", "తిరిగి ఇచ్చాను", "கடன் அடைத்தேன்", "திருப்பி கொடுத்தேன்", "واپس کیے", "واپس دیے"],
  },
  {
    kind: "lent",
    // "gave Ravi 500, he will return it next week" / "diya, wapas dega": money given on a promise to return.
    re: /\b(gave|given|give)\b.*\b(will|'ll|would|to|promised\s+to|said\s+(?:he|she|they)\s+will)\s+(return|give\s+(?:it\s+|me\s+|them\s+)?back|pay\s+(?:it\s+|me\s+)?back)\b|\b(diya|diye|di)\b.*\b(wapas|vapas)\s+(karega|karegi|karenge|dega|degi|denge|kar\s+dega)\b|\blent\b|\blend\b|\bloaned\b|\bgave\s+(a\s+)?loan\b|\bas\s+(a\s+)?loan\s+to\b|\b(udhaar|udhar|karz|karza)\s+(diya|diye|di)\b/i,
    words: ["उधार दिया", "उधार दिए", "उधार दी", "कर्ज दिया", "कर्ज़ दिया", "क़र्ज़ दिया", "ಸಾಲ ಕೊಟ್ಟೆ", "ಸಾಲ ಕೊಟ್ಟಿದ್ದೇನೆ", "అప్పు ఇచ్చాను", "கடன் கொடுத்தேன்", "കടം കൊടുത്തു", "ادھار دیا", "قرض دیا"],
  },
  {
    kind: "borrowed",
    re: /\bborrow(ed)?\b|\b(took|taken|got)\s+(out\s+)?(a\s+)?loan\b|\bloan\s+from\b|\b(udhaar|udhar|karz|karza|loan)\s+(liya|liye|li)\b/i,
    words: ["उधार लिया", "उधार लिए", "उधार ली", "कर्ज लिया", "कर्ज़ लिया", "क़र्ज़ लिया", "लोन लिया", "ಸಾಲ ತಗೊಂಡೆ", "ಸಾಲ ತೆಗೆದುಕೊಂಡೆ", "ಸಾಲ ಪಡೆದೆ", "ಸಾಲ ತಗೊಂಡ", "అప్పు తీసుకున్నాను", "అప్పు చేశాను", "கடன் வாங்கினேன்", "കടം വാങ്ങി", "ادھار لیا", "قرض لیا"],
  },
  {
    kind: "transfer",
    re: /\batm\b|\bcash\s+withdrawal\b|\bwithdr(ew|awn|aw)\b.*\b(cash|atm|bank|account)\b|\bdeposit(ed)?\b.*\b(bank|account)\b|\bfrom\s+(my\s+)?(bank|account|cash|wallet|upi)\b.*\bto\s+(my\s+)?(bank|account|cash|wallet|upi|pocket)\b|\bmoved\b.*\b(bank|cash|wallet|account)\b|\btransferred\b.*\bto\s+my\s+(own\s+)?(bank|account|wallet|cash)\b|\b(took|take|taken)\s+out\b(?!.*\bloan\b).*\b(bank|account|atm|upi)\b|\bcash(ed)?\s+out\b(?!.*\bloan\b).*\b(bank|account|upi|wallet)\b|\b(bank|account|khate|khaate|upi)\s+(se|say)\b.*\bnikal\w*|\bnikal\w*\b.*\b(bank|account|khate|khaate|upi)\s+(se|say)\b|\b(bank|account|khate|khaate)\s+(me|mein|main|mai|mei)\b.*\bjama\b|\bjama\b.*\b(bank|account|khate|khaate)\s+(me|mein|main|mai|mei)\b/i,
    words: ["एटीएम", "बैंक से निकाले", "बैंक से निकाला", "बैंक में जमा", "ಎಟಿಎಂ", "ಬ್ಯಾಂಕಿನಿಂದ ತೆಗೆದೆ", "ಡ್ರಾ ಮಾಡಿದೆ", "ఏటీఎం", "డ్రా చేశాను", "ஏடிஎம்", "എടിഎം", "اے ٹی ایم"],
  },
  {
    // Loan word present but direction unknown: never let it become income or spending.
    kind: "debt_unclear",
    re: /\b(loan|udhaar|udhar|karz|karza)\b/i,
    words: ["उधार", "कर्ज", "कर्ज़", "क़र्ज़", "लोन", "ಸಾಲ", "అప్పు", "கடன்", "കടം", "ادھار", "قرض"],
  },
];

const COUNTERPARTY_STOP = new Set([
  "bank", "cash", "account", "wallet", "upi", "atm", "pocket", "the", "a", "an", "him", "her", "them",
  "me", "it", "my", "today", "yesterday", "work", "home", "loan", "back", "pay", "repay",
]);

function readCounterparty(clause: string, kind: MoneyMovementKind): string | null {
  if (kind === "transfer") return null;
  // Direction unknown ("took udhaar from Uday" / "gave udhaar to Ravi"): either word names the person.
  const prep = kind === "borrowed" || kind === "repaid_to_me" ? "from" : kind === "debt_unclear" ? "(?:from|to)" : "to";
  const re = new RegExp(`\\b${prep}\\s+(my\\s+)?([a-z][a-z'-]{1,30})`, "i");
  const m = re.exec(clause);
  if (!m) return null;
  const word = m[2];
  if (COUNTERPARTY_STOP.has(word.toLowerCase())) return null;
  return m[1] ? `your ${word.toLowerCase()}` : word.charAt(0).toUpperCase() + word.slice(1);
}

/** Classifies one clause. Returns null when it is not a money movement. */
export function classifyMoneyMovementClause(clause: string): Omit<DetectedMoneyMovement, "amount"> | null {
  const text = clause.trim();
  if (!text || EMI_RE.test(text) || QUESTION_RE.test(text)) return null;
  const lower = text.toLowerCase();
  for (const rule of RULES) {
    const hit = (rule.re && rule.re.test(text)) || (rule.words ?? []).some((w) => lower.includes(w.toLowerCase()));
    if (hit) return { kind: rule.kind, counterparty: readCounterparty(text, rule.kind), clause: text };
  }
  return null;
}

export function isQuestionUtterance(text: string): boolean {
  return QUESTION_RE.test(text.trim());
}

function amountToPaise(amount: string | null | undefined): number | null {
  if (!amount) return null;
  try {
    return toPaise(amount);
  } catch {
    return null;
  }
}

/**
 * Removes the transaction suggestions that are really money movements.
 * Matching is by amount: each movement removes one suggestion with the same amount.
 * If any movement has no amount, nothing can be matched safely, so every suggestion is removed.
 */
export function stripMovementSuggestions(
  candidates: VoiceTransactionCandidate[],
  transactions: ExtractedTransactionData[],
  movements: DetectedMoneyMovement[]
): { candidates: VoiceTransactionCandidate[]; transactions: ExtractedTransactionData[] } {
  if (movements.length === 0) return { candidates, transactions };
  if (movements.some((m) => amountToPaise(m.amount) === null)) return { candidates: [], transactions: [] };

  const count = Math.max(candidates.length, transactions.length);
  const amounts: Array<number | null> = Array.from({ length: count }, (_, i) => {
    const c = candidates[i];
    const fromCandidate = c ? c.amountPaise ?? c.amount_paise ?? null : null;
    return fromCandidate ?? amountToPaise(transactions[i]?.amount);
  });

  const drop = new Set<number>();
  for (const m of movements) {
    const target = amountToPaise(m.amount);
    const idx = amounts.findIndex((a, i) => !drop.has(i) && a === target);
    if (idx >= 0) drop.add(idx);
  }
  return {
    candidates: candidates.filter((_, i) => !drop.has(i)),
    transactions: transactions.filter((_, i) => !drop.has(i)),
  };
}

function moneyWords(amount: string | null): string {
  const p = amountToPaise(amount);
  return p === null ? "some money" : formatINR(p);
}

/** Short, plain explanation of what each movement means. Spoken and shown. */
export function describeMoneyMovement(m: DetectedMoneyMovement): string {
  const amt = moneyWords(m.amount);
  const who = m.counterparty;
  switch (m.kind) {
    case "lent":
      return `You gave ${amt}${who ? ` to ${who}` : ""} as a loan. This is not spending. ${who ? `${who.charAt(0).toUpperCase()}${who.slice(1)} has` : "They have"} to give it back.`;
    case "borrowed":
      return `You took ${amt}${who ? ` from ${who}` : ""} as a loan. This is not income. You have to give it back.`;
    case "repaid_by_me":
      return `You paid back ${amt}${who ? ` to ${who}` : ""}. This lowers what you owe. It is not new spending.`;
    case "repaid_to_me":
      return `${amt} came back to you${who ? ` from ${who}` : ""}. This is not new income.`;
    case "transfer":
      return `You moved ${amt} between your own cash and bank. This is not income or spending.`;
    case "debt_unclear":
      return `This sounds like a loan of ${amt}. A loan is not income or spending.`;
  }
}

export function describeMoneyMovements(movements: DetectedMoneyMovement[]): string {
  if (movements.length === 0) return "";
  const parts = movements.map(describeMoneyMovement);
  const needsPeople = movements.some((m) => m.kind !== "transfer");
  parts.push(needsPeople ? "Nothing was saved. Add it in People so Flova remembers." : "Nothing was saved.");
  return parts.join(" ");
}

export function movementsNeedPeople(movements: DetectedMoneyMovement[]): boolean {
  return movements.some((m) => m.kind !== "transfer");
}

/**
 * Which way money moved between the person's own cash and bank / UPI, only when the words say it:
 * ATM / withdrew / nikale → bank to cash; deposit / jama → cash to bank; "from X to Y" as said.
 * Null when it is not clear (the person is asked).
 */
export function readTransferDirection(clause: string): { from: "cash" | "bank"; to: "cash" | "bank" } | null {
  const t = clause.toLowerCase();
  const acct = (w: string): "cash" | "bank" | null =>
    /^(cash|pocket|hand|wallet)$/.test(w) ? "cash" : /^(bank|account|upi|gpay|phonepe|paytm)$/.test(w) ? "bank" : null;
  const ft = /\bfrom\s+(?:my\s+)?(\w+)\b.*?\b(?:to|into|in)\s+(?:my\s+)?(\w+)\b/.exec(t);
  if (ft) {
    const from = acct(ft[1]);
    const to = acct(ft[2]);
    if (from && to && from !== to) return { from, to };
  }
  const toBank = /\bdeposit(ed)?\b|\bjama\b|जमा|\b(put|moved|transferred|added)\b.*\b(in|into|to)\s+(my\s+)?(bank|account|upi)\b|ಜಮಾ|டெபாசிட்|డిపాజిట్/u.test(t);
  const toCash =
    /\batm\b|\bwithdr(ew|awn|aw|awal)\b|\bnikal(e|a|i|wa|waye)?\b|\btook out\b|\bcash out\b|एटीएम|निकाले|निकाला|निकाली|ಎಟಿಎಂ|ತೆಗೆದೆ|ಡ್ರಾ|ఏటీఎం|డ్రా|ஏடிஎம்|எடுத்தேன்|എടിഎം|اے ٹی ایم/u.test(t) ||
    /\b(moved|transferred|took)\b.*\b(to|into|in)\s+(my\s+)?(cash|pocket|hand|wallet)\b/.test(t);
  if (toCash && !toBank) return { from: "bank", to: "cash" };
  if (toBank && !toCash) return { from: "cash", to: "bank" };
  return null;
}
