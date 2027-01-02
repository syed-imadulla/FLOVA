// The open question for one heard entry in the "Is this right?" sheet: what it was for, home or
// work, the bill, cash or UPI, money in from where, or where the money came from. A tap answers it;
// VoiceScreen decides what is asked next (nextBatchAsk) and says it aloud.

import { formatINR } from "../../lib/money";
import { countMissingPaymentMethod } from "../../voice/batchFollowUp";
import { fundsChoices, fundsQuestion, fundsShortFor, type FundsAnswer, type KnownMoney } from "../../voice/fundsCheck";
import { batchAskLine } from "../../voice/voiceMessages";
import { QUICK_CATEGORIES, batchItemLabel, type BatchCandidate, type PendingBatch } from "../../voice/voiceScreenModel";

export type BatchQuestionCardProps = {
  batch: PendingBatch;
  money: KnownMoney | null;
  onFunds: (answer: FundsAnswer) => void;
  /** toAllWithoutMethod: the same cash/UPI answer for every entry still missing it. */
  onAnswer: (patch: Partial<BatchCandidate>, toAllWithoutMethod?: boolean) => void;
};

export function BatchQuestionCard({ batch, money, onFunds, onAnswer }: BatchQuestionCardProps) {
  const ask = batch.asking;
  if (!ask) return null;
  const c = batch.items[ask.index];
  const amt = c.amountPaise ?? c.amount_paise ?? 0;
  if (ask.field === "funds") {
    const s = fundsShortFor(batch.items, ask.index, money, batch.actions);
    return (
      <div className="rounded-[22px] bg-haldi-100 border-[1.5px] border-haldi-300 p-4 space-y-3">
        <p className="font-display text-[20px] font-bold leading-snug text-ink">
          {s ? fundsQuestion(s, "en") : `Where did ${formatINR(amt)} come from?`}
        </p>
        <div className="grid grid-cols-1 gap-2.5">
          {(s ? fundsChoices(s) : [{ value: "had_more" as const, label: "I had the money" }]).map((q) => (
            <button
              key={q.value}
              type="button"
              onClick={() => onFunds(q.value)}
              className="min-h-[56px] rounded-[18px] bg-white border-2 border-brand-700 text-brand-800 font-display text-[17px] font-bold active:scale-[0.98]"
            >
              {q.label}
            </button>
          ))}
        </div>
        <p className="text-[13px] text-ink-muted">Nothing is saved until you answer. Tap an answer or say it.</p>
      </div>
    );
  }
  return (
    <div className="rounded-[22px] bg-haldi-100 border-[1.5px] border-haldi-300 p-4 space-y-3">
      <p className="font-display text-[20px] font-bold leading-snug text-ink">
        {ask.field === "category"
          ? `What did you spend ${formatINR(amt)} on?`
          : ask.field === "paymentMethod" || ask.field === "inflowCategory" || ask.field === "bill"
            ? batchAskLine(
                "en",
                ask.field,
                amt,
                ask.field === "bill" && c.billMatch ? c.billMatch.title.toLowerCase() : batchItemLabel(c),
                c.type === "income"
              )
            : `${formatINR(amt)} on ${batchItemLabel(c)}: home or work?`}
      </p>
      {ask.field === "bill" ? (
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onAnswer({ billConfirmed: true })}
            className="min-h-[60px] rounded-[18px] bg-white border-2 border-brand-700 text-brand-800 font-display text-[17px] font-bold active:scale-[0.98]"
          >
            Yes, mark it paid
          </button>
          <button
            type="button"
            onClick={() => onAnswer({ billConfirmed: false })}
            className="min-h-[60px] rounded-[18px] bg-white border-2 border-line text-ink font-display text-[17px] font-bold active:scale-[0.98]"
          >
            No, something else
          </button>
        </div>
      ) : ask.field === "paymentMethod" ? (
        <div className="space-y-2.5">
          <div className="grid grid-cols-3 gap-2.5">
            {(["cash", "upi", "bank"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onAnswer({ paymentMethod: m, payment_method: m })}
                className="min-h-[60px] rounded-[18px] bg-white border-2 border-brand-700 text-brand-800 font-display text-[19px] font-bold active:scale-[0.98]"
              >
                {m === "cash" ? "Cash" : m === "upi" ? "UPI" : "Bank"}
              </button>
            ))}
          </div>
          {countMissingPaymentMethod(batch.items) > 1 ? (
            <div className="flex flex-wrap gap-2">
              {(["cash", "upi"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onAnswer({ paymentMethod: m, payment_method: m }, true)}
                  className="min-h-[46px] rounded-full bg-white border-[1.5px] border-line px-4 text-[16px] font-semibold text-ink active:scale-[0.98]"
                >
                  {m === "cash" ? "All by cash" : "All by UPI"}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : ask.field === "inflowCategory" ? (
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["earned", "I earned it"],
              ["family_support", "Family gave it"],
              ["pocket_money", "Pocket money"],
              ["gift", "Gift"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => onAnswer({ inflowCategory: v, inflow_category: v })}
              className="min-h-[46px] rounded-full bg-white border-[1.5px] border-line px-4 text-[16px] font-semibold text-ink active:scale-[0.98]"
            >
              {label}
            </button>
          ))}
        </div>
      ) : ask.field === "expenseType" ? (
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onAnswer({ expenseType: "living", expense_type: "living" })}
            className="min-h-[60px] rounded-[18px] bg-white border-2 border-brand-700 text-brand-800 font-display text-[19px] font-bold active:scale-[0.98]"
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => onAnswer({ expenseType: "work", expense_type: "work" })}
            className="min-h-[60px] rounded-[18px] bg-white border-2 border-terra-600 text-terra-700 font-display text-[19px] font-bold active:scale-[0.98]"
          >
            Work
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {QUICK_CATEGORIES.map((q) => (
            <button
              key={q.value}
              type="button"
              onClick={() => onAnswer({ category: q.value, description: q.label })}
              className="min-h-[46px] rounded-full bg-white border-[1.5px] border-line px-4 text-[16px] font-semibold text-ink active:scale-[0.98]"
            >
              {q.label}
            </button>
          ))}
        </div>
      )}
      <p className="text-[13px] text-ink-muted">Tap an answer or say it</p>
    </div>
  );
}
