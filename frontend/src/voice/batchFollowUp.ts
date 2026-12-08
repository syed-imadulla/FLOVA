// Follow-up questions for spoken entries before the "Is this right?" sheet asks to save.
// The person answers each missing detail (what it was for, home or work). Nothing is guessed for them.
import { resolveClarificationReply } from "../ai/sessionContext";
import { todayLocalISO } from "../data/dates";
import type { ExpenseType } from "../types/contracts";

export type BatchAsk = { index: number; field: "category" | "expenseType" };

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
}

const VAGUE_NOTE_RE = /^(spent|spend|paid|expense|kharch\w*|kharcha|money|entry|other)$/i;

/** True for a note that says nothing about what the money was for ("spent", "paid"). */
export function isVagueNote(note: string): boolean {
  return VAGUE_NOTE_RE.test(note.trim());
}

/** An expense with no clear purpose: ask "What did you spend it on?" instead of saving "Other". */
export function needsCategory(c: FollowUpCandidate): boolean {
  if (c.type !== "expense") return false;
  if (c.category && c.category !== "other") return false;
  const note = (c.description ?? "").trim();
  return !(note.length > 2 && !isVagueNote(note));
}

/** The next follow-up question for a spoken list, one entry at a time; null when all are answered. */
export function nextBatchAsk(items: FollowUpCandidate[]): BatchAsk | null {
  for (let i = 0; i < items.length; i++) {
    const c = items[i];
    const amt = c.amountPaise ?? c.amount_paise ?? 0;
    if (!amt || amt <= 0) continue; // only "Change" can fix a missing amount
    if (needsCategory(c)) return { index: i, field: "category" };
    if (c.type === "expense" && (!c.ownership || c.ownership === "mine") && !c.expenseType && !c.expense_type) {
      return { index: i, field: "expenseType" };
    }
  }
  return null;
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
