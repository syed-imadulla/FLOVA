// "I took a bike on EMI, 80,000 at 12% for 2 years" / "Bajaj se bike li EMI pe, 3200 ki kisht, 24 mahine".
// Deterministic: picks out the numbers only. It never saves anything; the result fills the Add loan
// form, where the person checks and taps "Yes, save". Paying a kisht ("bike ki kisht di") is NOT this.
import type { RateType } from "../owed/loanMath";
import { wordsToDigits } from "./spokenNumbers";
import { isQuestionUtterance } from "./moneyMovement";

/** What voice heard. Only fills the Add loan form. */
export interface LoanPrefill {
  title?: string;
  lenderName?: string;
  principalPaise?: number | null;
  kishtPaise?: number | null;
  totalKisht?: number | null;
  rateBp?: number | null;
  rateType?: RateType | null;
  heard?: string;
}

const LOAN_WORD = /\b(loan|emi|emis|e\.m\.i|kisht|kist|qist|installments?|finance|financed)\b|लोन|ईएमआई|किस्त|फाइनेंस|कर्ज/i;
const TOOK_EN = /\b(took|taken|take|got|bought|purchased|buy|financed)\b/i;
const TOOK_HI = /\b(liya|liye|li|lia|le liya|le li|lena|uthaya|nikala|nikaala|karwaya|karvaya)\b|लिया|लिए|ली\b|उठाया|निकाला/i;
/** Paying a kisht, not taking a loan. */
const PAID = /\b(paid|di|diya|diye|bhari|bhara|bhar diya|chukaya|kata|kati|katega|cut)\b|दिया|दी\b|दिए|भरी|भरा|चुकाया|कटी|कटा/i;

const ITEMS: Array<[RegExp, string]> = [
  [/\b(bike|motorbike|motorcycle)\b|बाइक/i, "Bike"],
  [/\b(scooter|scooty|activa)\b|स्कूटी|स्कूटर/i, "Scooter"],
  [/\b(phone|mobile|iphone)\b|फोन|मोबाइल/i, "Phone"],
  [/\b(car|gaadi|gadi|auto|rickshaw|e-rickshaw)\b|गाड़ी|कार/i, "Vehicle"],
  [/\b(tv|television|fridge|refrigerator|washing machine|ac|laptop|cooler)\b/i, ""],
  [/\b(gold loan)\b/i, "Gold loan"],
  [/\b(personal loan)\b/i, "Personal loan"],
  [/\b(home loan|house loan)\b/i, "Home loan"],
];

const LENDERS = [
  "Bajaj Finance", "Bajaj Finserv", "Bajaj", "HDFC", "SBI", "ICICI", "Axis", "Kotak", "TVS Credit", "Hero FinCorp",
  "Home Credit", "KreditBee", "MoneyView", "Muthoot", "Manappuram", "IDFC First", "L&T Finance", "Shriram", "Navi",
];

function titleOf(text: string): string {
  for (const [re, name] of ITEMS) {
    const m = re.exec(text);
    if (m) return name || m[0].charAt(0).toUpperCase() + m[0].slice(1).toLowerCase();
  }
  return "Loan";
}

function lenderOf(text: string): string | undefined {
  const lower = text.toLowerCase();
  return LENDERS.find((l) => lower.includes(l.toLowerCase()));
}

/** "80k" → 80000, "1.2 lakh" → 120000 (wordsToDigits already handles spelled-out numbers). */
function expandShortAmounts(text: string): string {
  return text
    .replace(/(\d+(?:\.\d+)?)\s*k\b/gi, (_, n) => String(Math.round(Number(n) * 1000)))
    .replace(/(\d+(?:\.\d+)?)\s*(lakh|lakhs|lac|lacs|लाख)\b/gi, (_, n) => String(Math.round(Number(n) * 100000)));
}

export function isLoanTaking(text: string): boolean {
  if (!text || isQuestionUtterance(text)) return false;
  if (!LOAN_WORD.test(text)) return false;
  if (PAID.test(text)) return false;
  return TOOK_EN.test(text) || TOOK_HI.test(text) || /\b(on|pe|par)\s+(emi|loan|kisht|finance)\b|(ईएमआई|किस्त|लोन)\s*(पे|पर)/i.test(text);
}

export function detectLoanTaking(raw: string): LoanPrefill | null {
  if (!isLoanTaking(raw)) return null;
  const text = expandShortAmounts(wordsToDigits(raw).replace(/(?<=\d),(?=\d)/g, ""));
  const used = new Set<number>(); // character offsets of numbers already explained

  let rateBp: number | null = null;
  const rate = /(\d+(?:\.\d+)?)\s*(%|percent|per cent|pratishat|prathishat|takka|taka|प्रतिशत|टका)/i.exec(text);
  if (rate) {
    const v = Number(rate[1]);
    if (v >= 0 && v <= 100) {
      rateBp = Math.round(v * 100);
      used.add(rate.index);
    }
  }
  const rateType = /\bflat\b|फ्लैट/i.test(text) ? "flat" : /\b(reducing|diminishing)\b/i.test(text) ? "reducing" : null;

  let totalKisht: number | null = null;
  const years = /(\d+(?:\.\d+)?)\s*(years?|yrs?|saal|sal|varsh|साल|वर्ष)(?![a-z])/i.exec(text);
  const months = /(?<![\d.])(\d{1,3})\s*(months?|mahine|mahina|mahino|महीने|महीना|kisht|kist|emis?|installments?|किस्त)(?!\s*(ka|ki|ke|का|की))/i.exec(text);
  if (months && Number(months[1]) >= 1 && Number(months[1]) <= 360 && !(rate && months.index === rate.index)) {
    totalKisht = Number(months[1]);
    used.add(months.index);
  } else if (years) {
    totalKisht = Math.round(Number(years[1]) * 12);
    used.add(years.index);
  }

  let kishtPaise: number | null = null;
  const kishtAfter = /\b(?:emi|kisht|kist|installment)\s*(?:of|ka|ki|ke|is|hai)?\s*(?:rs\.?|₹|rupees?)?\s*(\d{3,})/i.exec(text);
  const kishtBefore = /(\d{3,})\s*(?:rs\.?|₹|rupees?)?\s*(?:ki|ka|ke|of|की|का)?\s*(?:emi|kisht|kist|installment|किस्त)|(\d{3,})\s*(?:rs\.?|rupees?)?\s*(?:per month|a month|monthly|har mahine|mahine ka|महीना)/i.exec(text);
  if (kishtAfter) {
    kishtPaise = Number(kishtAfter[1]) * 100;
    used.add(kishtAfter.index + kishtAfter[0].indexOf(kishtAfter[1]));
  } else if (kishtBefore) {
    const n = kishtBefore[1] ?? kishtBefore[2];
    kishtPaise = Number(n) * 100;
    used.add(kishtBefore.index);
  }

  // The amount borrowed: the largest number not already used as rate, duration or kisht.
  let principalPaise: number | null = null;
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)/g)) {
    const at = m.index ?? 0;
    if ([...used].some((u) => Math.abs(u - at) <= 1)) continue;
    const v = Number(m[1]);
    if (v < 500 || !Number.isFinite(v)) continue;
    if (kishtPaise !== null && v * 100 === kishtPaise) continue;
    if (principalPaise === null || v * 100 > principalPaise) principalPaise = Math.round(v * 100);
  }
  if (principalPaise !== null && principalPaise > 1_000_000_000) principalPaise = null;

  return {
    title: titleOf(text),
    lenderName: lenderOf(text),
    principalPaise,
    kishtPaise,
    totalKisht,
    rateBp,
    rateType,
    heard: raw.trim(),
  };
}
