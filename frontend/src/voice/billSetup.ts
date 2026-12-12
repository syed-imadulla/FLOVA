import type { CommitmentKind, RepeatRule } from "../types/contracts";
import { normalizeDigits } from "../ai/agents/numberGuard";
import { nextDue } from "../services/recurrence";
import { extractAmount } from "./extractTransaction";
import { isQuestionUtterance } from "./moneyMovement";

export interface BillSetupDraft {
  title: string;
  amountRupees: string | null;
  dueDate: string | null;
  repeat: RepeatRule | null;
  kind: CommitmentKind;
}

const PAST_PAYMENT_EN_RE = /\b(paid|spent|gave|bought|sent)\b/i;
const PAST_PAYMENT_WORDS = [
  "दिया",
  "दिए",
  "चुकाया",
  "ಕೊಟ್ಟೆ",
  "ಕಟ್ಟಿದೆ",
  "ఇచ్చాను",
  "కట్టాను",
  "கொடுத்தேன்",
  "கட்டினேன்",
];

const FUTURE_BILL_EN_RE =
  /\b(due|have to pay|has to pay|need to pay|must pay|to pay|to be paid|pay by|pay before|payable|pending|remind me|upcoming|coming up|coming|will pay|going to pay|should pay|next (week|month)|tomorrow|end of (the )?month|have a bill|has a bill|there is a bill|bill of)\b/i;
const FUTURE_BILL_WORDS = [
  "देना है",
  "भरना है",
  "ಕಟ್ಟಬೇಕು",
  "ಕೊಡಬೇಕು",
  "కట్టాలి",
  "கட்ட வேண்டும்",
];

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function hasPastPaymentWord(text: string): boolean {
  // "has to be paid", "will be paid", "to be given": still to pay, not paid.
  const t = text.replace(/\b(to be|will be|should be|must be|yet to be|not yet|not)\s+(paid|given|sent)\b/gi, " ");
  if (PAST_PAYMENT_EN_RE.test(t)) return true;
  return PAST_PAYMENT_WORDS.some((w) => text.includes(w));
}

function hasFutureBillPhrase(text: string): boolean {
  if (FUTURE_BILL_EN_RE.test(text)) return true;
  return FUTURE_BILL_WORDS.some((w) => text.includes(w));
}

function matchRepeat(text: string): { rule: RepeatRule; matched: string } | null {
  const mMonths = /\bevery (\d{1,2}) months?\b/i.exec(text);
  if (mMonths) {
    const n = Number(mMonths[1]);
    if (n >= 2 && n <= 12) return { rule: { unit: "month", every: n }, matched: mMonths[0] };
  }

  const mWeeks = /\bevery (\d{1,2}) weeks?\b/i.exec(text);
  if (mWeeks) {
    const n = Number(mWeeks[1]);
    if (n >= 2 && n <= 12) return { rule: { unit: "week", every: n }, matched: mWeeks[0] };
  }

  const mWeekly = /\bevery (?:week|weekly)\b|\bweekly\b/i.exec(text);
  if (mWeekly) return { rule: { unit: "week", every: 1 }, matched: mWeekly[0] };
  for (const w of ["हर हफ्ते", "ಪ್ರತಿ ವಾರ", "ప్రతి వారం", "ஒவ்வொரு வாரமும்"]) {
    if (text.includes(w)) return { rule: { unit: "week", every: 1 }, matched: w };
  }

  const mTerm = /\bevery term\b|\bper term\b|\bterm fees?\b/i.exec(text);
  if (mTerm) return { rule: { unit: "month", every: 4 }, matched: mTerm[0] };

  const mYearly = /\bevery (?:year|yearly)\b|\byearly\b|\bannual(?:ly)?\b|\bevery festival\b/i.exec(text);
  if (mYearly) return { rule: { unit: "year", every: 1 }, matched: mYearly[0] };
  for (const w of ["हर साल", "ಪ್ರತಿ ವರ್ಷ", "ప్రతి సంవత్సరం", "ஒவ்வொரு வருடமும்"]) {
    if (text.includes(w)) return { rule: { unit: "year", every: 1 }, matched: w };
  }

  const mMonthly = /\bevery month\b|\bmonthly\b|\bper month\b|\beach month\b/i.exec(text);
  if (mMonthly) return { rule: { unit: "month", every: 1 }, matched: mMonthly[0] };
  const lower = text.toLowerCase();
  for (const w of ["हर महीने", "हर महीना", "ಪ್ರತಿ ತಿಂಗಳು", "ప్రతి నెల", "ஒவ்வொரு மாதமும்", "har mahine"]) {
    if (lower.includes(w)) return { rule: { unit: "month", every: 1 }, matched: w };
  }

  return null;
}

export function detectRepeatRule(text: string): RepeatRule | null {
  return matchRepeat(text)?.rule ?? null;
}

function formatYMD(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function daysInMonth(y: number, m: number): number {
  return new Date(y, m, 0).getDate();
}

const SPAN_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7, aath: 8, nau: 9, das: 10, pandrah: 15,
};
const EN_NUM = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen";
const HI_NUM = "ek|do|teen|char|chaar|paanch|panch|chhe|che|saat|aath|nau|das|pandrah";

/**
 * "in 3 days", "within three days", "in the next 2 weeks", "after 1 month", and Hinglish/Hindi
 * "3 din mein", "teen din ke andar", "2 hafte me", "3 दिन में". Null when no such span is said.
 */
function readSpan(text: string): { n: number; unit: "day" | "week" | "month" } | null {
  const num = (w: string) => (/^\d+$/.test(w) ? Number(w) : SPAN_WORDS[w.toLowerCase()] ?? 0);
  const en = new RegExp(`\\b(?:in|within|after|inside(?:\\s+of)?)\\s+(?:the\\s+)?(?:next\\s+)?(\\d{1,2}|${EN_NUM})\\s+(days?|weeks?|months?)\\b`, "i").exec(text);
  if (en) {
    const n = num(en[1]);
    if (n > 0) return { n, unit: en[2].toLowerCase().startsWith("week") ? "week" : en[2].toLowerCase().startsWith("month") ? "month" : "day" };
  }
  const hi = new RegExp(`\\b(\\d{1,2}|${HI_NUM}|${EN_NUM})\\s+(din|dino|dinon|hafte|hafta|hafton|mahine|mahina|mahino)\\s+(?:mein|me|mai|mei|ke\\s+andar|ke\\s+baad|tak|bad)\\b`, "i").exec(text);
  if (hi) {
    const n = num(hi[1]);
    const u = hi[2].toLowerCase();
    if (n > 0) return { n, unit: u.startsWith("haft") ? "week" : u.startsWith("mahin") ? "month" : "day" };
  }
  const dev = /(\d{1,2})\s*(दिन|हफ्ते|हफ़्ते|महीने)\s*(में|के\s*अंदर|के\s*बाद|तक)/u.exec(text);
  if (dev) {
    const n = Number(dev[1]);
    if (n > 0) return { n, unit: dev[2] === "दिन" ? "day" : dev[2] === "महीने" ? "month" : "week" };
  }
  return null;
}

export function detectDueDate(text: string, todayISO: string): string | null {
  const parts = todayISO.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [ty, tm, td] = parts;

  // 1. Named month + day, or day + named month
  const mDayMonth = /\b(\d{1,2}) (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.exec(text);
  const mMonthDay = !mDayMonth
    ? /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})\b/i.exec(text)
    : null;
  if (mDayMonth || mMonthDay) {
    const dayRaw = Number(mDayMonth ? mDayMonth[1] : mMonthDay![2]);
    const monKey = (mDayMonth ? mDayMonth[2] : mMonthDay![1]).slice(0, 3).toLowerCase();
    const month = MONTHS[monKey];
    if (month && dayRaw >= 1 && dayRaw <= 31) {
      let y = ty;
      let d = Math.min(dayRaw, daysInMonth(y, month));
      let candidate = formatYMD(y, month, d);
      if (candidate < todayISO) {
        y += 1;
        d = Math.min(dayRaw, daysInMonth(y, month));
        candidate = formatYMD(y, month, d);
      }
      return candidate;
    }
  }

  // 2. Day of month (e.g. "on the 5th", "31st of every month", "5 तारीख")
  const mDom =
    /\bon the (\d{1,2})(?:st|nd|rd|th)?\b/i.exec(text) ??
    /\bon (\d{1,2})(?:st|nd|rd|th)\b/i.exec(text) ??
    /\b(\d{1,2})(?:st|nd|rd|th) of every month\b/i.exec(text) ??
    /(\d{1,2}) (?:तारीख|ತಾರೀಖು|tareekh)/i.exec(text);
  if (mDom) {
    const dayRaw = Number(mDom[1]);
    if (dayRaw >= 1 && dayRaw <= 31) {
      let y = ty;
      let m = tm;
      if (dayRaw < td) {
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
      }
      const d = Math.min(dayRaw, daysInMonth(y, m));
      return formatYMD(y, m, d);
    }
  }

  // 3. "this weekend" / "this week" / "next week": the coming Sunday, or a week from today
  {
    if (/\bnext week\b/i.test(text)) {
      const dt = new Date(ty, tm - 1, td + 7);
      return formatYMD(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    }
    if (/\b(week ?end|this week|end of (the )?week)\b/i.test(text)) {
      const now = new Date(ty, tm - 1, td);
      const dt = new Date(ty, tm - 1, td + ((7 - now.getDay()) % 7));
      return formatYMD(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    }
    if (/\btoday\b/i.test(text) && hasFutureBillPhrase(text)) return todayISO;
  }

  // 4. A weekday: "on friday", "by monday", "next tuesday" — the next one after today.
  const mDay = /\b(?:on|by|this|next|before|coming)?\s*(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?\b/i.exec(text);
  if (mDay && /day\b|\b(on|by|this|next|before|coming)\s/i.test(mDay[0])) {
    const order = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    const want = order.indexOf(mDay[1].slice(0, 3).toLowerCase());
    if (want >= 0) {
      const now = new Date(ty, tm - 1, td);
      let add = (want - now.getDay() + 7) % 7;
      if (add === 0) add = 7;
      const dt = new Date(ty, tm - 1, td + add);
      return formatYMD(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    }
  }

  // 5. "end of the month", "in 3 days"
  if (
    /\bend of (the |this )?month\b|\bmonth ?end\b|\bthis month\b|\bmahine ke (end|aakhir|ant)\b|\bmahina khatam\b/i.test(text) ||
    /महीने के (अंत|आखिर|आख़िर|एंड)|महीने के खत्म|ತಿಂಗಳ ಕೊನೆ|மாத இறுதி|నెలాఖరు|నెల చివర/u.test(text)
  ) {
    return formatYMD(ty, tm, daysInMonth(ty, tm));
  }
  if (/\bnext month\b|अगले महीने/i.test(text)) {
    const ny = tm === 12 ? ty + 1 : ty;
    const nm = tm === 12 ? 1 : tm + 1;
    return formatYMD(ny, nm, Math.min(td, daysInMonth(ny, nm)));
  }
  const mIn = readSpan(text);
  if (mIn) {
    const n = mIn.n;
    const unit = mIn.unit;
    if (unit === "month") {
      const total = tm - 1 + n;
      const ny = ty + Math.floor(total / 12);
      const nm = (total % 12) + 1;
      return formatYMD(ny, nm, Math.min(td, daysInMonth(ny, nm)));
    }
    const dt = new Date(ty, tm - 1, td + (unit === "week" ? n * 7 : n));
    return formatYMD(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  }

  if (/\bday after tomorrow\b|परसों/i.test(text)) {
    const dt = new Date(ty, tm - 1, td + 2);
    return formatYMD(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  }

  // 6. "tomorrow" / "कल" ("कल" alone also means yesterday, so it needs a future word)
  if (/\btomorrow\b/i.test(text) || (text.includes("कल") && hasFutureBillPhrase(text))) {
    const dt = new Date(ty, tm - 1, td + 1);
    return formatYMD(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  }

  return null;
}

const TITLE_RULES: Array<{ en?: RegExp; words: string[]; title: string; kind: CommitmentKind }> = [
  {
    en: /\b(room )?rent\b|\bkiraya\b/i,
    words: ["किराया", "ಬಾಡಿಗೆ", "అద్దె", "வாடகை"],
    title: "Rent",
    kind: "bill",
  },
  {
    en: /\b(school fees?|tuition|college fee|fees?)\b/i,
    words: ["फीस", "ಶುಲ್ಕ", "ಫೀಸ್", "ఫీజు", "கட்டணம்"],
    title: "School fee",
    kind: "bill",
  },
  {
    en: /\b(emi|install?ment)\b/i,
    words: ["किस्त", "ಕಂತು", "వాయిదా", "தவணை"],
    title: "EMI",
    kind: "debt",
  },
  {
    en: /\b(electricity|current bill|bijli)\b/i,
    words: ["बिजली", "ಕರೆಂಟ್", "ವಿದ್ಯುತ್", "కరెంట్", "மின்"],
    title: "Electricity bill",
    kind: "bill",
  },
  {
    en: /\b(recharge|mobile bill|phone bill)\b/i,
    words: [],
    title: "Mobile recharge",
    kind: "bill",
  },
  {
    en: /\b(chit|chitti)\b/i,
    words: ["चिट", "ಚೀಟಿ", "చిట్టీ"],
    title: "Chit fund",
    kind: "bill",
  },
  {
    en: /\binsurance\b/i,
    words: ["बीमा", "ವಿಮೆ"],
    title: "Insurance",
    kind: "bill",
  },
  {
    en: /\b(gas|cylinder)\b/i,
    words: ["सिलेंडर"],
    title: "Gas cylinder",
    kind: "bill",
  },
  {
    en: /\bwater( bill| tanker| can)?\b/i,
    words: ["पानी"],
    title: "Water bill",
    kind: "bill",
  },
];

export function detectBillTitle(text: string): { title: string; kind: CommitmentKind } {
  for (const rule of TITLE_RULES) {
    if (rule.en?.test(text) || rule.words.some((w) => text.includes(w))) {
      return { title: rule.title, kind: rule.kind };
    }
  }
  return { title: "Bill", kind: "bill" };
}

/** Remove date and repeat words so "on the 10th" or "every 6 months" is not read as the amount. */
function stripDatesAndRepeat(text: string, repeatPhrase: string | null): string {
  let stripped = text;
  if (repeatPhrase) stripped = stripped.replace(repeatPhrase, " ");
  return stripped
    .replace(/\b\d{1,2}(?:st|nd|rd|th)\b/gi, " ")
    .replace(/\bon the \d{1,2}\b/gi, " ")
    .replace(/\bin \d{1,2} days?\b/gi, " ")
    .replace(/\b\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi, " ")
    .replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}\b/gi, " ")
    .replace(/\d{1,2} (?:तारीख|ತಾರೀಖು|tareekh)/gi, " ");
}

function countAmounts(text: string): number {
  return (normalizeDigits(text).match(/\d[\d,]*(?:\.\d{1,2})?/g) ?? []).length;
}

export function detectBillSetup(text: string, todayISO: string): BillSetupDraft | null {
  const trimmed = text.trim();
  if (!trimmed || isQuestionUtterance(trimmed)) return null;
  if (hasPastPaymentWord(trimmed)) return null;

  const repeatMatch = matchRepeat(trimmed);
  const repeat = repeatMatch?.rule ?? null;
  const { title, kind } = detectBillTitle(trimmed);

  let billTitle = title;
  if (title === "Bill") {
    // "water bill", "cable bill", "a bill": a bill the list above does not name is still a bill.
    const named = /\b([a-z]+) bill\b/i.exec(trimmed);
    if (!named && !/\bbill\b/i.test(trimmed)) return null;
    const word = named?.[1].toLowerCase() ?? "";
    if (word && !["a", "the", "my", "one", "this", "that", "some", "his", "her", "our", "big", "new"].includes(word)) {
      billTitle = `${word[0].toUpperCase()}${word.slice(1)} bill`;
    }
  }
  // A known bill with a date, a repeat or a future word ("EMI 2500 on 5th", "upcoming recharge 200"),
  // or anything called a bill that was not paid ("electricity bill 1200") is a bill to set up.
  const dueDate = detectDueDate(trimmed, todayISO);
  const saysBill = /\bbills?\b/i.test(trimmed);
  if (repeat === null && dueDate === null && !saysBill && !hasFutureBillPhrase(trimmed)) return null;

  const stripped = stripDatesAndRepeat(trimmed, repeatMatch?.matched ?? null);
  // A sentence with several amounts is a day story or a list of spends ("earned 1200, petrol 200,
  // rent 3000 due on the 5th"): opening only the bill form would drop the other items.
  if (countAmounts(stripped) > 1) return null;

  const amountRupees = extractAmount(stripped);
  return {
    title: billTitle,
    amountRupees,
    dueDate,
    repeat,
    kind,
  };
}

/** Past-tense payment ("paid rent 3000") that also says it repeats: offer bill setup next to the normal review. */
export function isPaidRepeatingBill(text: string): boolean {
  return hasPastPaymentWord(text) && detectRepeatRule(text) !== null && detectBillTitle(text).title !== "Bill";
}

/**
 * Draft for the "Set up bill" offer after a paid repeating bill ("Paid rent 3000, it comes every
 * month"). Today's payment is already being recorded, so the first bill is the NEXT occurrence,
 * never today (that would count the same rent twice).
 */
export function detectPaidRepeatingBill(text: string, todayISO: string): BillSetupDraft | null {
  if (!isPaidRepeatingBill(text)) return null;
  const repeatMatch = matchRepeat(text);
  if (!repeatMatch) return null;
  const stripped = stripDatesAndRepeat(text, repeatMatch.matched);
  if (countAmounts(stripped) > 1) return null;
  const { title, kind } = detectBillTitle(text);
  return {
    title,
    amountRupees: extractAmount(stripped),
    dueDate: nextDue(todayISO, repeatMatch.rule, todayISO),
    repeat: repeatMatch.rule,
    kind,
  };
}
