// =====================================================================
// FLOVA Phase D | Savings pots
// A pot is a WISH goal with a purpose: kids' school fees, emergency money,
// a festival, or anything else. The purpose is stored in wish_goals.category.
// Pots are labels on money the user chooses to keep aside: nothing here moves,
// locks or reserves real money, and a pot never reduces confirmed cash.
// =====================================================================

import type { Paise } from "../types/contracts";

export type PotKind = "kids_fees" | "emergency" | "festival" | "lean_week" | "general";

export interface PotTemplate {
  kind: PotKind;
  /** Short button label. */
  label: string;
  /** Name filled in for the user (they can change it). */
  defaultName: string;
  /** Hint under the "Need it by" date field. */
  dateHint: string;
}

export const POT_TEMPLATES: PotTemplate[] = [
  { kind: "kids_fees", label: "Kids' fees", defaultName: "Kids' school fees", dateHint: "The day the fees must be paid." },
  { kind: "emergency", label: "Emergency", defaultName: "Emergency money", dateHint: "Optional. Leave empty if there is no date." },
  { kind: "festival", label: "Festival", defaultName: "Festival", dateHint: "The festival day." },
  { kind: "lean_week", label: "Slow-week money", defaultName: "Slow-week money", dateHint: "Optional. Used in short weeks instead of borrowing." },
  { kind: "general", label: "Other", defaultName: "", dateHint: "Optional." },
];

const KIND_WORDS: Array<[PotKind, RegExp]> = [
  [/* kids' fees */ "kids_fees", /\b(fees?|school|tuition|college|books?|uniform|kids?|children)\b|फीस|स्कूल|बच्चों|ಫೀಸ್|ಶುಲ್ಕ|ಶಾಲೆ|ಮಕ್ಕಳ|ఫీజు|బడి|పిల్లల|கட்டணம்|பள்ளி|குழந்தை|ഫീസ്|സ്കൂൾ|فیس|اسکول/i],
  [/* emergency */ "emergency", /\b(emergency|sudden|hospital|medical|doctor|accident)\b|आपात|अचानक|अस्पताल|ತುರ್ತು|ಆಸ್ಪತ್ರೆ|అత్యవసర|ఆసుపత్రి|அவசர|மருத்துவ|അടിയന്തര|ایمرجنسی|ہسپتال/i],
  [/* festival */ "festival", /\b(festival|diwali|deepavali|eid|christmas|pongal|onam|ugadi|dussehra|dasara|holi|sankranti|ramzan|navratri)\b|त्योहार|दिवाली|ईद|होली|ಹಬ್ಬ|ದೀಪಾವಳಿ|ಯುಗಾದಿ|పండుగ|దీపావళి|ఉగాది|பண்டிகை|தீபாவளி|பொங்கல்|ഉത്സവ|ഓണം|تہوار|عید/i],
];

const KNOWN_KINDS = new Set<PotKind>(["kids_fees", "emergency", "festival", "lean_week", "general"]);

/** The pot's purpose: the stored category when it is one of ours, otherwise guessed from the name. */
export function potKindOf(goal: { category?: string | null; title: string }): PotKind {
  if (goal.category && KNOWN_KINDS.has(goal.category as PotKind) && goal.category !== "general") return goal.category as PotKind;
  for (const [kind, re] of KIND_WORDS) if (re.test(goal.title)) return kind;
  return "general";
}

/** Which pot purpose a question is about, if any ("how much for school fees?"). */
export function potKindInText(text: string): PotKind | null {
  for (const [kind, re] of KIND_WORDS) if (re.test(text)) return kind;
  return null;
}

/**
 * Amount to keep aside each day so the rest of a pot is ready on time: the money still needed
 * split over the days left, rounded up to the whole rupee (easier to say and hear).
 * Null when there is no date, nothing left to save, or the date is today or already past.
 */
export function potDailyAsidePaise(remainingPaise: Paise, daysRemaining: number | null): Paise | null {
  if (daysRemaining === null || !Number.isFinite(daysRemaining) || daysRemaining < 1) return null;
  if (!Number.isFinite(remainingPaise) || remainingPaise <= 0) return null;
  return Math.ceil(remainingPaise / daysRemaining / 100) * 100;
}
