// =====================================================================
// Flova | Voice actions for every feature
// Udhaar (lend / borrow), getting or giving money back, saving into a wish,
// a new wish, bills, coming money and a cash count. Each spoken item becomes a
// reviewable action in the "Is this right?" sheet. Missing details are asked
// one at a time; nothing is saved until the person says or taps "yes".
// Pure parsing and question rules only: saving lives in voiceActionSave.ts.
// =====================================================================

import { toPaise } from "../lib/money";
import type { CommitmentKind, PayoutKind, RepeatRule } from "../types/contracts";
import { detectBillSetup, detectDueDate } from "./billSetup";
import { extractAmount, splitClauses } from "./extractTransaction";
import { classifyMoneyMovementClause, isQuestionUtterance, readTransferDirection } from "./moneyMovement";
import { looksLikeDate, normalizeDateWords, wordsToDigits } from "./spokenNumbers";
import { localActionQuestion } from "./voiceActionText";
import { detectLoanTaking } from "./loanSetup";
import { normalizeDigits } from "../ai/agents/numberGuard";
import { estimateKisht } from "../owed/loanMath";
import { readPaymentMethod } from "./batchFollowUp";

/** Optional questions the person answered with "no date" / "only once": never asked again. */
type Skips = { skipped?: ActionField[] };

export type VoiceAction = (
  | {
      kind: "udhaar";
      id: string;
      direction: "they_owe" | "you_owe" | null;
      person: string | null;
      amountPaise: number | null;
      dueDate: string | null;
      heard: string;
      /** Where the money moved: borrowed into cash / bank, or lent from cash / bank. Asked, never guessed. */
      method?: "cash" | "bank" | null;
      /** Matches an udhaar saved today: "new" = save it too, "same" = drop it (asked, never guessed). */
      again?: "new" | "same";
    }
  | {
      kind: "repay";
      id: string;
      direction: "repayment_in" | "repayment_out";
      person: string | null;
      amountPaise: number | null;
      heard: string;
      /** Paid back in cash or from / into the bank (UPI = bank). Asked, never guessed. */
      method?: "cash" | "bank" | null;
    }
  | {
      kind: "saving";
      id: string;
      amountPaise: number | null;
      goalId: string | null;
      goalTitle: string | null;
      newGoalTargetPaise: number | null;
      heard: string;
      /** "save 400" with no tense: ask whether it is already put aside or a plan, never guess. */
      intentUnclear?: boolean;
    }
  | { kind: "wish"; id: string; title: string | null; targetPaise: number | null; targetDate: string | null; heard: string }
  | { kind: "bill"; id: string; title: string; amountPaise: number | null; dueDate: string | null; repeat: RepeatRule | null; billKind: CommitmentKind; heard: string }
  | { kind: "payout"; id: string; amountPaise: number | null; source: string; expectedDate: string | null; payoutKind?: PayoutKind; heard: string }
  /** Own money moved between cash and bank / UPI (ATM, deposit): not income, not spending. */
  | { kind: "transfer"; id: string; from: "cash" | "bank" | null; to: "cash" | "bank" | null; amountPaise: number | null; heard: string }
  | { kind: "cash"; id: string; cashPaise: number | null; bankPaise: number | null; notMinePaise: number; heard: string }
  | {
      kind: "loan";
      id: string;
      title: string;
      lenderName: string | null;
      /** The kisht the person said. When null, it is estimated from amount + rate + count. */
      kishtPaise: number | null;
      principalPaise: number | null;
      rateBp: number | null;
      rateType: "flat" | "reducing" | null;
      /** Kisht left (for a new loan, all of them). */
      kishtCount: number | null;
      nextDue: string | null;
      heard: string;
    }
  /** A shared expense split equally: "lunch 900 with Ravi and Asha, I paid, split equally". */
  | {
      kind: "split";
      id: string;
      title: string;
      amountPaise: number | null;
      /** Everyone else in the split (Flova adds you). */
      people: string[];
      /** "me" when you paid, a name when someone else did, null when not said yet. */
      payer: string | null;
      heard: string;
    }
) & Skips;

export type ActionField =
  | "direction"
  | "person"
  | "amount"
  | "goalTitle"
  | "goalTarget"
  | "wishTitle"
  | "dueDate"
  | "wishDate"
  | "repeat"
  | "payBackDate"
  | "source"
  | "expectedDate"
  | "lender"
  | "kisht"
  | "kishtCount"
  | "nextKisht"
  | "rateType"
  | "saveIntent"
  | "transferDirection"
  | "udhaarMethod"
  | "udhaarAgain"
  | "splitPeople"
  | "splitPayer";

/** Questions that may be answered "no date" / "only once" / "skip". */
const OPTIONAL_FIELDS: ActionField[] = ["wishDate", "repeat", "payBackDate", "source", "expectedDate", "rateType", "udhaarMethod"];

/** "cash" or "bank" (UPI counts as bank) when the words say exactly one; null otherwise. */
export function readCashOrBank(text: string): "cash" | "bank" | null {
  const m = readPaymentMethod(text);
  return m === "cash" ? "cash" : m === "bank" || m === "upi" ? "bank" : null;
}

/** The kisht to save: what the person said, or the estimate from amount + rate + count (null if neither). */
export function loanKishtPaise(a: Extract<VoiceAction, { kind: "loan" }>): number | null {
  if (a.kishtPaise) return a.kishtPaise;
  if (a.principalPaise && a.rateBp !== null && a.rateType && a.kishtCount) {
    const k = estimateKisht({ principalPaise: a.principalPaise, rateBp: a.rateBp, rateType: a.rateType, totalKisht: a.kishtCount, every: "month" });
    return k > 0 ? k : null;
  }
  return null;
}

export interface ActionAsk {
  index: number;
  field: ActionField;
}

/** Known names and goals, so questions are only asked when the answer is really missing. */
export interface ActionContext {
  hasActiveGoal: boolean;
  activeGoalId: string | null;
  activeGoalTitle: string | null;
}

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `act-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function paiseOf(amount: string | null): number | null {
  if (!amount) return null;
  try {
    const p = toPaise(amount);
    return p > 0 ? p : null;
  } catch {
    return null;
  }
}

const NAME_STOP = new Set([
  "i", "me", "my", "mine", "you", "your", "him", "her", "them", "they", "he", "she", "it", "we", "us",
  "the", "a", "an", "to", "from", "for", "of", "on", "in", "at", "and", "rs", "rupees", "rupee", "inr",
  "today", "yesterday", "tomorrow", "back", "money", "cash", "bank", "loan", "udhaar", "udhar", "friend",
  "owe", "owes", "owed", "lent", "borrowed", "gave", "give", "took", "take", "paid", "pay", "returned",
  "ko", "se", "ne", "ka", "ki", "ke", "hai", "hain", "dene", "lene", "dena", "lena", "wapas",
  "yes", "no", "ok", "okay", "haan", "han", "nahi", "nahin", "confirm", "save", "cancel", "discard", "sure",
]);

/** Hinglish "Uday se 500 liya" / "Ravi ko 500 diya": the name before se / ko. */
const DEVANAGARI_NOT_NAME = new Set([
  "मैंने", "मैं", "मुझे", "मेरे", "मेरी", "मेरा", "उन", "उस", "उन्हें", "उसे", "आप", "आपको", "हम", "हमें", "दोस्त", "भाई", "दीदी",
  "बैंक", "खाते", "खाता", "पैसे", "पैसा", "इस", "उसको", "किस", "किसी", "घर", "यूपीआई", "कैश",
]);

function hinglishPerson(clause: string): string | null {
  // "उदय को 50 वापस दिए", "उदय से 500 उधार लिए": the word before को / से, unless it is a pronoun or a place.
  const dev = /(?:^|\s)([\u0900-\u097F]{2,30})\s+(?:को|से)(?=\s|$)/u.exec(clause);
  if (dev && !DEVANAGARI_NOT_NAME.has(dev[1])) return dev[1];
  // "I paid Uday back 50", "gave Ravi back 200".
  const back = /\b(?:paid|gave|sent|returned)\s+([A-Za-z][A-Za-z'-]{1,30})\s+back\b/i.exec(clause);
  if (back && !NAME_STOP.has(back[1].toLowerCase()) && back[1].toLowerCase() !== "me") return titleCase(back[1]);
  const m = /\b([A-Za-z][A-Za-z'-]{1,30})\s+(?:se|say|ko)\b/i.exec(clause);
  if (!m) return null;
  const w = m[1].toLowerCase();
  if (NAME_STOP.has(w) || /^(bank|account|atm|upi|khate|khaate|ghar|dost|friend|bhai|didi)$/.test(w)) return null;
  return titleCase(m[1]);
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/** Reads a person's name from a short reply ("Ravi", "my friend Ravi", "to Ravi Kumar"). */
export function readPersonName(text: string): string | null {
  const words = text
    .replace(/[₹\d.,!?]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
  const kept = words.filter((w) => !NAME_STOP.has(w.toLowerCase()) && /^[\p{L}][\p{L}'-]*$/u.test(w));
  if (kept.length === 0) return null;
  return kept.slice(0, 2).map((w) => (/^[a-z]/i.test(w) ? titleCase(w) : w)).join(" ");
}

// "I owe Ravi 500", "I owe 500 to Ravi", "Ravi owes me 500", "Ravi ko 500 dene hain", "Ravi se 500 lene hain"
const I_OWE_RE = /\bi\s+(?:still\s+)?owe\b|\bdene\s+(?:hai|hain|he)\b|\bdena\s+(?:hai|he)\b|देने\s+हैं|देना\s+है/i;
const OWES_ME_RE = /\bowes?\s+me\b|\blene\s+(?:hai|hain|he)\b|\blena\s+(?:hai|he)\b|लेने\s+हैं|लेना\s+है/i;

function readOweCounterparty(clause: string, iOwe: boolean): string | null {
  if (iOwe) {
    const m = /\bowe\s+(?:to\s+)?(?:my\s+(?:friend\s+)?)?([A-Za-z][A-Za-z'-]+)/i.exec(clause) || /\bto\s+(?:my\s+(?:friend\s+)?)?([A-Za-z][A-Za-z'-]+)/i.exec(clause);
    const hi = /([A-Za-z][A-Za-z'-]+)\s+ko\b/i.exec(clause);
    const name = m?.[1] && !NAME_STOP.has(m[1].toLowerCase()) && !/^\d/.test(m[1]) ? m[1] : hi?.[1] ?? null;
    return name && !NAME_STOP.has(name.toLowerCase()) ? titleCase(name) : null;
  }
  const m = /([A-Za-z][A-Za-z'-]+)\s+owes?\s+me\b/i.exec(clause) || /([A-Za-z][A-Za-z'-]+)\s+se\b/i.exec(clause);
  const name = m?.[1] ?? null;
  return name && !NAME_STOP.has(name.toLowerCase()) ? titleCase(name) : null;
}

const GAVE_RE = /\b(gave|give|lent|lend|i\s+gave|diya|diye|di)\b|दिया|दिए|ಕೊಟ್ಟೆ|ఇచ్చాను|கொடுத்தேன்/i;
const TOOK_RE = /\b(took|take|borrowed|got|received|liya|liye|li)\b|लिया|लिए|ತಗೊಂಡೆ|తీసుకున్నాను|வாங்கினேன்/i;

const SAVING_RE =
  /\b(saved|save|saving|kept\s+aside|put\s+aside|set\s+aside|put\s+.*\b(?:in|into|towards?)\s+(?:my\s+|the\s+)?(?:[A-Za-z]+\s+){0,3}?(?:gullak|wish|savings?|piggy|goal)|add(?:ed)?\s+.*\b(?:to|in|into|towards?)\s+(?:my\s+|the\s+)?(?:[A-Za-z]+\s+){0,3}?(?:gullak|wish|savings?|goal))\b|\bbacha(?:ya|ye|yi|e)\b|\bgullak\b|बचाए|बचाया|बचत|गुल्लक/i;
const WISH_NEW_RE = /\b(want\s+to\s+(?:buy|save\s+for|get)|saving\s+for|save\s+for|need\s+to\s+buy|new\s+wish|my\s+wish\s+is)\b|खरीदना\s+है/i;
/** A plan to save (a new goal), not money already put aside. */
const SAVE_PLAN_RE =
  /\b(want(?:s)?\s+to\s+save|wanna\s+save|need\s+to\s+save|have\s+to\s+save|has\s+to\s+save|plan(?:ning)?\s+to\s+save|going\s+to\s+save|gonna\s+save|will\s+save|should\s+save|try(?:ing)?\s+to\s+save|would\s+like\s+to\s+save|like\s+to\s+save|my\s+goal|savings?\s+goal|target\s+(?:is|of)|bachana\s+(?:hai|chahta|chahti|chahiye)|bachane\s+(?:hai|hain|ka|ki))\b|बचाना\s+(है|चाहता|चाहती|चाहिए)|बचाने\s+(हैं|है|का|की)|ಉಳಿಸಬೇಕು|ಉಳಿಸ್ಬೇಕು|சேமிக்கணும்|சேமிக்க\s+வேண்டும்|దాచాలి|దాచుకోవాలి/iu;
/** Money already put aside: a deposit into savings. */
const SAVE_DONE_RE =
  /\b(saved|have\s+saved|kept\s+aside|put\s+aside|set\s+aside|put\s+.*\b(?:in|into|towards?)\s+(?:my\s+|the\s+)?(?:[A-Za-z]+\s+){0,3}?(?:gullak|wish|savings?|piggy|goal)|add(?:ed)?\s+.*\b(?:to|in|into|towards?)\s+(?:my\s+|the\s+)?(?:[A-Za-z]+\s+){0,3}?(?:gullak|wish|savings?|goal)|bacha(?:ya|ye|yi)|daal(?:a|e|i|diya|diye))\b|बचाए|बचाया|बचाई|डाले|डाला|ಉಳಿಸಿದೆ|சேமித்தேன்|దాచాను/iu;
/** A date ahead ("by month end", "before Diwali", "in 2 months", "tak") marks a plan. */
/** Words that say when money is to be paid back or paid ("pay within 3 days", "wapas dena hai"). */
const WHEN_TO_PAY_RE =
  /\b(pay|paying|return|returning|repay|give\s+(?:it\s+)?back|pay\s+(?:it\s+)?back|due|by|within|before|till|until|wapas|vapas|lautana|lautani|chukana|chukani|dena|deni|dene|tak)\b|वापस|लौटाना|चुकाना|देना|तक/i;

/** A number that is part of a time span ("3 days", "2 hafte", "3 दिन"), so not an amount. */
const TIME_SPAN_NUM_RE = /\b\d{1,2}\s*(?:days?|weeks?|months?|din|dino|dinon|hafte|hafta|hafton|mahine|mahina|mahino)\b|\d{1,2}\s*(?:दिन|हफ्ते|हफ़्ते|महीने)/giu;

const BY_WHEN_RE = /\b(by|before|till|until|within|tak)\b|तक/i;

const PAYOUT_RE =
  /\b(will pay me|will give me|will send me|will get|will receive|going to get|to receive|payout|pending payment|payment (is )?(coming|due)|money (is )?coming|is coming|expected|aane wale|aane wala|milega|milenge)\b|आने वाले|आने वाला|मिलेगा|मिलेंगे|ಬರಬೇಕು|ಬರುತ್ತೆ|ಸಿಗುತ್ತೆ|வர வேண்டும்|வரும்|கிடைக்கும்|రావాలి|వస్తుంది|వస్తాయి/i;

const CASH_WORD = /\b(cash|in hand|nakad|haath mein)\b|नकद|कैश|हाथ में|ಕ್ಯಾಶ್|ಕೈಯಲ್ಲಿ|கையில்|கேஷ்|చేతిలో|క్యాష్/i;
const BANK_WORD = /\b(bank|account|upi|phonepe|gpay|paytm)\b|बैंक|ಬ್ಯಾಂಕ್|வங்கி|బ్యాంక్/i;
const HAVE_WORD = /\b(i have|i've got|have|left|remaining|there is|hai|hain|bacha)\b|है|हैं|ಇದೆ|ಇದೆ|இருக்கு|இருக்கிறது|ఉంది/i;

/** "800 cash and 2000 in bank" → amounts in paise, only when the sentence is about what is in hand now. */
function readCashCount(clause: string): { cash: number | null; bank: number | null } | null {
  if (!HAVE_WORD.test(clause) || (!CASH_WORD.test(clause) && !BANK_WORD.test(clause))) return null;
  if (/\b(spent|paid|earned|got|received|gave|took|owe|lent|borrowed|will|bill|due)\b/i.test(clause)) return null;
  let cash: number | null = null;
  let bank: number | null = null;
  for (const part of clause.split(/\s+(?:and|aur|or)\s+|,|और|ಮತ್ತು|மற்றும்|మరియు/i)) {
    const p = paiseOf(extractAmount(part));
    if (!p) continue;
    if (BANK_WORD.test(part)) bank = p;
    else if (CASH_WORD.test(part) || cash === null) cash = p;
  }
  return cash !== null || bank !== null ? { cash, bank } : null;
}

/** "gave Ravi 500" / "lent Asha 300": the person right after the verb. */
function givenTo(clause: string): string | null {
  const m =
    /\b(?:gave\s+back|paid\s+back|sent\s+back|gave|give|lent|lend|sent|returned|settled\s+(?:up\s+)?with|share\s+with|split\s+with)\s+([A-Za-z][A-Za-z'-]{1,30})\b/i.exec(clause) ??
    /\bwith\s+([A-Z][a-z'-]{1,30})\b/.exec(clause);
  if (!m || NAME_STOP.has(m[1].toLowerCase()) || /^(rs|rupees?|money|cash|back|it|him|her|them|my|a|an|the)$/i.test(m[1])) return null;
  return titleCase(m[1]);
}

function readWishTitle(clause: string): string | null {
  const m = /\b(?:buy|for|get)\s+(?:a\s+|an\s+|my\s+|new\s+)?([\p{L}][\p{L}' -]{1,30}?)(?=\s+(?:for|by|of|worth|costing|rs|rupees|₹|\d)|[,.!?]|$)/iu.exec(clause);
  if (!m) return null;
  const t = m[1].trim();
  if (!t || /^\d/.test(t)) return null;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const SPLIT_RE = /\b(split|splitting|divided|divide|share(?:d)?\s+(?:it\s+)?(?:equally|between|among)|equally\s+between|go(?:ing)?\s+dutch|baant(?:a|e|i|na)?|bant\s*(?:liya|diya)?)\b|बांट|बाँट|ಹಂಚ|పంచు|பிரி|പങ്കിട്ട/iu;
const SPLIT_TITLE_RE = /\b(lunch|dinner|breakfast|food|snacks|tea|coffee|travel|trip|cab|taxi|auto|bus|train|petrol|fuel|movie|hotel|room|rent|groceries|party|tickets?)\b/i;
const NOT_A_NAME = new Set(["me", "myself", "i", "you", "everyone", "all", "us", "him", "her", "them", "friends", "equally", "ways", "three", "two", "four", "five", "rs", "rupees"]);

function readNameList(raw: string): string[] {
  return raw
    .split(/\s*(?:,|&|\band\b|\baur\b)\s*/i)
    .map((w) => w.trim().split(/\s+/)[0] ?? "")
    .filter((w) => /^[A-Za-z][A-Za-z'-]{1,30}$/.test(w) && !NOT_A_NAME.has(w.toLowerCase()))
    .map(titleCase);
}

/** "lunch 900 with Ravi and Asha, I paid, split equally" / "Ravi paid 600 for travel for me and Asha, split". */
export function detectSplit(text: string): Extract<VoiceAction, { kind: "split" }> | null {
  if (!SPLIT_RE.test(text)) return null;
  const amt = paiseOf(extractAmount(text));
  const listM = /\b(?:with|between|among|for\s+me\s+and|me\s+and)\s+([A-Za-z][A-Za-z ,&'-]*?)(?=\s*(?:[,.;!?]|\bi\s+paid\b|\bpaid\b|\bsplit|\bequally|\b\d|$))/i.exec(text);
  const people = listM ? readNameList(listM[1]) : [];
  let payer: string | null = null;
  if (/\b(i|we)\s+paid\b|\bpaid\s+by\s+me\b|\bmaine\s+(?:diya|diye|pay\s+kiya)\b|मैंने\s+(?:दिया|दिए)/i.test(text)) payer = "me";
  else {
    const pm = /\b([A-Za-z][A-Za-z'-]{1,30})\s+(?:paid|has\s+paid|ne\s+(?:diya|diye))\b/i.exec(text) ?? /\bpaid\s+by\s+([A-Za-z][A-Za-z'-]{1,30})\b/i.exec(text);
    if (pm && !NOT_A_NAME.has(pm[1].toLowerCase())) payer = titleCase(pm[1]);
  }
  if (payer && payer !== "me" && !people.includes(payer)) people.push(payer);
  const t = SPLIT_TITLE_RE.exec(text)?.[1];
  return { kind: "split", id: newId(), title: t ? titleCase(t.toLowerCase()) : "Shared expense", amountPaise: amt, people, payer, heard: text };
}

/**
 * Finds feature actions in one utterance. Ordinary income / spending is left to the transaction flow.
 * Returns the actions and the clauses they used, so those amounts are not also staged as spending.
 */
export function detectVoiceActions(text: string, todayISO: string, ctx: ActionContext): { actions: VoiceAction[]; usedAmounts: number[] } {
  const trimmed = wordsToDigits(text.trim()).replace(/(?<=\d),(?=\d)/g, "");
  if (!trimmed || isQuestionUtterance(trimmed)) return { actions: [], usedAmounts: [] };
  // A shared expense split with others is one group expense, never also plain spending.
  const split = detectSplit(trimmed);
  if (split) return { actions: [split], usedAmounts: split.amountPaise ? [split.amountPaise] : [] };

  const actions: VoiceAction[] = [];
  const usedAmounts: number[] = [];

  // "I took a bike on EMI, 80,000 at 12% for 2 years": a loan. The whole sentence is the loan, so it is
  // never also read as udhaar ("Bajaj se li") or spending (the ₹80,000).
  const loan = detectLoanTaking(trimmed);
  if (loan) {
    actions.push({
      kind: "loan",
      id: newId(),
      title: loan.title || "Loan",
      lenderName: loan.lenderName ?? null,
      kishtPaise: loan.kishtPaise ?? null,
      principalPaise: loan.principalPaise ?? null,
      rateBp: loan.rateBp ?? null,
      rateType: loan.rateType ?? null,
      kishtCount: loan.totalKisht ?? null,
      nextDue: null,
      heard: trimmed,
    });
    for (const v of [loan.kishtPaise, loan.principalPaise]) if (v) usedAmounts.push(v);
    return { actions, usedAmounts };
  }

  // A bill said on its own ("rent 3000 due on the 5th every month").
  const bill = detectBillSetup(trimmed, todayISO);
  if (bill) {
    const amt = paiseOf(bill.amountRupees);
    actions.push({ kind: "bill", id: newId(), title: bill.title, amountPaise: amt, dueDate: bill.dueDate, repeat: bill.repeat, billKind: bill.kind, heard: trimmed });
    if (amt) usedAmounts.push(amt);
    return { actions, usedAmounts };
  }

  // A whole sentence that only counts money in hand ("I have 800 cash and 2000 in bank").
  const wholeCash = readCashCount(trimmed);
  if (wholeCash) {
    actions.push({ kind: "cash", id: newId(), cashPaise: wholeCash.cash, bankPaise: wholeCash.bank, notMinePaise: 0, heard: trimmed });
    for (const v of [wholeCash.cash, wholeCash.bank]) if (v) usedAmounts.push(v);
    return { actions, usedAmounts };
  }

  // "I gave Ravi 500, he will return next week": the promise to return belongs to the giving clause.
  const joined = trimmed.replace(
    /,\s*(?=(?:and\s+)?(?:(?:he|she|they|[A-Z][a-z]+)\s+(?:will|'ll|would|said\s+(?:he|she|they)\s+will|promised\s+to)\s+(?:return|give|pay)\b|(?:wo\s+|woh\s+)?(?:wapas|vapas)\s+(?:karega|karegi|karenge|dega|degi|denge)\b))/gi,
    " "
  );
  for (const clause of splitClauses(joined)) {
    const amt = paiseOf(extractAmount(clause));
    // "…and I need to pay within 3 days" / "3 din mein wapas dena hai": a clause with no amount that
    // only says when to pay gives its date to the udhaar or bill just before it in this sentence.
    // ("3 days" is a time, not ₹3.)
    const amtOutsideSpan = paiseOf(extractAmount(clause.replace(TIME_SPAN_NUM_RE, " ")));
    if (amtOutsideSpan === null && WHEN_TO_PAY_RE.test(clause) && !detectBillSetup(clause, todayISO)) {
      const when = detectDueDate(clause, todayISO);
      const prev = actions[actions.length - 1];
      if (when && prev && (prev.kind === "udhaar" || prev.kind === "bill") && !prev.dueDate) {
        prev.dueDate = when;
        continue;
      }
    }
    // A bill inside a longer sentence ("earned 1200, petrol 200, rent 3000 is due on the 5th").
    const clauseBill = detectBillSetup(clause, todayISO);
    if (clauseBill) {
      const billAmt = paiseOf(clauseBill.amountRupees);
      actions.push({ kind: "bill", id: newId(), title: clauseBill.title, amountPaise: billAmt, dueDate: clauseBill.dueDate, repeat: clauseBill.repeat, billKind: clauseBill.kind, heard: clause });
      if (billAmt) usedAmounts.push(billAmt);
      continue;
    }
    if (I_OWE_RE.test(clause)) {
      actions.push({ kind: "udhaar", id: newId(), direction: "you_owe", person: readOweCounterparty(clause, true), amountPaise: amt, dueDate: null, heard: clause, method: readCashOrBank(clause) });
      if (amt) usedAmounts.push(amt);
      continue;
    }
    if (OWES_ME_RE.test(clause)) {
      actions.push({ kind: "udhaar", id: newId(), direction: "they_owe", person: readOweCounterparty(clause, false), amountPaise: amt, dueDate: null, heard: clause, method: readCashOrBank(clause) });
      if (amt) usedAmounts.push(amt);
      continue;
    }
    const mv = classifyMoneyMovementClause(clause);
    if (mv && mv.kind !== "transfer") {
      const subject = /^\s*([A-Za-z][A-Za-z'-]+)\s+(?:has\s+)?(?:paid|gave|returned|sent|repaid)\b/i.exec(clause)?.[1] ?? null;
      const person =
        mv.counterparty && !mv.counterparty.startsWith("your ")
          ? mv.counterparty
          : mv.counterparty
            ? readPersonName(mv.counterparty.replace(/^your\s+/, ""))
            : subject && !NAME_STOP.has(subject.toLowerCase())
              ? titleCase(subject)
              : givenTo(clause) ?? hinglishPerson(clause);
      if (mv.kind === "lent" || mv.kind === "borrowed" || mv.kind === "debt_unclear") {
        const unclearDir = mv.kind === "debt_unclear" ? (GAVE_RE.test(clause) && !TOOK_RE.test(clause) ? "they_owe" : TOOK_RE.test(clause) && !GAVE_RE.test(clause) ? "you_owe" : null) : null;
        actions.push({
          kind: "udhaar",
          id: newId(),
          direction: mv.kind === "lent" ? "they_owe" : mv.kind === "borrowed" ? "you_owe" : unclearDir,
          person,
          amountPaise: amt,
          dueDate: detectDueDate(clause, todayISO),
          heard: clause,
          method: readCashOrBank(clause),
        });
      } else {
        actions.push({ kind: "repay", id: newId(), direction: mv.kind === "repaid_to_me" ? "repayment_in" : "repayment_out", person, amountPaise: amt, heard: clause, method: readCashOrBank(clause) });
      }
      if (amt) usedAmounts.push(amt);
      continue;
    }
    // Money still to come: "Swiggy will pay me 3000 on Friday", "3000 payout coming", "2000 milega".
    if (PAYOUT_RE.test(clause) && !/\bback\b|wapas|वापस/i.test(clause)) {
      const src =
        /^\s*([A-Za-z][A-Za-z'-]+)\s+(?:will|is going to|has to|should)\s+(?:pay|give|send)/i.exec(clause)?.[1] ??
        /\bfrom\s+([A-Za-z][A-Za-z'-]+)/i.exec(clause)?.[1] ??
        null;
      const source = src && !NAME_STOP.has(src.toLowerCase()) && !/^(i|my|the|a)$/i.test(src) ? titleCase(src) : "";
      actions.push({ kind: "payout", id: newId(), amountPaise: amt, source, expectedDate: readDateReply(clause, todayISO), heard: clause });
      if (amt) usedAmounts.push(amt);
      continue;
    }
    // A count of what is in hand: "I have 800 cash and 2000 in bank".
    const cash = readCashCount(clause);
    if (cash) {
      actions.push({ kind: "cash", id: newId(), cashPaise: cash.cash, bankPaise: cash.bank, notMinePaise: 0, heard: clause });
      for (const v of [cash.cash, cash.bank]) if (v) usedAmounts.push(v);
      continue;
    }
    // A plan to save ("I want to save 400 by month end", "save 400 for shoes by month end") is a new
    // goal; it is never recorded as money already saved.
    const done = SAVE_DONE_RE.test(clause);
    const datedPlan = SAVING_RE.test(clause) && !done && BY_WHEN_RE.test(clause) && detectDueDate(clause, todayISO) !== null;
    if (!done && (SAVE_PLAN_RE.test(clause) || datedPlan)) {
      actions.push({ kind: "wish", id: newId(), title: readWishTitle(clause), targetPaise: amt, targetDate: detectDueDate(clause, todayISO), heard: clause });
      if (amt) usedAmounts.push(amt);
      continue;
    }
    if (WISH_NEW_RE.test(clause) && !/\b(saved|bachaya|bachaye)\b/i.test(clause)) {
      actions.push({ kind: "wish", id: newId(), title: readWishTitle(clause), targetPaise: amt, targetDate: detectDueDate(clause, todayISO), heard: clause });
      if (amt) usedAmounts.push(amt);
      continue;
    }
    if (SAVING_RE.test(clause)) {
      actions.push({
        kind: "saving",
        id: newId(),
        amountPaise: amt,
        goalId: ctx.activeGoalId,
        goalTitle: ctx.activeGoalTitle,
        newGoalTargetPaise: null,
        heard: clause,
        ...(done ? {} : { intentUnclear: true }),
      });
      if (amt) usedAmounts.push(amt);
    }
  }
  return { actions, usedAmounts };
}

/** The next missing detail, one action at a time; null when every action can be saved. */
/** An udhaar already saved, to catch the same one said twice. */
export interface SavedUdhaar {
  personName?: string;
  direction: "they_owe" | "you_owe";
  totalAmountPaise: number;
  dueDate: string | null;
  createdAt: string;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** An udhaar saved today with the same person, side and amount (so "₹50 from Uday" said again is asked about). */
export function findSameUdhaarToday(
  a: Extract<VoiceAction, { kind: "udhaar" }>,
  saved: SavedUdhaar[],
  todayISO: string
): SavedUdhaar | null {
  if (!a.direction || !a.person || !a.amountPaise) return null;
  return (
    saved.find((d) => {
      if (!d.personName || d.direction !== a.direction || d.totalAmountPaise !== a.amountPaise) return false;
      if (!sameName(d.personName, a.person!)) return false;
      const t = new Date(d.createdAt);
      if (Number.isNaN(t.getTime())) return false;
      const local = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
      return local === todayISO;
    }) ?? null
  );
}

export function nextActionAsk(actions: VoiceAction[], saved: SavedUdhaar[] = [], todayISO = ""): ActionAsk | null {
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    const open = (f: ActionField) => !(a.skipped ?? []).includes(f);
    switch (a.kind) {
      case "udhaar":
        if (a.again === "same") break;
        if (!a.direction) return { index: i, field: "direction" };
        if (!a.person) return { index: i, field: "person" };
        if (!a.amountPaise) return { index: i, field: "amount" };
        if (!a.again && todayISO && findSameUdhaarToday(a, saved, todayISO)) return { index: i, field: "udhaarAgain" };
        if (!a.method && open("udhaarMethod")) return { index: i, field: "udhaarMethod" };
        if (!a.dueDate && open("payBackDate")) return { index: i, field: "payBackDate" };
        break;
      case "repay":
        if (!a.person) return { index: i, field: "person" };
        if (!a.amountPaise) return { index: i, field: "amount" };
        if (!a.method && open("udhaarMethod")) return { index: i, field: "udhaarMethod" };
        break;
      case "saving":
        if (a.intentUnclear) return { index: i, field: "saveIntent" };
        if (!a.amountPaise) return { index: i, field: "amount" };
        if (!a.goalId && !a.goalTitle) return { index: i, field: "goalTitle" };
        if (!a.goalId && !a.newGoalTargetPaise) return { index: i, field: "goalTarget" };
        break;
      case "wish":
        if (!a.title) return { index: i, field: "wishTitle" };
        if (!a.targetPaise) return { index: i, field: "amount" };
        if (!a.targetDate && open("wishDate")) return { index: i, field: "wishDate" };
        break;
      case "bill":
        if (!a.amountPaise) return { index: i, field: "amount" };
        if (!a.dueDate) return { index: i, field: "dueDate" };
        if (!a.repeat && open("repeat")) return { index: i, field: "repeat" };
        break;
      case "payout":
        if (!a.amountPaise) return { index: i, field: "amount" };
        if (!a.source && open("source")) return { index: i, field: "source" };
        if (!a.expectedDate && open("expectedDate")) return { index: i, field: "expectedDate" };
        break;
      case "cash":
        if (a.cashPaise === null && a.bankPaise === null) return { index: i, field: "amount" };
        break;
      case "transfer":
        if (!a.amountPaise) return { index: i, field: "amount" };
        if (!a.from || !a.to) return { index: i, field: "transferDirection" };
        break;
      case "loan":
        if (!a.lenderName) return { index: i, field: "lender" };
        if (!a.kishtCount) return { index: i, field: "kishtCount" };
        // Flat or reducing matters only when the kisht has to be worked out from the rate.
        if (!a.kishtPaise && a.principalPaise && a.rateBp !== null && !a.rateType) return { index: i, field: "rateType" };
        if (!loanKishtPaise(a)) return { index: i, field: "kisht" };
        if (!a.nextDue) return { index: i, field: "nextKisht" };
        break;
      case "split":
        if (!a.amountPaise) return { index: i, field: "amount" };
        if (a.people.length === 0) return { index: i, field: "splitPeople" };
        if (!a.payer) return { index: i, field: "splitPayer" };
        break;
    }
  }
  return null;
}

function fmt(p: number | null): string {
  if (!p) return "";
  const r = p / 100;
  return `₹${r.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/** Lower-case a title for the middle of a sentence, keeping short forms like "EMI". */
function low(t: string): string {
  return /^[A-Z]{2,}\b/.test(t) ? t : t.toLowerCase();
}

/** "Phone" → "the phone", "School fees" → "school fees"; nothing → "it". */
function thing(title: string | null): string {
  if (!title) return "it";
  const t = title.toLowerCase();
  return /^(my|a|an|the)\b/.test(t) || / fees?$|s$/.test(t) ? t : `the ${t}`;
}

/** Plain English question for one missing detail. */
export function actionQuestion(a: VoiceAction, field: ActionField, lang = "en"): string {
  const local = localActionQuestion(lang, a, field);
  if (local) return local;
  const amt = "amountPaise" in a ? fmt(a.amountPaise) : "";
  switch (field) {
    case "splitPeople":
      return `Who did you split ${amt || "it"} with? Say their names.`;
    case "splitPayer":
      return `Who paid the ${amt || "bill"}: you, or someone else?`;
    case "direction":
      return `${amt ? `${amt}: ` : ""}did you give it, or take it?`;
    case "udhaarAgain":
      return a.kind === "udhaar" && a.direction === "they_owe"
        ? `You already saved that you gave ${a.person ?? "them"} ${amt || "this"} today. Is this another one?`
        : `You already saved ${amt || "this"} from ${a.kind === "udhaar" && a.person ? a.person : "them"} today. Is this another udhaar?`;
    case "udhaarMethod":
      if (a.kind === "repay" && a.direction === "repayment_out") return `Did you pay ${a.person ?? "them"} back ${amt ? `${amt} ` : ""}in cash, or from your bank / UPI?`;
      if (a.kind === "repay") return `Did ${a.person ?? "they"} pay you back ${amt ? `${amt} ` : ""}in cash, or to your bank / UPI?`;
      if (a.kind === "udhaar" && a.direction === "they_owe") return `Did you give ${amt || "it"} in cash, or from your bank / UPI?`;
      return `Did ${a.kind === "udhaar" && a.person ? a.person : "they"} give you ${amt || "it"} in cash, or to your bank / UPI?`;
    case "person":
      if (a.kind === "udhaar") return a.direction === "they_owe" ? `Who did you give ${amt || "the money"} to?` : `Who gave you ${amt || "the money"}?`;
      if (a.kind === "repay") return a.direction === "repayment_in" ? `Who paid you back${amt ? ` ${amt}` : ""}?` : `Who did you pay back${amt ? ` ${amt}` : ""}?`;
      return "Who was it?";
    case "amount":
      if (a.kind === "bill") return `How much is the ${low(a.title)}${/bill|emi|fee|recharge|rent|insurance|cylinder|chit/i.test(a.title) ? "" : " bill"}?`;
      if (a.kind === "wish") return `How much does ${thing(a.title)} cost?`;
      if (a.kind === "saving") return "How much did you save?";
      if (a.kind === "cash") return "How much cash do you have now?";
      if (a.kind === "udhaar") return a.direction === "they_owe" ? `How much did you give ${a.person ?? "them"}?` : `How much did ${a.person ?? "they"} give you?`;
      if (a.kind === "repay") return a.direction === "repayment_in" ? `How much did ${a.person ?? "they"} pay you back?` : `How much did you pay ${a.person ?? "them"} back?`;
      if (a.kind === "payout") return "How much money is coming?";
      if (a.kind === "transfer") return "How much did you move?";
      return "How much money?";
    case "goalTitle":
      return `What are you saving ${amt || "it"} for?`;
    case "goalTarget":
      return a.kind === "saving" ? `How much do you need for ${thing(a.goalTitle)} in total?` : "How much do you need?";
    case "wishTitle":
      return "What do you want to save for?";
    case "dueDate":
      return a.kind === "bill" ? `When is the ${low(a.title)} due?` : "When?";
    case "wishDate":
      return a.kind === "wish" ? `By when do you want ${thing(a.title)}?` : "By when?";
    case "repeat":
      return a.kind === "bill" ? `Does the ${low(a.title)} come every month?` : "Does it repeat?";
    case "payBackDate":
      if (a.kind === "udhaar" && a.direction === "they_owe") return `When will ${a.person ?? "they"} pay you back?`;
      if (a.kind === "udhaar") return `When will you pay ${a.person ?? "them"} back?`;
      return "When?";
    case "source":
      return `Who will pay you${amt ? ` ${amt}` : ""}?`;
    case "expectedDate":
      return `When will the money come?`;
    case "lender":
      return `Who gave you the ${a.kind === "loan" && a.title !== "Loan" ? `${low(a.title)} loan` : "loan"}? (Bajaj, SBI, a loan app…)`;
    case "kishtCount":
      return "How many kisht are left?";
    case "kisht":
      return "How much is each kisht?";
    case "nextKisht":
      return "When is the next kisht?";
    case "rateType":
      return "Is the rate flat or reducing? Dealers usually say flat, banks reducing.";
    case "saveIntent":
      return `${amt ? `${amt}: ` : ""}did you already put it aside, or do you want to save it?`;
    case "transferDirection":
      return `${amt ? `${amt}: ` : ""}did it go from bank to cash (like an ATM), or from cash into the bank?`;
  }
}

/** Fields answered by typing (a box under the question), as well as by voice. */
export function actionTakesText(field: ActionField): boolean {
  return field !== "direction" && field !== "repeat" && field !== "rateType" && field !== "saveIntent" && field !== "transferDirection" && field !== "udhaarMethod" && field !== "udhaarAgain";
}

/** Ready-made tap answers for a question, when there are only a few sensible ones. */
export function actionQuickAnswers(field: ActionField): Array<{ label: string; value: string }> {
  if (field === "direction") return [{ label: "I gave", value: "gave" }, { label: "I took", value: "took" }];
  if (field === "transferDirection") return [{ label: "Bank → cash", value: "from bank to cash" }, { label: "Cash → bank", value: "from cash to bank" }];
  if (field === "splitPayer") return [{ label: "I paid", value: "me" }];
  if (field === "udhaarAgain") return [{ label: "Yes, a new one", value: "new" }, { label: "No, the same one", value: "same" }];
  if (field === "udhaarMethod")
    return [{ label: "Cash", value: "cash" }, { label: "Bank / UPI", value: "bank" }, { label: "Not sure", value: "skip" }];
  if (field === "saveIntent") return [{ label: "Already saved", value: "already saved" }, { label: "Want to save", value: "want to save" }];
  if (field === "dueDate" || field === "expectedDate")
    return [{ label: "Today", value: "today" }, { label: "Tomorrow", value: "tomorrow" }, { label: "Next week", value: "next week" }];
  if (field === "wishDate") return [{ label: "In 1 month", value: "in 1 month" }, { label: "In 3 months", value: "in 3 months" }, { label: "No date", value: "no date" }];
  if (field === "payBackDate") return [{ label: "In 1 week", value: "in 1 week" }, { label: "In 1 month", value: "in 1 month" }, { label: "No date", value: "no date" }];
  if (field === "repeat") return [{ label: "Every month", value: "every month" }, { label: "Only once", value: "only once" }];
  if (field === "source") return [{ label: "Don't know", value: "skip" }];
  if (field === "rateType") return [{ label: "Flat", value: "flat" }, { label: "Reducing", value: "reducing" }];
  if (field === "nextKisht")
    return [{ label: "In 1 week", value: "in 1 week" }, { label: "In 1 month", value: "in 1 month" }];
  if (field === "kishtCount") return [{ label: "12", value: "12" }, { label: "24", value: "24" }, { label: "36", value: "36" }];
  return [];
}


function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function addMonthsISO(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}

const WORD_NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };

/** A date from a short reply: "today", "15th", "on friday", "in 2 weeks", "3 months", "month end". */
export function readDateReply(raw: string, todayISO: string): string | null {
  const text = normalizeDateWords(raw);
  const lower = text.toLowerCase();
  if (/\bday after tomorrow\b|परसों/.test(lower)) return addDaysISO(todayISO, 2);
  if (/\btoday\b|आज/.test(lower)) return todayISO;
  if (/\btomorrow\b|कल/.test(lower)) return addDaysISO(todayISO, 1);
  const span = /\b(?:in|after)?\s*(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(day|week|month|year)s?\b/.exec(lower);
  if (span) {
    const n = /^\d/.test(span[1]) ? Number(span[1]) : WORD_NUM[span[1]] ?? 0;
    if (n > 0) {
      if (span[2] === "day") return addDaysISO(todayISO, n);
      if (span[2] === "week") return addDaysISO(todayISO, n * 7);
      if (span[2] === "month") return addMonthsISO(todayISO, n);
      return addMonthsISO(todayISO, n * 12);
    }
  }
  if (/\bnext\s+week\b|अगले\s+हफ्ते/.test(lower)) return addDaysISO(todayISO, 7);
  if (/\bnext\s+month\b/.test(lower)) return addMonthsISO(todayISO, 1);
  if (/\bnext\s+year\b/.test(lower)) return addMonthsISO(todayISO, 12);
  return detectDueDate(text, todayISO) ?? detectDueDate(`on ${text.replace(/^\s*(on|by)\s+/i, "")}`, todayISO);
}

const SKIP_RE =
  /^\s*(no|nope|none|no date|any ?time|later|nahi|nahin|only once|once|one time|just once|not every month|no it doesn'?t)\b|\b(skip|not sure|don'?t know|dont know|no idea|pata nahi|koi date nahi|no date)\b/i;

/** True when a reply to an optional question means "no date" / "only once" / "don't know". */
const SKIP_INDIC_RE = /पता नहीं|मालूम नहीं|कोई तारीख नहीं|नहीं|बस एक बार|एक बार|ಗೊತ್ತಿಲ್ಲ|ಇಲ್ಲ|ಬೇಡ|ಒಂದೇ ಸಲ|ಒಂದು ಸಲ|தெரியாது|இல்லை|வேண்டாம்|ஒரு முறை|తెలియదు|లేదు|వద్దు|ఒక్కసారే|ఒక్కసారి/u;

export function isSkipReply(text: string): boolean {
  return SKIP_RE.test(text.trim()) || SKIP_INDIC_RE.test(text);
}

/**
 * Fills one missing detail from a reply. Returns null when the reply does not answer the question,
 * so the question is asked again (never guessed).
 */
export function applyActionAnswer(a: VoiceAction, field: ActionField, reply: string, todayISO: string): VoiceAction | null {
  const text = reply.trim();
  if (!text) return null;
  // "Not every month" / "only once" first, so it is never read as "every month".
  if (field === "repeat" && (/\b(not every|only once|just once|one time|once|ek baar)\b/i.test(text) || /एक बार|ಒಂದೇ ಸಲ|ಒಂದು ಸಲ|ஒரு முறை|ఒక్కసారి|ఒక్కసారే/u.test(text))) {
    return { ...a, skipped: [...(a.skipped ?? []), field] } as VoiceAction;
  }
  const filled = fillField(a, field, text, todayISO);
  if (filled) return filled;
  if (OPTIONAL_FIELDS.includes(field) && isSkipReply(text)) {
    return { ...a, skipped: [...(a.skipped ?? []), field] } as VoiceAction;
  }
  return null;
}

function fillField(a: VoiceAction, field: ActionField, text: string, todayISO: string): VoiceAction | null {
  switch (field) {
    case "splitPeople": {
      if (a.kind !== "split") return null;
      const people = readNameList(text.replace(/^\s*(?:with|between|among)\s+/i, ""));
      if (people.length === 0) return null;
      const all = [...new Set([...people, ...(a.payer && a.payer !== "me" ? [a.payer] : [])])];
      return { ...a, people: all };
    }
    case "splitPayer": {
      if (a.kind !== "split") return null;
      if (/^\s*(me|i|i did|i paid|myself|main|maine|mai|naanu|nanu|nenu|naan)\b/i.test(text) || /मैंने|मैं|ನಾನು|నేను|நான்/u.test(text)) return { ...a, payer: "me" };
      const name = readNameList(text.replace(/\b(paid|did|ne|diya)\b/gi, ""))[0];
      if (!name) return null;
      return { ...a, payer: name, people: a.people.includes(name) ? a.people : [...a.people, name] };
    }
    case "transferDirection": {
      if (a.kind !== "transfer") return null;
      const dir = readTransferDirection(text);
      return dir ? { ...a, from: dir.from, to: dir.to } : null;
    }
    case "saveIntent": {
      if (a.kind !== "saving") return null;
      const plan =
        SAVE_PLAN_RE.test(text) ||
        /\b(want|plan|goal|later|not yet|future|aage|baad mein)\b|chahta|chahti|बाद में|आगे|चाहता|चाहती|ಮುಂದೆ|இனிமேல்|ఇకపై/iu.test(text);
      const saved =
        /\b(already|saved|done|kept|put|pehle se|rakh diye)\b|bachaya|बचाया|बचाए|रख दिए|पहले से|ಈಗಾಗಲೇ|ಉಳಿಸಿದ್ದೇನೆ|ஏற்கனவே|சேமித்தேன்|ఇప్పటికే|దాచాను/iu.test(text);
      if (plan === saved) return null;
      if (saved) return { ...a, intentUnclear: false };
      return { kind: "wish", id: a.id, title: a.goalTitle, targetPaise: a.amountPaise, targetDate: detectDueDate(a.heard, todayISO), heard: a.heard };
    }
    case "udhaarAgain": {
      if (a.kind !== "udhaar") return null;
      const same = /\b(no|nahi|nahin|same|wahi|vahi|that one|already|pehle wala|illa|ledu|illai)\b|नहीं|वही|पहले वाला|ಇಲ್ಲ|அதே|இல்லை|అదే|లేదు/iu.test(text);
      const fresh = /\b(yes|haan|han|new|another|again|one more|naya|nayi|ek aur|aur ek|dobara|houdu|aama|avunu)\b|हाँ|हां|नया|नई|एक और|दोबारा|ಹೌದು|ಹೊಸ|ஆமாம்|புதிய|అవును|కొత్త/iu.test(text);
      if (same === fresh) return null;
      return { ...a, again: fresh ? "new" : "same" };
    }
    case "udhaarMethod": {
      if (a.kind !== "udhaar" && a.kind !== "repay") return null;
      const m = readCashOrBank(text);
      return m ? { ...a, method: m } : null;
    }
    case "direction": {
      if (a.kind !== "udhaar") return null;
      const gave = GAVE_RE.test(text);
      const took = TOOK_RE.test(text);
      if (gave === took) return null;
      return { ...a, direction: gave ? "they_owe" : "you_owe" };
    }
    case "person": {
      if (a.kind !== "udhaar" && a.kind !== "repay") return null;
      const name = readPersonName(text);
      return name ? { ...a, person: name } : null;
    }
    case "amount": {
      // "9th of December" answers "when", never "how much".
      if (looksLikeDate(text) && !/₹|\brs\b|rupee|रुपय|रुपए|ರೂಪಾಯಿ|ரூபாய்|రూపాయ/i.test(text)) return null;
      const p = paiseOf(extractAmount(wordsToDigits(text)));
      if (!p) return null;
      if (a.kind === "wish") return { ...a, targetPaise: p };
      if (a.kind === "cash") return { ...a, cashPaise: p };
      if ("amountPaise" in a) return { ...a, amountPaise: p } as VoiceAction;
      return null;
    }
    case "goalTitle": {
      if (a.kind !== "saving") return null;
      const t = text.replace(/^(for|a|an|my)\s+/i, "").replace(/[.!?]+$/, "").trim().slice(0, 40);
      return t ? { ...a, goalTitle: t.charAt(0).toUpperCase() + t.slice(1) } : null;
    }
    case "goalTarget": {
      if (a.kind !== "saving") return null;
      if (looksLikeDate(text) && !/₹|\brs\b|rupee/i.test(text)) return null;
      const p = paiseOf(extractAmount(wordsToDigits(text)));
      return p ? { ...a, newGoalTargetPaise: p } : null;
    }
    case "wishTitle": {
      if (a.kind !== "wish") return null;
      const t = text.replace(/^(for|a|an|my|to buy)\s+/i, "").replace(/[.!?]+$/, "").trim().slice(0, 40);
      return t ? { ...a, title: t.charAt(0).toUpperCase() + t.slice(1) } : null;
    }
    case "dueDate": {
      if (a.kind !== "bill") return null;
      const date = readDateReply(text, todayISO);
      return date ? { ...a, dueDate: date } : null;
    }
    case "wishDate": {
      if (a.kind !== "wish") return null;
      const date = readDateReply(text, todayISO);
      return date ? { ...a, targetDate: date } : null;
    }
    case "payBackDate": {
      if (a.kind !== "udhaar") return null;
      const date = readDateReply(text, todayISO);
      return date ? { ...a, dueDate: date } : null;
    }
    case "expectedDate": {
      if (a.kind !== "payout") return null;
      const date = readDateReply(text, todayISO);
      return date ? { ...a, expectedDate: date } : null;
    }
    case "repeat": {
      if (a.kind !== "bill") return null;
      if (
        /\b(yes|yeah|haan|han|ha|every month|monthly|each month|har mahine|har mahina)\b/i.test(text) ||
        /हाँ|हां|हर महीने|ಹೌದು|ಪ್ರತಿ ತಿಂಗಳು|ತಿಂಗಳಿಗೊಮ್ಮೆ|ஆமாம்|ஆம்|ஒவ்வொரு மாதமும்|மாதா மாதம்|అవును|ప్రతి నెల/u.test(text)
      )
        return { ...a, repeat: { unit: "month", every: 1 } };
      if (/\b(every week|weekly|har hafte)\b/i.test(text)) return { ...a, repeat: { unit: "week", every: 1 } };
      return null;
    }
    case "lender": {
      if (a.kind !== "loan" || isSkipReply(text)) return null;
      const t = text
        .replace(/^(from|it is|it's|by|the)\s+/i, "")
        .replace(/\s+(se|से|ne|ने)\s*(li|liya|lia|लिया|ली)?\s*$/i, "")
        .replace(/[.!?]+$/, "")
        .trim()
        .slice(0, 80);
      if (!t || /^\d+$/.test(t)) return null;
      return { ...a, lenderName: /^[a-z]/.test(t) ? t.charAt(0).toUpperCase() + t.slice(1) : t };
    }
    case "kishtCount": {
      if (a.kind !== "loan") return null;
      const v = normalizeDigits(wordsToDigits(text));
      const yrs = /(\d+(?:\.\d+)?)\s*(years?|yrs?|saal|sal|varsh|साल|वर्ष)/i.exec(v);
      const n = yrs ? Math.round(Number(yrs[1]) * 12) : Number(/(\d{1,3})/.exec(v)?.[1] ?? NaN);
      return Number.isInteger(n) && n >= 1 && n <= 120 ? { ...a, kishtCount: n } : null;
    }
    case "kisht": {
      if (a.kind !== "loan") return null;
      if (looksLikeDate(text) && !/₹|\brs\b|rupee|रुपय|रुपए/i.test(text)) return null;
      const p = paiseOf(extractAmount(wordsToDigits(text)));
      return p && p <= 100_000_000 ? { ...a, kishtPaise: p } : null;
    }
    case "nextKisht": {
      if (a.kind !== "loan") return null;
      const date = readDateReply(text, todayISO);
      return date ? { ...a, nextDue: date } : null;
    }
    case "rateType": {
      if (a.kind !== "loan") return null;
      if (/\bflat\b|फ्लैट|ಫ್ಲಾಟ್|பிளாட்|ఫ్లాట్/i.test(text)) return { ...a, rateType: "flat" };
      if (/\b(reducing|diminishing|bank)\b|रिड्यूसिंग|घटता|ಬ್ಯಾಂಕ್|வங்கி|బ్యాంక్/i.test(text)) return { ...a, rateType: "reducing" };
      return null;
    }
    case "source": {
      if (a.kind !== "payout" || isSkipReply(text)) return null;
      const t = text.replace(/^(from|it is|it's|by)\s+/i, "").replace(/[.!?]+$/, "").trim().slice(0, 40);
      return t ? { ...a, source: t.charAt(0).toUpperCase() + t.slice(1) } : null;
    }
  }
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-15" → "15 Dec" (year only when it is not this year's). */
function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const sameYear = y === new Date().getFullYear();
  return `${d} ${MONTH_SHORT[m - 1]}${sameYear ? "" : ` ${y}`}`;
}

/** One line for the sheet row: what will be saved. */
export function describeAction(a: VoiceAction): { title: string; detail: string; amountPaise: number | null; tone: "in" | "out" | "neutral" } {
  switch (a.kind) {
    case "split": {
      const n = a.people.length + 1;
      const share = a.amountPaise ? Math.floor(a.amountPaise / n) : null;
      return {
        title: `${a.title} · split ${n} ways`,
        detail:
          (a.people.length ? `With ${a.people.join(", ")}` : "With who?") +
          (a.payer === "me" ? " · you paid" : a.payer ? ` · ${a.payer} paid` : " · who paid?") +
          (share ? ` · your share ${fmt(share)}` : ""),
        amountPaise: a.amountPaise,
        tone: a.payer === "me" ? "out" : "neutral",
      };
    }
    case "udhaar":
      return {
        title: a.person ?? "Someone",
        detail:
          (a.direction === "they_owe" ? "Udhaar · they owe you" : a.direction === "you_owe" ? "Udhaar · you owe them" : "Udhaar · gave or took?") +
          (a.method ? ` · ${a.method === "cash" ? "cash" : "bank"}` : "") +
          (a.dueDate ? ` · back by ${shortDate(a.dueDate)}` : ""),
        amountPaise: a.amountPaise,
        tone: a.direction === "they_owe" ? "in" : a.direction === "you_owe" ? "out" : "neutral",
      };
    case "repay":
      return {
        title: a.person ?? "Someone",
        detail: (a.direction === "repayment_in" ? "Paid you back" : "You paid back") + (a.method ? ` · ${a.method}` : ""),
        amountPaise: a.amountPaise,
        tone: a.direction === "repayment_in" ? "in" : "out",
      };
    case "saving":
      return { title: a.goalTitle ?? "Wish", detail: a.goalId ? "Saved into your wish" : "New wish + saved", amountPaise: a.amountPaise, tone: "neutral" };
    case "wish":
      return { title: a.title ?? "New wish", detail: a.targetDate ? `New wish · by ${shortDate(a.targetDate)}` : "New wish", amountPaise: a.targetPaise, tone: "neutral" };
    case "bill": {
      const every = a.repeat ? (a.repeat.unit === "month" ? (a.repeat.every === 1 ? " · every month" : ` · every ${a.repeat.every} months`) : a.repeat.every === 1 ? " · every week" : ` · every ${a.repeat.every} weeks`) : "";
      return { title: a.title, detail: (a.dueDate ? `Bill · due ${shortDate(a.dueDate)}` : "Bill · date not set") + every, amountPaise: a.amountPaise, tone: "out" };
    }
    case "payout":
      return { title: a.source || "Coming money", detail: a.expectedDate ? `Coming money · ${shortDate(a.expectedDate)}` : "Coming money", amountPaise: a.amountPaise, tone: "in" };
    case "loan": {
      const k = loanKishtPaise(a);
      const about = !a.kishtPaise && k ? "about " : "";
      const parts = [
        a.lenderName ? `Loan · ${a.lenderName}` : "Loan",
        a.kishtCount && k ? `${a.kishtCount} kisht of ${about}${fmt(k)}` : a.kishtCount ? `${a.kishtCount} kisht` : "",
        a.nextDue ? `from ${shortDate(a.nextDue)}` : "",
        a.principalPaise && k && a.kishtCount && k * a.kishtCount > a.principalPaise
          ? `${fmt(k * a.kishtCount - a.principalPaise)} interest`
          : "",
      ].filter(Boolean);
      return { title: a.title, detail: parts.join(" · "), amountPaise: k && a.kishtCount ? k * a.kishtCount : null, tone: "out" };
    }
    case "transfer":
      return {
        title: a.from === "cash" ? "Cash put in bank" : a.from === "bank" ? "Cash taken out" : "Money moved",
        detail: `${a.from && a.to ? `${a.from === "cash" ? "Cash" : "Bank / UPI"} → ${a.to === "cash" ? "cash" : "bank / UPI"}` : "Between your cash and bank"} · not income or spending`,
        amountPaise: a.amountPaise,
        tone: "neutral",
      };
    case "cash":
      return {
        title: "Cash count",
        detail: `Cash ${fmt(a.cashPaise) || "—"} · Bank ${fmt(a.bankPaise) || "—"}`,
        amountPaise: (a.cashPaise ?? 0) + (a.bankPaise ?? 0),
        tone: "neutral",
      };
  }
}
