// The open question for something heard that is not a plain spend or income (udhaar, a wish, a bill,
// coming money): who, how much, when. A quick-answer tap or a typed reply answers it; VoiceScreen
// decides what is asked next (nextActionAsk).

import { cx } from "../../ui/kit";
import { actionQuestion, actionQuickAnswers, actionTakesText } from "../../voice/voiceActions";
import type { PendingBatch } from "../../voice/voiceScreenModel";

export type ActionQuestionCardProps = {
  batch: PendingBatch;
  reply: string;
  onReplyChange: (text: string) => void;
  /** Returns false when the reply did not answer the question. `heard` picks the reply language. */
  onAnswer: (value: string, heard: string) => boolean;
  onError: (message: string) => void;
};

export function ActionQuestionCard({ batch, reply, onReplyChange, onAnswer, onError }: ActionQuestionCardProps) {
  const ask = batch.actionAsk;
  if (!ask) return null;
  const act = batch.actions[ask.index];
  const quick = actionQuickAnswers(ask.field);
  const freeText = actionTakesText(ask.field);
  const numeric = ask.field === "amount" || ask.field === "goalTarget";
  const submit = () => {
    if (!reply.trim()) return;
    if (onAnswer(numeric && /^[\d.,\s]+$/.test(reply) ? `₹${reply}` : reply, reply)) onReplyChange("");
    else onError("Please answer the question.");
  };
  return (
    <div className="rounded-[22px] bg-haldi-100 border-[1.5px] border-haldi-300 p-4 space-y-3">
      <p className="font-display text-[20px] font-bold leading-snug text-ink">{actionQuestion(act, ask.field)}</p>
      {quick.length > 0 ? (
        <div className={cx("grid gap-2.5", quick.length === 1 ? "grid-cols-1" : quick.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
          {quick.map((q) => (
            <button
              key={q.value}
              type="button"
              onClick={() => {
                if (!onAnswer(q.value, "")) onError("Please answer the question.");
              }}
              className="min-h-[56px] rounded-[18px] bg-white border-2 border-brand-700 text-brand-800 font-display text-[17px] font-bold active:scale-[0.98]"
            >
              {q.label}
            </button>
          ))}
        </div>
      ) : null}
      {freeText ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            value={reply}
            onChange={(e) => onReplyChange(e.target.value)}
            inputMode={numeric ? "decimal" : "text"}
            placeholder={
              numeric
                ? "Amount in ₹"
                : ask.field === "person"
                  ? "Name"
                  : ask.field === "source"
                    ? "Like Swiggy or Ramesh"
                    : ["dueDate", "wishDate", "payBackDate", "expectedDate"].includes(ask.field)
                      ? "Like 15th, Friday or 2 months"
                      : "Type here"
            }
            aria-label={actionQuestion(act, ask.field)}
            className="flex-1 min-w-0 h-[52px] rounded-[16px] border-[1.5px] border-line bg-white px-4 text-[17px] text-ink outline-none focus:border-brand-700"
          />
          <button type="submit" className="h-[52px] px-5 rounded-[16px] bg-brand-700 text-white text-[16px] font-bold shrink-0">
            OK
          </button>
        </form>
      ) : null}
      <p className="text-[13px] text-ink-muted">{freeText ? "Type it, or tap the mic and say it" : "Tap an answer or say it"}</p>
    </div>
  );
}
