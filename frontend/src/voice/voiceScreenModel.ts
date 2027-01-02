// =====================================================================
// Flova | Voice screen model
// Pure data and helpers the Voice screen uses: languages, the open list of
// heard entries (PendingBatch) and how each entry is labelled and checked.
// No React, no network: safe to test on its own.
// =====================================================================

import type { VoiceProcessResult } from "../services/voice";
import type { Paise } from "../types/contracts";
import { detectVoiceActions, type VoiceAction, type ActionAsk } from "./voiceActions";
import { type BatchAsk, isVagueNote } from "./batchFollowUp";
import type { ReviewState } from "../screens/AddScreen";
import { isMoneyRecordStatement } from "./extractTransaction";
import { mentionsAmount } from "./spokenCommands";
import { categoryLabel } from "../app/categories";
import { todayLocalISO } from "../data/dates";

export const LANGS = [
  { value: "auto", label: "Auto" },
  { value: "en", label: "English" },
  { value: "hi", label: "हिंदी" },
  { value: "kn", label: "ಕನ್ನಡ" },
  { value: "ta", label: "தமிழ்" },
  { value: "te", label: "తెలుగు" },
  { value: "ml", label: "മലയാളം" },
  { value: "mr", label: "मराठी" },
  { value: "gu", label: "ગુજરાતી" },
  { value: "pa", label: "ਪੰਜਾਬੀ" },
  { value: "hinglish", label: "Hinglish" },
];
export const LANG_KEY = "flova.voiceLanguage";

export const EXAMPLES: Record<string, string[]> = {
  en: ["Earned 850 today", "Spent 150 on food", "Petrol 300 for work", "Received platform payout of 2,000"],
  hi: ["आज 850 कमाए", "खाने पर 150 खर्च किए", "पेट्रोल 300 डाला"],
  kn: ["ಇವತ್ತು 850 ಗಳಿಸಿದೆ", "ಊಟಕ್ಕೆ 150 ಖರ್ಚು", "ಪೆಟ್ರೋಲ್ 300 ಹಾಕಿಸಿದೆ"],
  ta: ["இன்று 850 சம்பாதித்தேன்", "சாப்பாடு 150 செலவு", "பெட்ரோல் 300 போட்டேன்"],
  te: ["ఈరోజు 850 వచ్చింది", "భోజనం 150 ఖర్చు", "పెట్రోల్ 300 పోశాను"],
  ur: ["آج 850 کمائے", "کھانے پر 150 خرچ کیے"],
};

export function readLang(): string {
  try {
    return localStorage.getItem(LANG_KEY) || "auto";
  } catch {
    return "auto";
  }
}

export const DAY_SILENCE_MS = 4000;
export const DAY_MAX_SECONDS = 90;

export type BatchCandidate = NonNullable<VoiceProcessResult["candidates"]>[number];

export function batchTotals(items: BatchCandidate[]): { inPaise: Paise; outPaise: Paise } {
  let inPaise = 0;
  let outPaise = 0;
  for (const c of items) {
    const amt = c.amountPaise ?? c.amount_paise ?? 0;
    if (c.type === "income") inPaise += amt;
    else outPaise += amt;
  }
  return { inPaise, outPaise };
}

/** What is still missing before an entry can be saved (never guessed for the user). */
export function batchItemProblem(c: BatchCandidate): string | null {
  const amt = c.amountPaise ?? c.amount_paise ?? null;
  if (!amt || amt <= 0) return "amount missing";
  if (!c.type) return "money in or out?";
  if (c.type === "expense" && (!c.ownership || c.ownership === "mine") && !c.expenseType && !c.expense_type) return "home or work?";
  return null;
}

export type PendingBatch = {
  items: BatchCandidate[];
  review: ReviewState;
  asking: BatchAsk | null;
  /** Udhaar, savings, wishes, bills, coming money, cash count: saved with the entries on "yes". */
  actions: VoiceAction[];
  actionAsk: ActionAsk | null;
};

// Money words that make a reply a new entry rather than an answer to the open question.
export const STRONG_RECORD_RE =
  /\b(spent|spend|earned|earn|got|received|paid|pay|bought|buy|saved|save|lent|lend|borrowed|owe|owes|gave|took|bill|emi|rent|salary|income|kamaya|kamaye|kharch|kharcha|kharche|diya|diye|liya|liye|bachaya|bachaye)\b|खर्च|कमाए|कमाया|दिया|दिए|लिया|लिए|बचाए|बचाया|बिल|किराया|ಖರ್ಚು|ಗಳಿಸಿ|ಕೊಟ್ಟೆ|ತಗೊಂಡೆ|ಉಳಿಸಿದೆ|ಬಿಲ್|ಬಾಡಿಗೆ|செலவு|சம்பாதி|கொடுத்தேன்|வாங்கினேன்|சேமித்தேன்|பில்|வாடகை|ఖర్చు|సంపాది|ఇచ్చాను|తీసుకున్నాను|దాచాను|బిల్|అద్దె/i;

/** A whole new money sentence ("I want to buy a phone for 8000"), not a fix to the open entry ("no, 800"). */
export function isFreshStatement(text: string): boolean {
  if (!isRecordStatement(text) || !mentionsAmount(text)) return false;
  return !/\b(no|not|change|make it|actually|instead|wrong|correct|it was|it's|it is|only)\b/i.test(text);
}

/** Records money (income, spending, udhaar, savings, a wish, a bill) rather than asking about it. */
export function isRecordStatement(text: string): boolean {
  if (isMoneyRecordStatement(text)) return true;
  return detectVoiceActions(text, todayLocalISO(), { hasActiveGoal: false, activeGoalId: null, activeGoalTitle: null }).actions.length > 0;
}

export function batchItemLabel(c: BatchCandidate): string {
  const note = (c.description ?? "").trim();
  return note && !isVagueNote(note) ? note : categoryLabel(c.category || "other").toLowerCase();
}

export const QUICK_CATEGORIES: Array<{ value: string; label: string }> = [
  { value: "food", label: "Food" },
  { value: "fuel", label: "Fuel" },
  { value: "rent", label: "Rent" },
  { value: "phone", label: "Phone" },
  { value: "transport", label: "Travel" },
  { value: "groceries", label: "Groceries" },
  { value: "medical", label: "Medical" },
  { value: "vehicle", label: "Repair" },
];
