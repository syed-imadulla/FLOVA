// FLOVA | The amounts a person actually said, so an amount from the AI is only used when it was said.
import { normalizeDigits } from "../ai/agents/numberGuard";
import { wordsToDigits } from "./spokenNumbers";

/** Every amount in a sentence, in paise: "1,200", "1.5 lakh", "five hundred", "10k". */
export function amountsSaid(text: string): Set<number> {
  const out = new Set<number>();
  const t = normalizeDigits(wordsToDigits(text)).replace(/(?<=\d),(?=\d)/g, "");
  for (const m of t.matchAll(/(\d+(?:\.\d{1,2})?)\s*(k\b)?/gi)) {
    const rupees = Number(m[1]) * (m[2] ? 1000 : 1);
    if (Number.isFinite(rupees) && rupees > 0) out.add(Math.round(rupees * 100));
  }
  // "डेढ़ सौ" = 150, "ढाई हज़ार" = 2,500, "सवा सौ" = 125, "पौने दो सौ" is left to the person to say.
  for (const m of t.matchAll(/(डेढ़|डेढ|dedh|derh|ढाई|dhai|dhaai|सवा|sawa|sava)\s+(\d+)/giu)) {
    const w = m[1].toLowerCase();
    const f = /डेढ|dedh|derh/u.test(w) ? 1.5 : /ढाई|dhai|dhaai/u.test(w) ? 2.5 : 1.25;
    const rupees = f * Number(m[2]);
    if (Number.isFinite(rupees) && rupees > 0) out.add(Math.round(rupees * 100));
  }
  return out;
}
