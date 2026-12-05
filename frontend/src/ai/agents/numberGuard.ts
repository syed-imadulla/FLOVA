// =====================================================================
// FLOVA Phase A | Number checker
// Every number in a spoken answer must come from the agents' facts or from
// the user's own question. Anything else is treated as invented and the
// answer is not used.
// =====================================================================

import type { Fact } from "./types";

const INDIC_DIGIT_BLOCKS = [0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66, 0x06f0, 0x0660];

export function normalizeDigits(s: string): string {
  let out = "";
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    const base = INDIC_DIGIT_BLOCKS.find((b) => code >= b && code <= b + 9);
    out += base !== undefined ? String(code - base) : ch;
  }
  return out;
}

/** Numbers in a text, with Indian/Western digit grouping removed ("₹1,20,000" → 120000). */
export function extractNumbers(text: string): number[] {
  const norm = normalizeDigits(text);
  const re = /\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;
  const out: number[] = [];
  for (const m of norm.match(re) ?? []) {
    const n = Number(m.replace(/,/g, ""));
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

/** Numbers a correct answer may contain, given the facts and the question. */
export function allowedNumbers(facts: Fact[], question: string): Set<number> {
  const allowed = new Set<number>([1, 7, 30]); // "each day", "7 days", "30 days" period words
  const add = (n: number) => {
    if (!Number.isFinite(n)) return;
    allowed.add(n);
    allowed.add(Math.abs(n));
  };
  for (const f of facts) {
    if (f.kind === "money" && f.paise !== undefined) {
      const rupees = f.paise / 100;
      add(rupees);
      add(Math.round(rupees));
      add(Math.floor(rupees));
      add(Math.ceil(rupees));
    } else if ((f.kind === "days" || f.kind === "count" || f.kind === "percent") && f.value !== undefined) {
      add(f.value);
      add(Math.round(f.value));
    } else if (f.kind === "date" && f.date) {
      const [y, m, d] = f.date.split("-").map(Number);
      add(y);
      add(m);
      add(d);
    } else if (f.kind === "text" && f.text) {
      extractNumbers(f.text).forEach(add);
    }
    // Numbers inside labels (e.g. "rank 2") are not allowed: labels are instructions, not data.
  }
  extractNumbers(question).forEach(add);
  return allowed;
}

/** Rupee amounts a correct answer may contain: money facts and amounts the user said. */
export function allowedMoney(facts: Fact[], question: string): Set<number> {
  const allowed = new Set<number>();
  for (const f of facts) {
    if (f.kind !== "money" || f.paise === undefined) continue;
    const rupees = Math.abs(f.paise) / 100;
    [rupees, Math.round(rupees), Math.floor(rupees), Math.ceil(rupees)].forEach((n) => allowed.add(n));
  }
  extractNumbers(question).forEach((n) => allowed.add(Math.abs(n)));
  return allowed;
}

/** Numbers written as money ("₹500", "500 rupees", "Rs 500"), in any script's digits. */
export function extractMoneyNumbers(text: string): number[] {
  const norm = normalizeDigits(text);
  const num = "(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)";
  const re = new RegExp(`(?:₹|rs\\.?|inr)\\s*${num}|${num}\\s*(?:rupees?|rs\\b|रुपये|रुपए|ರೂಪಾಯಿ|రూపాయ|ரூபாய்|രൂപ|روپے)`, "gi");
  const out: number[] = [];
  for (const m of norm.matchAll(re)) {
    const n = Number((m[1] ?? m[2]).replace(/,/g, ""));
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

export interface NumberCheck {
  ok: boolean;
  unknown: number[];
}

export function checkAnswerNumbers(answer: string, facts: Fact[], question: string): NumberCheck {
  const allowed = allowedNumbers(facts, question);
  const money = allowedMoney(facts, question);
  const unknown = [
    ...extractNumbers(answer).filter((n) => !allowed.has(n)),
    // A rupee amount must match a money fact, not just any number (e.g. a percent or a day count).
    ...extractMoneyNumbers(answer).filter((n) => !money.has(n)),
  ];
  return { ok: unknown.length === 0, unknown: [...new Set(unknown)] };
}
