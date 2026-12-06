import type { AssistantTurn } from "../sessionContext";
import { isMoneyRecordStatement } from "../../voice/extractTransaction";
import { detectPeriod } from "./fallbackComposer";

export interface Exchange {
  question: string;
  answer: string;
  ts: number;
}

export const FOLLOW_UP_WINDOW_MS = 5 * 60 * 1000;
export const MAX_HISTORY = 3;

const LATIN_FOLLOW_UP_RE =
  /^(and|but|also|so|then|what about|how about|why|how come|same for|aur|toh|phir)\b/i;

const INDIC_FOLLOW_UP_PREFIXES = [
  "और",
  "तो",
  "फिर",
  "ಮತ್ತೆ",
  "ಮತ್ತು",
  "ಹಾಗಾದರೆ",
  "మరి",
  "అలాగే",
  "அப்போ",
  "மற்றும்",
] as const;

const REFERENCE_WORD_RE = /\b(that|it|this one|those|them|the same)\b/i;

const PERIOD_WORDS_RE =
  /\b(today'?s?|this week|last week|this month|week|weekly|month|monthly|my day)\b|आज|ಇವತ್ತು|ಇಂದು|ఈ ?రోజు|இன்று|ഇന്ന്|آج|महीने|महीना|ತಿಂಗಳ\S*|నెల\S*|மாத\S*|മാസ\S*|مہینے|हफ्ते|सप्ताह|ವಾರ\S*|వారం|வாரம்|ആഴ്ച|ہفتے/gi;

export function recentExchanges(turns: AssistantTurn[], now: number): Exchange[] {
  const out: Exchange[] = [];
  for (let i = 0; i < turns.length - 1; i++) {
    const cur = turns[i];
    const next = turns[i + 1];
    if (
      cur.role === "user" &&
      cur.intent === "financial_query" &&
      next.role === "assistant" &&
      next.intent === "financial_query"
    ) {
      if (now - next.ts <= FOLLOW_UP_WINDOW_MS) {
        out.push({ question: cur.text, answer: next.text, ts: next.ts });
      }
      i++;
    }
  }
  return out.slice(-MAX_HISTORY);
}

export function isFollowUp(question: string): boolean {
  const q = question.trim();
  if (!q) return false;
  if (isMoneyRecordStatement(q)) return false;
  const words = q.split(/\s+/);
  if (words.length > 8) return false;
  if (LATIN_FOLLOW_UP_RE.test(q)) return true;
  if (INDIC_FOLLOW_UP_PREFIXES.some((w) => q.startsWith(w))) return true;
  if (REFERENCE_WORD_RE.test(q)) return true;
  if (words.length <= 3) return true;
  return false;
}

export function buildEffectiveQuestion(question: string, previous: Exchange): string {
  const prevPart =
    detectPeriod(question) !== null
      ? previous.question.replace(PERIOD_WORDS_RE, " ").replace(/\s+/g, " ").trim()
      : previous.question;
  return `${question.trim()} ${prevPart}`.trim();
}
