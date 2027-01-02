// Follow-up questions for spoken entries before the "Is this right?" sheet asks to save.
// The person answers each missing detail (what it was for, home or work). Nothing is guessed for them.
import { wordsToDigits } from "./spokenNumbers";
import { resolveClarificationReply } from "../ai/sessionContext";
import { todayLocalISO } from "../data/dates";
import type { ExpenseType, InflowCategory, PaymentMethod } from "../types/contracts";
import { fundsShortFor, type FundsAction, type FundsAnswer, type KnownMoney } from "./fundsCheck";

export type BatchField = "category" | "expenseType" | "bill" | "inflowCategory" | "paymentMethod" | "funds";
export type BatchAsk = { index: number; field: BatchField };

/** The candidate fields these rules read (a voice candidate has more). */
export interface FollowUpCandidate {
  type?: string | null;
  amountPaise?: number | null;
  amount_paise?: number | null;
  category?: string | null;
  description?: string | null;
  ownership?: string | null;
  expenseType?: string | null;
  expense_type?: string | null;
  paymentMethod?: string | null;
  payment_method?: string | null;
  inflowCategory?: string | null;
  inflow_category?: string | null;
  billMatch?: { id: string; title: string } | null;
  billConfirmed?: boolean;
  /** Answer to "Flova counts only ₹X: where did the rest come from?" */
  fundsAnswer?: FundsAnswer;
}

// Words that never say what money was for ("I spent 1000 rupees today" in each language).
const FILLER_WORDS = new Set(
  (
    "yes yeah ok okay haan han ha ji i me my we today yesterday spent spend spending paid pay expense expenses money entry other rupees rupee rs inr on for the a of was is " +
    "maine main mai mein aaj kal rupaye rupay rupee rupiya paise paisa kharch kharcha kharche kiye kiya kie diye diya hai tha the " +
    "हुए हुआ हुई हुये हो होगा गए गया गई गये दिए दिये दिया दी लगे लगा लगी लिए लिया ली करना करके कीजिए डाले डाला निकले निकला चले चला गवाए उड़ गए हां हाँ हा जी अच्छा ठीक मैंने मैं मेरे हमने आज कल रुपए रुपये रुपया रु पैसे पैसा खर्च खर्चा खर्चे किए किये किया की कर दिए दिये दिया है था थे हैं के का में पर " +
    // English said with Hindi chosen comes back in Hindi letters ("आई स्पेंट ट्वेंटी रुपीस").
    "आई मैं माय वी टुडे यस्टरडे स्पेंट स्पेंड स्पेंड्स स्पेंडिंग पेड पे एक्सपेंस मनी रुपीस रूपीस रुपी रूपी रुपीज़ ऑन फॉर द अ ऑफ वाज़ इज़ एंड यस येस ओके ओकै " +
    "वन टू थ्री फोर फाइव सिक्स सेवन एट नाइन टेन इलेवन ट्वेल्व ट्वेंटी थर्टी फोर्टी फिफ्टी सिक्सटी सेवेंटी एटी नाइंटी हंड्रेड हन्ड्रेड थाउजेंड थाउज़ेंड थाउसेंड " +
    "one two three four five six seven eight nine ten eleven twelve twenty thirty forty fifty sixty seventy eighty ninety hundred thousand lakh " +
    "ek do teen char paanch panch das bees tees chalis pachas sau hazaar hazar " +
    "ನಾನು ಇವತ್ತು ಇಂದು ನಿನ್ನೆ ರೂಪಾಯಿ ರೂ ಖರ್ಚು ಮಾಡಿದೆ ಮಾಡಿದ್ದೇನೆ ಮಾಡಿದೆನು ಕೊಟ್ಟೆ " +
    "నేను ఈరోజు ఈ రోజు నిన్న రూపాయలు రూపాయి ఖర్చు చేశాను పెట్టాను " +
    "நான் இன்று நேற்று ரூபாய் செலவு செய்தேன் செலவழித்தேன் " +
    "ഞാൻ ഇന്ന് ഇന്നലെ രൂപ ചെലവാക്കി ചെലവഴിച്ചു"
  ).split(/\s+/)
);

/** Same text, ignoring case, punctuation and spaces: "50 खर्च हुए" = "50खर्च हुए।". */
function squash(t: string): string {
  return t.toLowerCase().replace(/[\s₹.,!?।:;'"()\-]/gu, "");
}

/**
 * The online helper often copies the whole sentence into the note when it finds no purpose
 * ("50 खर्च हुए" → note "50 खर्च हुए"). That copy is never a purpose, whatever words it has.
 */
export function dropCopiedNote<T extends FollowUpCandidate>(c: T, said: string): T {
  const note = (c.description ?? "").trim();
  if (!note || (c.category && c.category !== "other")) return c;
  const n = squash(note);
  const whole = squash(said);
  return n && (n === whole || (whole.includes(n) && /\d/.test(wordsToDigits(note)))) ? { ...c, description: null } : c;
}

/** True for a note that says nothing about what the money was for ("spent", "रुपए खर्च किए", "1000"). */
export function isVagueNote(note: string): boolean {
  const words = wordsToDigits(note)
    .toLowerCase()
    .replace(/[₹.,!?।:;'"()\-]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !/^[\d\u0966-\u096F]+$/.test(w));
  return words.every((w) => FILLER_WORDS.has(w));
}

/** An expense with no clear purpose: ask "What did you spend it on?" instead of saving "Other". */
export function needsCategory(c: FollowUpCandidate): boolean {
  if (c.type !== "expense") return false;
  if (c.category && c.category !== "other") return false;
  const note = (c.description ?? "").trim();
  return note.length < 2 || isVagueNote(note);
}

/** The next follow-up question for a spoken list, one entry at a time; null when all are answered. */
export function nextBatchAsk(
  items: FollowUpCandidate[],
  money?: KnownMoney | null,
  actions: FundsAction[] = []
): BatchAsk | null {
  for (let i = 0; i < items.length; i++) {
    const c = items[i];
    const amt = c.amountPaise ?? c.amount_paise ?? 0;
    if (!amt || amt <= 0) continue; // only "Change" can fix a missing amount
    if (needsCategory(c)) return { index: i, field: "category" };
    const mine = !c.ownership || c.ownership === "mine";
    if (c.type === "expense" && mine && !c.expenseType && !c.expense_type) {
      return { index: i, field: "expenseType" };
    }
    // "Paid rent 3000" with an open Rent bill: ask before marking the bill paid (never decided alone).
    if (c.type === "expense" && mine && c.billMatch && c.billConfirmed === undefined) {
      return { index: i, field: "bill" };
    }
    // Money from family or a gift is not earnings: ask when it was not said.
    if (c.type === "income" && mine && !c.inflowCategory && !c.inflow_category) {
      return { index: i, field: "inflowCategory" };
    }
    // Cash or UPI/bank decides which balance moves.
    if (mine && (c.type === "income" || c.type === "expense") && !c.paymentMethod && !c.payment_method) {
      return { index: i, field: "paymentMethod" };
    }
    // More than Flova counts in that cash / bank (or in all): ask where it came from, never save it silently.
    if (fundsShortFor(items, i, money, actions)) return { index: i, field: "funds" };
  }
  return null;
}

/** How many entries still wait for "cash or UPI?" (for the "all by cash" shortcut). */
export function countMissingPaymentMethod(items: FollowUpCandidate[]): number {
  return items.filter(
    (c) =>
      (!c.ownership || c.ownership === "mine") &&
      (c.type === "income" || c.type === "expense") &&
      (c.amountPaise ?? c.amount_paise ?? 0) > 0 &&
      !c.paymentMethod &&
      !c.payment_method
  ).length;
}

const CASH_RE = /\b(cash|in hand|nakad|nakd|naqad|haath (se|mein|me))\b|नकद|नक़द|कैश|हाथ से|ಕ್ಯಾಶ್|ನಗದು|கேஷ்|ரொக்கம்|క్యాష్|నగదు/iu;
const UPI_RE = /\b(upi|gpay|g pay|google ?pay|phone ?pe|paytm|bhim|scan(ned)?|qr)\b|यूपीआई|फोनपे|गूगल पे|ಯುಪಿಐ|யுபிஐ|యూపీఐ/iu;
const BANK_RE = /\b(bank|account|card|debit|net ?banking|transfer(red)?|neft|imps)\b|बैंक|खाते|ಬ್ಯಾಂಕ್|வங்கி|బ్యాంక్/iu;

/** "cash" / "UPI" / "bank" when exactly one of them is said; null when none or more than one. */
export function readPaymentMethod(text: string): PaymentMethod | null {
  const hits: PaymentMethod[] = [];
  if (CASH_RE.test(text)) hits.push("cash");
  if (UPI_RE.test(text)) hits.push("upi");
  else if (BANK_RE.test(text)) hits.push("bank");
  return hits.length === 1 ? hits[0] : null;
}

const GIVEN_FAMILY_RE =
  /\b(papa|father|dad|daddy|mom|mother|mummy|amma|appa|parents?|family|brother|sister|bhai|didi|uncle|aunty|ghar se|from home|abba|ammi)\b|पापा|पिताजी|माँ|मां|मम्मी|घर से|भाई|ಅಪ್ಪ|ಅಮ್ಮ|அப்பா|அம்மா|నాన్న|అమ్మ/iu;
const POCKET_RE = /\bpocket ?money\b|जेब खर्च|पॉकेट मनी/iu;
const GIFT_RE = /\b(gift|gifted|shagun|birthday money)\b|तोहफा|गिफ्ट|शगुन/iu;
const EARNED_RE =
  /\b(earned|earn|earning|kamaya|kamaye|kamai|salary|wage|wages|payout|tips?|incentive|delivery|deliveries|orders?|trips?|rides?|client|customer|sold|sale|work|job|shift|mazdoori)\b|कमाए|कमाया|कमाई|तनख्वाह|मजदूरी|ಸಂಪಾದನೆ|ಸಂಪಾದಿಸಿದೆ|சம்பாதித்தேன்|சம்பளம்|సంపాదించాను|జీతం/iu;

/** Where money came from, only when it is said: earned, or given (family, pocket money, gift). */
export function readInflowSource(text: string): InflowCategory | null {
  if (POCKET_RE.test(text)) return "pocket_money";
  if (GIFT_RE.test(text)) return "gift";
  const family = GIVEN_FAMILY_RE.test(text);
  const earned = EARNED_RE.test(text);
  if (family && !earned) return "family_support";
  if (earned && !family) return "earned";
  return null;
}

/** A reply to "did you earn it, or did someone give it?". */
export function readInflowReply(reply: string): InflowCategory | null {
  const t = reply.trim();
  const direct = readInflowSource(t);
  if (direct) return direct;
  if (/\b(given|gave|someone|got it from|mila|diya|diye)\b|दिए|दिया|मिला|ಕೊಟ್ಟರು|கொடுத்தார்கள்|ఇచ్చారు/iu.test(t)) return "family_support";
  if (/\b(i earned|myself|mine|my work|me)\b|खुद|ನಾನೇ|நானே|నేనే/iu.test(t)) return "earned";
  return null;
}

/**
 * Fills cash / UPI / bank and the income source from the words, only where they are certain:
 * a single entry and a single method named. With several entries one sentence can mix methods
 * ("200 cash for food and 300 UPI for travel"), so those wait for the server's per-entry reading
 * or the follow-up question.
 */
export function fillStatedDetails<T extends FollowUpCandidate>(items: T[], transcript: string): T[] {
  if (items.length !== 1) return items;
  const c = items[0];
  const method = c.paymentMethod ?? c.payment_method ?? readPaymentMethod(transcript);
  const source =
    c.type === "income" ? (c.inflowCategory ?? c.inflow_category ?? readInflowSource(transcript)) : null;
  return [
    {
      ...c,
      ...(method ? { paymentMethod: method, payment_method: method } : {}),
      ...(source ? { inflowCategory: source, inflow_category: source } : {}),
    },
  ];
}

/** Reads "home" / "work" (any supported language) from a short reply; null when unclear. */
export function readExpenseType(reply: string): ExpenseType | null {
  const res = resolveClarificationReply(
    {
      intent: "transaction",
      candidateId: "batch",
      draft: { type: "expense", amount: "1", category: "other", expenseType: "", ownership: "mine", date: todayLocalISO(), note: "" },
      missingFields: ["expenseType"],
      prompt: "",
      createdAt: Date.now(),
    },
    reply
  );
  return res.status === "resolved" && res.draft.expenseType ? (res.draft.expenseType as ExpenseType) : null;
}
