// Loans & EMI inside the Udhaar & loans hub ("I have to give" tab): one card per loan with ₹ left and kisht
// left, "I paid this kisht", adding a loan, moving existing "Debt / EMI" bills in, and closing a loan.
// Every money change asks first; nothing is paid to anyone by FLOVA.
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { paiseToInput } from "../app/moneyText";
import { todayLocalISO } from "../data/dates";
import { formatINR, toPaise, toPaiseStrict } from "../lib/money";
import { summarizeLoan, type LoanSummary } from "../owed/loanSummary";
import { closeLoan, convertBillToLoan, createLoan, payKisht, validateNewLoan, type NewLoanInput } from "../services/loans";
import { refreshReminders } from "../notifications/reminderScheduler";
import type { Commitment, LoanLenderKind, LoanWithKisht } from "../types/contracts";
import type { ReviewState } from "../screens/AddScreen";
import { Button, Field, MoneyInput, Notice, Segmented, SelectInput, Sheet, TextInput, cx, formatDay } from "../ui/kit";
import { IconCheckCircle, IconPlus } from "../ui/icons";

const LENDER_KINDS: Array<{ value: LoanLenderKind; label: string }> = [
  { value: "finance", label: "Finance company" },
  { value: "bank", label: "Bank" },
  { value: "app", label: "Loan app" },
  { value: "moneylender", label: "Moneylender" },
  { value: "other", label: "Other" },
];

function parsePaise(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!cleaned) return null;
  try {
    const p = toPaiseStrict(cleaned);
    return p > 0 ? p : null;
  } catch {
    return null;
  }
}

interface Props {
  loans: LoanWithKisht[];
  /** Upcoming "Debt / EMI" bills that are not part of a loan yet. */
  unlinkedEmiBills: Commitment[];
  onChanged: () => void;
}

export function LoansSection({ loans, unlinkedEmiBills, onChanged }: Props) {
  const navigate = useNavigate();
  const today = todayLocalISO();
  const active = useMemo(
    () =>
      loans
        .filter((l) => l.status === "active")
        .map((l) => ({ loan: l, s: summarizeLoan(l, today) }))
        .filter((x) => x.s.kishtLeft > 0),
    [loans, today]
  );

  const [paying, setPaying] = useState<{ loan: LoanWithKisht; s: LoanSummary } | null>(null);
  const [detail, setDetail] = useState<{ loan: LoanWithKisht; s: LoanSummary } | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState<Commitment | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Add-loan form
  const [lenderName, setLenderName] = useState("");
  const [lenderKind, setLenderKind] = useState<LoanLenderKind>("finance");
  const [title, setTitle] = useState("");
  const [kishtInput, setKishtInput] = useState("");
  const [kishtLeftInput, setKishtLeftInput] = useState("");
  const [nextDue, setNextDue] = useState("");
  const [every, setEvery] = useState<"month" | "week">("month");
  const [takenOn, setTakenOn] = useState("");
  const [preview, setPreview] = useState<NewLoanInput | null>(null);

  function openAdd() {
    setLenderName("");
    setLenderKind("finance");
    setTitle("");
    setKishtInput("");
    setKishtLeftInput("");
    setNextDue("");
    setEvery("month");
    setTakenOn("");
    setPreview(null);
    setErr(null);
    setAdding(true);
  }

  function handleNext() {
    const input: NewLoanInput = {
      lenderName,
      lenderKind,
      title,
      kishtPaise: parsePaise(kishtInput) ?? 0,
      kishtLeft: Number.parseInt(kishtLeftInput, 10),
      nextDue,
      kishtEvery: every,
      takenOn: takenOn || null,
    };
    const problem = validateNewLoan(input);
    if (problem) {
      setErr(problem);
      return;
    }
    setErr(null);
    setPreview(input);
  }

  async function run(action: () => Promise<unknown>, after?: () => void) {
    setBusy(true);
    setErr(null);
    try {
      await action();
      void refreshReminders();
      onChanged();
      after?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  async function pay(recordExpense: boolean) {
    if (!paying?.s.nextKishtId) return;
    const { loan, s } = paying;
    await run(
      () => payKisht(s.nextKishtId as string),
      () => {
        setPaying(null);
        if (recordExpense) {
          const state: ReviewState = {
            draft: {
              type: "expense",
              amount: paiseToInput(s.nextKishtPaise),
              category: "emi",
              expenseType: "",
              ownership: "mine",
              date: today,
              note: `${loan.title} kisht · ${loan.lender_name}`,
            },
          };
          navigate("/add", { state });
        }
      }
    );
  }

  // Convert form
  const [moveLender, setMoveLender] = useState("");
  const [moveKind, setMoveKind] = useState<LoanLenderKind>("finance");
  const [moveLeft, setMoveLeft] = useState("");

  return (
    <section className="space-y-2.5" aria-label="Loans and EMI">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="font-display text-[18px] font-bold text-ink">Loans &amp; EMI</h2>
        <button type="button" onClick={openAdd} className="text-[14px] font-semibold text-brand-700 inline-flex items-center gap-1">
          <IconPlus size={16} /> Add loan
        </button>
      </div>

      {active.length === 0 && unlinkedEmiBills.length === 0 ? (
        <div className="bg-white border-[1.5px] border-line rounded-[22px] p-4 text-[14px] text-ink-muted">
          Bike, phone or bank loan with kisht? Add it to see how much is left.
        </div>
      ) : null}

      {active.map(({ loan, s }) => (
        <div key={loan.id} className="bg-white border-[1.5px] border-line rounded-[22px] p-3.5">
          <button type="button" onClick={() => { setDetail({ loan, s }); setConfirmClose(false); setErr(null); }} className="w-full text-left">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-[16px] font-semibold text-ink truncate">{loan.title}</div>
                <div className="text-[13px] text-ink-muted truncate">
                  {loan.lender_name} · {s.kishtLeft} kisht left{s.nextDue ? ` · next ${formatDay(s.nextDue)}` : ""}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-display tabular-nums text-[22px] font-extrabold text-terra-700">{formatINR(s.leftPaise)}</div>
                <div className="text-[12px] text-ink-muted">left</div>
              </div>
            </div>
            <div className="mt-2.5 h-2 rounded-full bg-[#F6EFE2] overflow-hidden" role="img" aria-label={`${s.paidPercent} percent of kisht paid`}>
              <div className="h-full rounded-full bg-terra-400" style={{ width: `${s.paidPercent}%` }} />
            </div>
          </button>
          <button
            type="button"
            onClick={() => { setPaying({ loan, s }); setErr(null); }}
            className="mt-3 w-full min-h-[46px] rounded-[14px] bg-[#F6EFE2] text-[15px] font-semibold text-ink flex items-center justify-center gap-1.5 active:scale-[0.99]"
          >
            <IconCheckCircle size={18} className="text-terra-600" />
            I paid this kisht ({formatINR(s.nextKishtPaise)})
          </button>
        </div>
      ))}

      {unlinkedEmiBills.length > 0 ? (
        <div className="bg-haldi-50 border-[1.5px] border-haldi-200 rounded-[22px] p-3.5 space-y-2">
          <div className="text-[15px] font-semibold text-ink">Move my EMIs here</div>
          <div className="text-[13px] text-ink-muted">Tell FLOVA how many kisht are left, and it shows how much you still owe.</div>
          {unlinkedEmiBills.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => { setMoving(b); setMoveLender(""); setMoveKind("finance"); setMoveLeft(""); setErr(null); }}
              className="w-full min-h-[44px] rounded-[14px] bg-white border border-line px-3 text-left text-[14px] font-semibold text-ink flex items-center justify-between"
            >
              <span className="truncate">{b.title} · {formatINR(toPaise(b.amount))}</span>
              <span className="text-brand-700 shrink-0">Move →</span>
            </button>
          ))}
        </div>
      ) : null}

      {/* I paid this kisht */}
      <Sheet open={!!paying} onClose={() => setPaying(null)} title="I paid this kisht">
        {paying ? (
          <div className="space-y-3">
            <p className="text-[15px] text-ink">
              Paid <b>{formatINR(paying.s.nextKishtPaise)}</b> kisht to <b>{paying.loan.lender_name}</b>
              {paying.s.nextDue ? ` (due ${formatDay(paying.s.nextDue)})` : ""}? Only after you have paid.
            </p>
            <p className="text-[13px] text-ink-muted">
              After this: {formatINR(Math.max(0, paying.s.leftPaise - paying.s.nextKishtPaise))} left · {paying.s.kishtLeft - 1} kisht left.
            </p>
            {err ? <Notice tone="danger">{err}</Notice> : null}
            <Button loading={busy} onClick={() => pay(true)}>Yes, and record the expense</Button>
            <Button variant="secondary" disabled={busy} onClick={() => pay(false)}>Yes, already recorded</Button>
            <Button variant="ghost" disabled={busy} onClick={() => setPaying(null)}>Cancel</Button>
          </div>
        ) : null}
      </Sheet>

      {/* Loan detail */}
      <Sheet open={!!detail} onClose={() => setDetail(null)} title={detail ? `${detail.loan.title} · ${detail.loan.lender_name}` : ""}>
        {detail ? (
          <div className="space-y-3">
            <p className="text-[15px] text-ink">
              <b>{formatINR(detail.s.leftPaise)}</b> left · {detail.s.kishtLeft} kisht left · {detail.s.kishtPaid} paid
            </p>
            <div className="max-h-[38vh] overflow-y-auto divide-y divide-line rounded-[14px] border border-line">
              {[...detail.loan.kisht]
                .filter((k) => k.status !== "cancelled")
                .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
                .map((k) => (
                  <div key={k.id} className="flex items-center justify-between px-3 py-2 text-[14px]">
                    <span className={cx(k.status === "paid" ? "text-ink-muted" : "text-ink")}>{formatDay(k.dueDate)}</span>
                    <span className={cx("tabular-nums", k.status === "paid" ? "text-brand-700" : "text-ink")}>
                      {formatINR(k.amountPaise)} {k.status === "paid" ? "· paid" : ""}
                    </span>
                  </div>
                ))}
            </div>
            {err ? <Notice tone="danger">{err}</Notice> : null}
            {confirmClose ? (
              <div className="space-y-2">
                <p className="text-[13px] text-ink">
                  Close this loan? The {detail.s.kishtLeft} kisht still to come are removed from Bills. Paid kisht stay as history.
                </p>
                <Button variant="danger" loading={busy} onClick={() => run(() => closeLoan(detail.loan.id), () => setDetail(null))}>
                  Yes, close the loan
                </Button>
                <Button variant="secondary" disabled={busy} onClick={() => setConfirmClose(false)}>Keep it</Button>
              </div>
            ) : (
              <Button variant="secondary" onClick={() => setConfirmClose(true)}>Paid off early or added by mistake? Close it</Button>
            )}
          </div>
        ) : null}
      </Sheet>

      {/* Move a Debt / EMI bill into a loan */}
      <Sheet open={!!moving} onClose={() => setMoving(null)} title={moving ? `Move "${moving.title}"` : ""}>
        {moving ? (
          <div className="space-y-3">
            <p className="text-[13px] text-ink-muted">
              Kisht {formatINR(toPaise(moving.amount))}, next on {formatDay(moving.due_date)}.
            </p>
            <Field label="Who gave the loan?">
              {(id) => <TextInput id={id} value={moveLender} onChange={(e) => setMoveLender(e.target.value)} placeholder="e.g. Bajaj Finance" />}
            </Field>
            <Field label="Type">
              {(id) => (
                <SelectInput id={id} value={moveKind} onChange={(e) => setMoveKind(e.target.value as LoanLenderKind)}>
                  {LENDER_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </SelectInput>
              )}
            </Field>
            <Field label="How many kisht are left (including this one)?">
              {(id) => <TextInput id={id} inputMode="numeric" value={moveLeft} onChange={(e) => setMoveLeft(e.target.value.replace(/\D/g, ""))} placeholder="e.g. 12" />}
            </Field>
            {err ? <Notice tone="danger">{err}</Notice> : null}
            <Button
              loading={busy}
              onClick={() =>
                run(
                  () => convertBillToLoan({ commitmentId: moving.id, lenderName: moveLender, lenderKind: moveKind, kishtLeft: Number.parseInt(moveLeft, 10) }),
                  () => setMoving(null)
                )
              }
            >
              Move to loans
            </Button>
          </div>
        ) : null}
      </Sheet>

      {/* Add a loan */}
      <Sheet open={adding} onClose={() => setAdding(false)} title={preview ? "Is this right?" : "Add a loan"}>
        {preview ? (
          <div className="space-y-3">
            <div className="rounded-[16px] bg-[#F6EFE2] p-3.5 space-y-1">
              <p className="text-[13px] font-semibold text-ink-soft">I have to give this back</p>
              <p className="text-[22px] font-extrabold tabular-nums text-ink">{formatINR(preview.kishtPaise * preview.kishtLeft)}</p>
              <p className="text-[13px] text-ink">
                {preview.title} · {preview.lenderName}: {preview.kishtLeft} kisht of {formatINR(preview.kishtPaise)}, every {preview.kishtEvery}, from {formatDay(preview.nextDue)}
              </p>
            </div>
            <p className="text-[12.5px] text-ink-muted">
              Only the kisht due soon are kept out of "You can spend today", not the whole loan.
            </p>
            {err ? <Notice tone="danger">{err}</Notice> : null}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => setPreview(null)}>Edit</Button>
              <Button loading={busy} icon={<IconCheckCircle size={18} />} onClick={() => run(() => createLoan(preview), () => setAdding(false))}>
                Yes, save
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <Field label="Who gave the loan?">
              {(id) => <TextInput id={id} value={lenderName} onChange={(e) => setLenderName(e.target.value)} placeholder="e.g. Bajaj Finance, SBI" />}
            </Field>
            <Field label="Type">
              {(id) => (
                <SelectInput id={id} value={lenderKind} onChange={(e) => setLenderKind(e.target.value as LoanLenderKind)}>
                  {LENDER_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </SelectInput>
              )}
            </Field>
            <Field label="What is it for?">
              {(id) => <TextInput id={id} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Bike, Phone" />}
            </Field>
            <div className="grid grid-cols-2 gap-2.5">
              <Field label="Kisht amount">
                {(id) => <MoneyInput id={id} value={kishtInput} onChange={setKishtInput} />}
              </Field>
              <Field label="Kisht left">
                {(id) => <TextInput id={id} inputMode="numeric" value={kishtLeftInput} onChange={(e) => setKishtLeftInput(e.target.value.replace(/\D/g, ""))} placeholder="e.g. 12" />}
              </Field>
            </div>
            <Field label="Next kisht date">
              {(id) => <TextInput id={id} type="date" value={nextDue} onChange={(e) => setNextDue(e.target.value)} />}
            </Field>
            <Segmented
              value={every}
              onChange={setEvery}
              size="sm"
              options={[
                { value: "month", label: "Every month" },
                { value: "week", label: "Every week" },
              ]}
            />
            <Field label="When did you take it? (optional)">
              {(id) => <TextInput id={id} type="date" max={today} value={takenOn} onChange={(e) => setTakenOn(e.target.value)} />}
            </Field>
            {err ? <Notice tone="danger">{err}</Notice> : null}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
              <Button onClick={handleNext}>Next</Button>
            </div>
          </div>
        )}
      </Sheet>
    </section>
  );
}
