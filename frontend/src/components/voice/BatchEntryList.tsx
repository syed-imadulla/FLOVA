// What Flova heard, shown in the "Is this right?" sheet: other things to save (udhaar, wish, bill…),
// each money entry with what it still needs, and the money in / money out totals. Display only.
import { categoryLabel } from "../../app/categories";
import { formatINR } from "../../lib/money";
import { cx } from "../../ui/kit";
import { IconCalendar, IconUser, IconWallet, IconWish } from "../../ui/icons";
import { describeAction } from "../../voice/voiceActions";
import { batchItemProblem, batchTotals, type PendingBatch } from "../../voice/voiceScreenModel";

export function BatchEntryList({ batch }: { batch: PendingBatch }) {
  return (
    <>
      {batch.actions.length > 0 ? (
        <div className="bg-white border-[1.5px] border-line rounded-[22px] overflow-hidden">
          {batch.actions.map((a) => {
            const d = describeAction(a);
            return (
              <div key={a.id} className="flex items-center gap-3 px-4 py-3 border-b border-[#F3EADA] last:border-b-0">
                <span
                  className={cx(
                    "w-11 h-11 shrink-0 rounded-[14px] flex items-center justify-center",
                    d.tone === "in" ? "bg-brand-50 text-brand-800" : d.tone === "out" ? "bg-terra-50 text-terra-800" : "bg-indigo-50 text-indigo-700"
                  )}
                >
                  {a.kind === "saving" || a.kind === "wish" ? <IconWish size={22} /> : a.kind === "bill" || a.kind === "loan" ? <IconCalendar size={22} /> : a.kind === "cash" ? <IconWallet size={22} /> : <IconUser size={22} />}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-[16px] font-semibold text-ink truncate">{d.title}</p>
                  <p className="text-[13px] text-ink-muted truncate">{d.detail}</p>
                </div>
                <span className={cx("font-display tabular-nums text-[19px] font-extrabold", d.tone === "in" ? "text-brand-800" : d.tone === "out" ? "text-terra-600" : "text-ink")}>
                  {d.amountPaise ? formatINR(d.amountPaise) : "—"}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
      {batch.items.length > 0 ? (
      <div className="bg-white border-[1.5px] border-line rounded-[22px] overflow-hidden">
        {batch.items.map((c) => {
          const income = c.type === "income";
          const amt = c.amountPaise ?? c.amount_paise ?? 0;
          const problem = batchItemProblem(c);
          return (
            <div key={c.id} className="flex items-center gap-3 px-4 py-3 border-b border-[#F3EADA] last:border-b-0">
              <span className={cx("w-11 h-11 shrink-0 rounded-[14px] flex items-center justify-center text-[18px] font-bold", income ? "bg-brand-50 text-brand-800" : "bg-terra-50 text-terra-800")}>
                {income ? "↓" : "↑"}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-[16px] font-semibold text-ink truncate">{c.description || categoryLabel(c.category || "other")}</p>
                <p className={cx("text-[13px]", problem ? "text-terra-700 font-semibold" : "text-ink-muted")}>
                  {problem ?? (income ? "Money in" : `Money out${(c.expenseType ?? c.expense_type) ? ` · ${(c.expenseType ?? c.expense_type) === "work" ? "Work" : "Home"}` : ""}`)}
                </p>
              </div>
              <span className={cx("font-display tabular-nums text-[19px] font-extrabold", income ? "text-brand-800" : "text-terra-600")}>
                {income ? "+" : "−"}{formatINR(amt)}
              </span>
            </div>
          );
        })}
      </div>
      ) : null}
      {batch.items.length > 0 && (() => {
        const t = batchTotals(batch.items);
        return (
          <div className="grid grid-cols-2 gap-2.5">
            <div className="bg-brand-50 rounded-[18px] px-3.5 py-2.5">
              <p className="text-[13px] font-semibold text-brand-800">↓ Money in</p>
              <p className="font-display tabular-nums text-[22px] font-extrabold text-brand-800">{formatINR(t.inPaise)}</p>
            </div>
            <div className="bg-terra-50 rounded-[18px] px-3.5 py-2.5">
              <p className="text-[13px] font-semibold text-terra-800">↑ Money out</p>
              <p className="font-display tabular-nums text-[22px] font-extrabold text-terra-600">{formatINR(t.outPaise)}</p>
            </div>
          </div>
        );
      })()}
    </>
  );
}
