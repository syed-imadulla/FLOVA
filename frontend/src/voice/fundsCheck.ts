// FLOVA | Before saving a spend that is bigger than the money FLOVA knows about, ask where it came from.
// Nothing is guessed and nothing is changed silently: the person says "my bank had more", "part cash,
// part bank" or "I borrowed for it", and only then is the entry saved (or split, or an udhaar added).
// All amounts are integer paise. Only runs once a cash count exists (otherwise there is nothing to compare).
import { formatINR } from "../lib/money";

/** What FLOVA counts right now (Home's Cash, Bank and "not marked"). */
export interface KnownMoney {
  cashPaise: number;
  bankPaise: number;
  unmarkedPaise: number;
}

export type FundsAnswer = "had_more" | "split" | "borrowed";

/** The entry fields this check reads (a voice candidate has more). */
export interface FundsItem {
  type?: string | null;
  amountPaise?: number | null;
  amount_paise?: number | null;
  ownership?: string | null;
  paymentMethod?: string | null;
  payment_method?: string | null;
  fundsAnswer?: FundsAnswer;
}

/** Money moves from spoken udhaar / transfers in the same sheet (amounts in paise). */
export interface FundsAction {
  kind: string;
  direction?: string | null;
  amountPaise?: number | null;
  method?: "cash" | "bank" | null;
  from?: "cash" | "bank" | null;
  to?: "cash" | "bank" | null;
}

export interface FundsShort {
  /** "method": cash or bank alone is short, but all money together is enough. "total": not enough anywhere. */
  kind: "method" | "total";
  method: "cash" | "bank";
  amountPaise: number;
  methodHasPaise: number;
  otherHasPaise: number;
  totalHasPaise: number;
  /** How much more than what FLOVA counts (in that method for "method", in all for "total"). */
  shortPaise: number;
  /** The rest can come from the other one (cash ↔ bank). */
  canSplit: boolean;
}

const amt = (c: FundsItem) => c.amountPaise ?? c.amount_paise ?? 0;
const methodOf = (c: FundsItem): "cash" | "bank" | null => {
  const m = c.paymentMethod ?? c.payment_method ?? null;
  return m === "cash" ? "cash" : m === "bank" || m === "upi" ? "bank" : null;
};
const isMine = (c: FundsItem) => !c.ownership || c.ownership === "mine";

/** Money after the entries before `index` and the sheet's udhaar / transfers. */
export function moneyBefore(items: FundsItem[], index: number, money: KnownMoney, actions: FundsAction[] = []): KnownMoney {
  const m = { ...money };
  const add = (where: "cash" | "bank" | null | undefined, delta: number) => {
    if (where === "cash") m.cashPaise += delta;
    else if (where === "bank") m.bankPaise += delta;
    else m.unmarkedPaise += delta;
  };
  for (const a of actions) {
    const p = a.amountPaise ?? 0;
    if (p <= 0) continue;
    if (a.kind === "udhaar" && a.direction === "you_owe") add(a.method, p);
    else if (a.kind === "udhaar" && a.direction === "they_owe") add(a.method, -p);
    else if (a.kind === "transfer" && a.from && a.to && a.from !== a.to) {
      add(a.from, -p);
      add(a.to, p);
    }
  }
  for (let i = 0; i < index && i < items.length; i++) {
    const c = items[i];
    if (!isMine(c) || amt(c) <= 0) continue;
    if (c.type === "income") add(methodOf(c), amt(c));
    else if (c.type === "expense") add(methodOf(c), -amt(c));
  }
  return m;
}

/** Whether entry `index` spends more than FLOVA counts, and how; null when it fits or cannot be checked. */
export function fundsShortFor(
  items: FundsItem[],
  index: number,
  money: KnownMoney | null | undefined,
  actions: FundsAction[] = []
): FundsShort | null {
  if (!money) return null;
  const c = items[index];
  if (!c || c.type !== "expense" || !isMine(c) || c.fundsAnswer) return null;
  const method = methodOf(c);
  const amount = amt(c);
  if (!method || amount <= 0) return null;
  const m = moneyBefore(items, index, money, actions);
  const methodHas = method === "cash" ? m.cashPaise : m.bankPaise;
  if (amount <= methodHas) return null;
  const otherHas = method === "cash" ? m.bankPaise : m.cashPaise;
  const total = m.cashPaise + m.bankPaise + m.unmarkedPaise;
  const kind = amount <= total ? "method" : "total";
  const rest = amount - Math.max(methodHas, 0);
  return {
    kind,
    method,
    amountPaise: amount,
    methodHasPaise: methodHas,
    otherHasPaise: otherHas,
    totalHasPaise: total,
    shortPaise: kind === "method" ? rest : amount - Math.max(total, 0),
    canSplit: kind === "method" && otherHas >= rest,
  };
}

/** Splits a spend the person said was "part cash, part bank": what FLOVA counts in its method, the rest from the other. */
export function splitByFunds<T extends FundsItem & { id?: string }>(item: T, s: FundsShort, newId: string): T[] {
  const have = Math.max(s.methodHasPaise, 0);
  const other = s.method === "cash" ? "bank" : "cash";
  const restPaise = s.amountPaise - have;
  const rest = { ...item, id: newId, candidate_id: newId, amountPaise: restPaise, amount_paise: restPaise, paymentMethod: other, payment_method: other, fundsAnswer: "split" } as T;
  if (have <= 0) return [{ ...rest, id: item.id, candidate_id: (item as { candidate_id?: string }).candidate_id ?? item.id } as T]; // all of it came from the other one
  // The first part keeps the entry's id, so the same candidate saves once (idempotent).
  return [{ ...item, amountPaise: have, amount_paise: have, fundsAnswer: "split" } as T, rest];
}

const BORROWED_RE =
  /\b(udhaa?r|udhaar|borrow\w*|loan|lent me|gave me|took (it )?from|liya|liye|le liya|karz|karza|qarz)\b|उधार|कर्ज|क़र्ज़|लोन|लिया|ಸಾಲ|ಉದ್ರಿ|கடன்|அப்பு|అప్పు|ఉద్దెర/iu;
const SPLIT_RE =
  /\b(part|both|split|half|some cash|rest (in |by )?cash|dono|kuch cash|baaki cash|baki cash|cash bhi|by cash|in cash|cash se|by upi|from bank)\b|दोनों|कुछ कैश|बाकी कैश|कैश से|ಎರಡೂ|இரண்டும்|రెండూ/iu;
const HAD_MORE_RE =
  /\b(had more|more money|more cash|had enough|bank had|it had|was more|there was more|zyada (tha|the|thi)|jyada (tha|the|thi)|paise the|paise tha)\b|ज़्यादा था|ज्यादा था|ज़्यादा थे|ज्यादा थे|पैसे थे|ಹೆಚ್ಚು ಇತ್ತು|அதிகம் இருந்தது|ఎక్కువ ఉంది/iu;

/** The answer said back ("I borrowed", "part cash", "my bank had more"); null when unclear. */
export function readFundsAnswer(text: string, s: FundsShort): FundsAnswer | null {
  if (BORROWED_RE.test(text)) return "borrowed";
  if (HAD_MORE_RE.test(text)) return "had_more";
  if (s.canSplit && SPLIT_RE.test(text)) return "split";
  return null;
}

/** Tap answers for the question, in order. */
export function fundsChoices(s: FundsShort): Array<{ value: FundsAnswer; label: string }> {
  const other = s.method === "cash" ? "bank" : "cash";
  const out: Array<{ value: FundsAnswer; label: string }> = [
    { value: "had_more", label: s.kind === "total" ? "I had more money" : s.method === "bank" ? "My bank had more" : "I had more cash" },
  ];
  if (s.canSplit) {
    out.push({
      value: "split",
      label: s.methodHasPaise > 0 ? "Part cash, part bank" : other === "cash" ? "I paid by cash" : "I paid by bank / UPI",
    });
  }
  out.push({ value: "borrowed", label: "Udhaar / loan" });
  return out;
}

const word = (m: "cash" | "bank", lang: string) => {
  const t: Record<string, [string, string]> = {
    en: ["cash", "bank"],
    hinglish: ["cash", "bank"],
    hi: ["कैश", "बैंक"],
    kn: ["ಕ್ಯಾಶ್", "ಬ್ಯಾಂಕ್"],
    ta: ["கேஷ்", "வங்கி"],
    te: ["క్యాష్", "బ్యాంక్"],
  };
  const [cash, bank] = t[lang] ?? t.en;
  return m === "cash" ? cash : bank;
};
const rs = (p: number) => formatINR(Math.max(p, 0));

/** The question, said and shown: what FLOVA counts, and where the rest came from. */
export function fundsQuestion(s: FundsShort, lang = "en"): string {
  const x = rs(s.amountPaise);
  const has = rs(s.methodHasPaise);
  const other = s.method === "cash" ? "bank" : "cash";
  const otherHas = rs(s.otherHasPaise);
  const total = rs(s.totalHasPaise);
  const short = rs(s.shortPaise);
  const w = (m: "cash" | "bank") => word(m, lang);
  if (s.kind === "method") {
    switch (lang) {
      case "hinglish":
        return `FLOVA ke hisaab se ${w(s.method)} mein sirf ${has} hai, ${w(other)} mein ${otherHas}. ${x} kaise diye?`;
      case "hi":
        return `FLOVA के हिसाब से ${w(s.method)} में सिर्फ ${has} है, ${w(other)} में ${otherHas}। ${x} कैसे दिए?`;
      case "kn":
        return `FLOVA ಲೆಕ್ಕದಲ್ಲಿ ${w(s.method)}ನಲ್ಲಿ ${has} ಮಾತ್ರ ಇದೆ, ${w(other)}ನಲ್ಲಿ ${otherHas}. ${x} ಹೇಗೆ ಕೊಟ್ರಿ?`;
      case "ta":
        return `FLOVA கணக்கில் ${w(s.method)}-ல் ${has} மட்டுமே உள்ளது, ${w(other)}-ல் ${otherHas}. ${x} எப்படி கொடுத்தீர்கள்?`;
      case "te":
        return `FLOVA లెక్కలో ${w(s.method)}లో ${has} మాత్రమే ఉంది, ${w(other)}లో ${otherHas}. ${x} ఎలా ఇచ్చారు?`;
      default:
        return `${s.methodHasPaise > 0 ? `FLOVA counts only ${has}` : "FLOVA counts no money"} in ${s.method === "bank" ? "bank / UPI" : "cash"}. You also have ${otherHas} in ${other === "bank" ? "bank" : "cash"}. How did you pay ${x}?`;
    }
  }
  switch (lang) {
    case "hinglish":
      return s.totalHasPaise > 0
        ? `FLOVA ke hisaab se aapke paas kul ${total} hai. Baaki ${short} kahan se aaye? Udhaar ya loan liya?`
        : `FLOVA ke hisaab se aapke paas paise nahi bache. ${short} kahan se aaye? Udhaar ya loan liya?`;
    case "hi":
      return s.totalHasPaise > 0
        ? `FLOVA के हिसाब से आपके पास कुल ${total} है। बाकी ${short} कहाँ से आए? उधार या लोन लिया?`
        : `FLOVA के हिसाब से आपके पास पैसे नहीं बचे। ${short} कहाँ से आए? उधार या लोन लिया?`;
    case "kn":
      return `FLOVA ಲೆಕ್ಕದಲ್ಲಿ ನಿಮ್ಮ ಬಳಿ ಒಟ್ಟು ${total} ಇದೆ. ಉಳಿದ ${short} ಎಲ್ಲಿಂದ ಬಂತು? ಸಾಲ ತಗೊಂಡ್ರಾ?`;
    case "ta":
      return `FLOVA கணக்கில் உங்களிடம் மொத்தம் ${total} உள்ளது. மீதி ${short} எங்கிருந்து வந்தது? கடன் வாங்கினீர்களா?`;
    case "te":
      return `FLOVA లెక్కలో మీ దగ్గర మొత్తం ${total} ఉంది. మిగతా ${short} ఎక్కడి నుంచి వచ్చింది? అప్పు తీసుకున్నారా?`;
    default:
      return s.totalHasPaise > 0
        ? `FLOVA counts only ${total} with you in all (cash and bank). Where did the other ${short} come from? Did you take udhaar or a loan?`
        : `FLOVA counts no money left with you (cash and bank). Where did the ${short} come from? Did you take udhaar or a loan?`;
  }
}
