// Deterministic parser for "keep / use money for a slow week" commands.
// The amount comes straight from the user's own words (never from an LLM), and the result is
// only ever an OFFER: the voice screen still shows a confirm card before anything is saved.

export interface SlowWeekCommand {
  action: "keep" | "use";
  /** Rupees as spoken, e.g. 1000 or 250.5. */
  amountRupees: number;
}

const POT = String.raw`(?:slow[\s-]*week|buffer|धीमे\s*हफ्ते|बफर)`;
const NUM = String.raw`(\d[\d,]*(?:\.\d{1,2})?)`;
const KEEP_VERB = String.raw`(?:keep|save|put|set\s*aside|add|rakh(?:o|\s*do|\s*de)?|daal(?:o|\s*do|\s*de)?|dal\s*do|jama|bachao|रख(?:ो|\s*दो)?|डाल(?:ो|\s*दो)?|जमा)`;
const USE_VERB = String.raw`(?:use|take|withdraw|spend|nikal(?:o|\s*do|\s*lo)?|istemal|le\s*lo|निकाल(?:ो|\s*लो|\s*दो)?|इस्तेमाल)`;
const GAP = String.raw`[^\d]{0,40}?`;

const KEEP_PATTERNS = [
  new RegExp(String.raw`${KEEP_VERB}${GAP}${NUM}${GAP}${POT}`, "iu"), // keep 1000 for slow week
  new RegExp(String.raw`${POT}${GAP}${NUM}${GAP}${KEEP_VERB}`, "iu"), // slow week ke liye 500 rakh do
  new RegExp(String.raw`${NUM}${GAP}${POT}${GAP}${KEEP_VERB}`, "iu"), // 1000 buffer mein daal do
];
const USE_PATTERNS = [
  new RegExp(String.raw`${USE_VERB}${GAP}${NUM}${GAP}${POT}`, "iu"), // use 500 from slow week money
  new RegExp(String.raw`${POT}${GAP}${NUM}${GAP}${USE_VERB}`, "iu"), // slow week se 500 nikal lo
  new RegExp(String.raw`${NUM}${GAP}${POT}${GAP}${USE_VERB}`, "iu"),
];

function amountFrom(match: RegExpMatchArray | null): number | null {
  if (!match) return null;
  const n = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 && n <= 1_000_000 ? n : null;
}

export function parseSlowWeekCommand(text: string | null | undefined): SlowWeekCommand | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  // Questions ("can I keep 500 for slow week?") are answered, not turned into actions.
  if (/\?\s*$/.test(t) || /^(can|should|how|what|will|am|is|do)\b/i.test(t)) return null;
  for (const re of USE_PATTERNS) {
    const amt = amountFrom(t.match(re));
    if (amt !== null) return { action: "use", amountRupees: amt };
  }
  for (const re of KEEP_PATTERNS) {
    const amt = amountFrom(t.match(re));
    if (amt !== null) return { action: "keep", amountRupees: amt };
  }
  return null;
}
