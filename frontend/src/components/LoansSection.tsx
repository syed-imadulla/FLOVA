// Loans & EMI inside the Udhaar & loans hub ("I have to give" tab): one card per loan with ₹ left, kisht left
// and (when the amount borrowed is known) the interest inside it; "I paid this kisht"; adding a loan by EMI or
// by amount + rate; moving existing "Debt / EMI" bills in; loan details; closing a loan.
// Every money change asks first; nothing is paid to anyone by FLOVA. Interest math is in owed/loanMath.ts.
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { paiseToInput } from "../app/moneyText";
import { todayLocalISO } from "../data/dates";
import { formatINR, toPaise, toPaiseStrict } from "../lib/money";
import { summarizeLoan, type LoanSummary } from "../owed/loanSummary";
import { estimateKisht, formatRate, loanInterest, type RateType } from "../owed/loanMath";
import {
  closeLoan,
  convertBillToLoan,
  createLoan,
  parseRateBp,
  payKisht,
  setLoanDetails,
  validateLoanDetails,
  validateNewLoan,
  type NewLoanInput,
} from "../services/loans";
import type { LoanPrefill } from "../voice/loanSetup";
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

function parseCount(raw: string): number | null {
  const t = raw.trim();
  return t ? Number.parseInt(t, 10) : null;
}

/** Plain sentences about the interest, used on the confirm step and the loan detail. */
function interestLines(i: { totalInterestPaise: number; effectiveRateBp: number }, quoted: { bp: number | null; type: RateType | null }): string[] {
  if (i.totalInterestPaise <= 0) return ["No interest: the kisht add up to exactly what you borrowed."];
  const lines = [`Interest: ${formatINR(i.totalInterestPaise)} in total, about ${formatRate(i.effectiveRateBp)} a year on what you still owe.`];
  if (quoted.bp !== null && quoted.type === "flat" && i.effectiveRateBp > quoted.bp + 100) {
    lines.push(`A ${formatRate(quoted.bp)} flat rate is charged on the full amount every year, so it costs about ${formatRate(i.effectiveRateBp)} a year.`);
  }
  return lines;
}

interface Props {
  loans: LoanWithKisht[];
  /** Upcoming "Debt / EMI" bills that are not part of a loan yet. */
  unlinkedEmiBills: Commitment[];
  onChanged: () => void;
  /** From voice: opens Add loan with these filled in. */
  prefill?: LoanPrefill | null;
}

export function LoansSection({ loans, unlinkedEmiBills, onChanged, prefill }: Props) {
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
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = active.find((x) => x.loan.id === detailId) ?? null;
  const [confirmClose, setConfirmClose] = useState(false);
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState<Commitment | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Add-loan form
  const [mode, setMode] = useState<"emi" | "rate">("emi");
  const [lenderName, setLenderName] = useState("");
  const [lenderKind, setLenderKind] = useState<LoanLenderKind>("finance");
  const [title, setTitle] = useState("");
  const [kishtInput, setKishtInput] = useState("");
  const [kishtLeftInput, setKishtLeftInput] = useState("");
  const [nextDue, setNextDue] = useState("");
  const [every, setEvery] = useState<"month" | "week">("month");
  const [takenOn, setTakenOn] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const [principalInput, setPrincipalInput] = useState("");
  const [totalInput, setTotalInput] = useState("");
  const [rateInput, setRateInput] = useState("");
  const [rateType, setRateType] = useState<RateType>("reducing");
  const [heard, setHeard] = useState<string | null>(null);
  const [preview, setPreview] = useState<NewLoanInput | null>(null);

  function resetForm() {
    setMode("emi");
    setLenderName("");
    setLenderKind("finance");
    setTitle("");
    setKishtInput("");
    setKishtLeftInput("");
    setNextDue("");
    setEvery("month");
    setTakenOn("");
    setShowDetails(false);
    setPrincipalInput("");
    setTotalInput("");
    setRateInput("");
    setRateType("reducing");
    setHeard(null);
    setPreview(null);
    setErr(null);
  }

  function openAdd() {
    resetForm();
    setAdding(true);
  }

  // Voice prefill: open the form once with what was heard. Nothing is saved until "Yes, save".
  useEffect(() => {
    if (!prefill) return;
    resetForm();
    const knowsRate = prefill.principalPaise != null && prefill.rateBp != null && prefill.kishtPaise == null;
    setMode(knowsRate ? "rate" : "emi");
    if (prefill.title) setTitle(prefill.title);
    if (prefill.lenderName) setLenderName(prefill.lenderName);
    if (prefill.kishtPaise) setKishtInput(paiseToInput(prefill.kishtPaise));
    if (prefill.totalKisht) {
      setTotalInput(String(prefill.totalKisht));
      setKishtLeftInput(String(prefill.totalKisht));
    }
    if (prefill.principalPaise) setPrincipalInput(paiseToInput(prefill.principalPaise));
    if (prefill.rateBp != null) setRateInput(String(prefill.rateBp / 100));
    if (prefill.rateType) setRateType(prefill.rateType);
    if (!knowsRate && (prefill.principalPaise || prefill.rateBp != null)) setShowDetails(true);
    setHeard(prefill.heard ?? null);
    setAdding(true);
  }, [prefill]);

  const principalPaise = parsePaise(principalInput);
  const totalKisht = parseCount(totalInput);
  const rateBp = parseRateBp(rateInput);
  const estimated =
    mode === "rate" && principalPaise && totalKisht && totalKisht > 0 && rateBp !== null && Number.isFinite(rateBp)
      ? estimateKisht({ principalPaise, rateBp, rateType, totalKisht, every })
      : 0;

  function handleNext() {
    const detailsOn = mode === "rate" || showDetails;
    if (mode === "rate" && !principalPaise) return setErr("How much did you borrow?");
    if (mode === "rate" && rateBp === null) return setErr("What is the interest rate?");
    if (mode === "rate" && !totalKisht) return setErr("For how many kisht?");
    const kishtPaise = parsePaise(kishtInput) ?? (mode === "rate" ? estimated : 0);
    const kishtLeft = mode === "rate" ? totalKisht ?? Number.NaN : Number.parseInt(kishtLeftInput, 10);
    const input: NewLoanInput = {
      lenderName,
      lenderKind,
      title,
      kishtPaise,
      kishtLeft,
      nextDue,
      kishtEvery: every,
      takenOn: takenOn || null,
      principalPaise: detailsOn ? principalPaise : null,
      totalKisht: detailsOn ? totalKisht : null,
      rateBp: detailsOn && rateBp !== null ? rateBp : null,
      rateType: detailsOn && rateBp !== null ? rateType : null,
    };
    const problem = validateNewLoan(input);
    if (problem) return setErr(problem);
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

  // Loan details editor (in the loan detail sheet)
  const [editingDetails, setEditingDetails] = useState(false);
  const [dPrincipal, setDPrincipal] = useState("");
  const [dTotal, setDTotal] = useState("");
  const [dRate, setDRate] = useState("");
  const [dRateType, setDRateType] = useState<RateType>("reducing");

  function openDetailsEditor(loan: LoanWithKisht) {
    setDPrincipal(loan.principal_paise ? paiseToInput(Number(loan.principal_paise)) : "");
    setDTotal(loan.total_kisht ? String(loan.total_kisht) : "");
    setDRate(loan.interest_rate_bp != null ? String(loan.interest_rate_bp / 100) : "");
    setDRateType(loan.rate_type ?? "reducing");
    setErr(null);
    setEditingDetails(true);
  }

  function saveDetails(loan: LoanWithKisht, s: LoanSummary) {
    const r = parseRateBp(dRate);
    const d = {
      principalPaise: parsePaise(dPrincipal),
      totalKisht: parseCount(dTotal),
      rateBp: r,
      rateType: r === null ? null : dRateType,
    };
    const problem = validateLoanDetails(s.nextKishtPaise, s.kishtLeft, d);
    if (problem) return setErr(problem);
    void run(() => setLoanDetails(loan.id, d), () => setEditingDetails(false));
  }

  const previewInterest = preview
    ? loanInterest({
        kishtPaise: preview.kishtPaise,
        kishtLeft: preview.kishtLeft,
        principalPaise: preview.principalPaise ?? null,
        totalKisht: preview.totalKisht ?? null,
        every: preview.kishtEvery,
      })
    : null;

  const rateTypeOptions = [
    { value: "reducing" as const, label: "Reducing (bank)" },
    { value: "flat" as const, label: "Flat (dealer)" },
  ];

  const rateField = (value: string, set: (v: string) => void, label: string) => (
    <Field label={label}>
      {(id) => <TextInput id={id} inputMode="decimal" value={value} onChange={(e) => set(e.target.value.replace(/[^\d.]/g, ""))} placeholder="e.g. 12" />}
    </Field>
  );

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
          <button
            type="button"
            onClick={() => { setDetailId(loan.id); setConfirmClose(false); setEditingDetails(false); setErr(null); }}
            className="w-full text-left"
          >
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
            {s.interest && s.interest.interestLeftPaise > 0 ? (
              <div className="mt-1.5 text-[13px] text-ink-soft">
                {formatINR(s.interest.interestLeftPaise)} of it is interest · about {formatRate(s.interest.effectiveRateBp)} a year
              </div>
            ) : null}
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
      <Sheet open={!!detail} onClose={() => setDetailId(null)} title={detail ? `${detail.loan.title} · ${detail.loan.lender_name}` : ""}>
        {detail ? (
          <div className="space-y-3">
            <p className="text-[15px] text-ink">
              <b>{formatINR(detail.s.leftPaise)}</b> left · {detail.s.kishtLeft} kisht left · {detail.s.kishtPaid} paid
            </p>

            {editingDetails ? (
              <div className="space-y-2.5 rounded-[16px] border border-line p-3">
                <Field label="How much did you borrow?" hint="After any down payment">
                  {(id) => <MoneyInput id={id} value={dPrincipal} onChange={setDPrincipal} />}
                </Field>
                <Field label="Total kisht in the whole loan (paid + left)">
                  {(id) => <TextInput id={id} inputMode="numeric" value={dTotal} onChange={(e) => setDTotal(e.target.value.replace(/\D/g, ""))} placeholder={String(detail.s.kishtLeft)} />}
                </Field>
                {rateField(dRate, setDRate, "Interest rate a year, as the lender said (optional)")}
                {dRate ? <Segmented value={dRateType} onChange={setDRateType} size="sm" options={rateTypeOptions} /> : null}
                {err ? <Notice tone="danger">{err}</Notice> : null}
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" disabled={busy} onClick={() => setEditingDetails(false)}>Cancel</Button>
                  <Button loading={busy} onClick={() => saveDetails(detail.loan, detail.s)}>Save details</Button>
                </div>
              </div>
            ) : detail.s.interest ? (
              <div className="rounded-[16px] bg-[#F6EFE2] p-3 space-y-1 text-[13.5px] text-ink">
                <p>
                  Borrowed {formatINR(Number(detail.loan.principal_paise))} · paying back{" "}
                  {formatINR(detail.s.nextKishtPaise * Math.max(detail.loan.total_kisht ?? detail.s.kishtLeft, detail.s.kishtLeft))}
                </p>
                {interestLines(detail.s.interest, { bp: detail.loan.interest_rate_bp ?? null, type: detail.loan.rate_type ?? null }).map((l) => (
                  <p key={l}>{l}</p>
                ))}
                {detail.s.interest.interestLeftPaise > 0 ? (
                  <p>Interest still in the kisht left: <b>{formatINR(detail.s.interest.interestLeftPaise)}</b></p>
                ) : null}
                <button type="button" className="text-[13px] font-semibold text-brand-700" onClick={() => openDetailsEditor(detail.loan)}>
                  Change loan details
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="w-full rounded-[14px] border border-dashed border-line p-3 text-left text-[14px] text-ink"
                onClick={() => openDetailsEditor(detail.loan)}
              >
                <b>See the interest:</b> add how much you borrowed →
              </button>
            )}

            <div className="max-h-[30vh] overflow-y-auto divide-y divide-line rounded-[14px] border border-line">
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
            {!editingDetails && err ? <Notice tone="danger">{err}</Notice> : null}
            {confirmClose ? (
              <div className="space-y-2">
                <p className="text-[13px] text-ink">
                  Close this loan? The {detail.s.kishtLeft} kisht still to come are removed from Bills. Paid kisht stay as history.
                </p>
                <Button variant="danger" loading={busy} onClick={() => run(() => closeLoan(detail.loan.id), () => setDetailId(null))}>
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
            <p className="text-[12.5px] text-ink-muted">You can add the amount borrowed later to see the interest.</p>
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
              {previewInterest
                ? interestLines(previewInterest, { bp: preview.rateBp ?? null, type: preview.rateType ?? null }).map((l) => (
                    <p key={l} className="text-[13px] text-ink">{l}</p>
                  ))
                : null}
            </div>
            {mode === "rate" && !parsePaise(kishtInput) ? (
              <p className="text-[12.5px] text-ink">
                The kisht is worked out from the rate. Lenders add fees and round, so check it against your loan papers.
              </p>
            ) : null}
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
            {heard ? <Notice tone="info">FLOVA heard: “{heard}”. Check the details. Nothing is saved yet.</Notice> : null}
            <Segmented
              value={mode}
              onChange={(m) => { setMode(m); setErr(null); }}
              size="sm"
              options={[
                { value: "emi", label: "I know my EMI" },
                { value: "rate", label: "I know amount & rate" },
              ]}
            />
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

            {mode === "emi" ? (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <Field label="Kisht amount">
                    {(id) => <MoneyInput id={id} value={kishtInput} onChange={setKishtInput} />}
                  </Field>
                  <Field label="Kisht left">
                    {(id) => <TextInput id={id} inputMode="numeric" value={kishtLeftInput} onChange={(e) => setKishtLeftInput(e.target.value.replace(/\D/g, ""))} placeholder="e.g. 12" />}
                  </Field>
                </div>
                {showDetails ? (
                  <div className="space-y-2.5 rounded-[16px] border border-line p-3">
                    <p className="text-[13px] font-semibold text-ink">Loan details (optional), to see the interest</p>
                    <Field label="How much did you borrow?" hint="After any down payment">
                      {(id) => <MoneyInput id={id} value={principalInput} onChange={setPrincipalInput} />}
                    </Field>
                    <Field label="Total kisht in the whole loan (paid + left)">
                      {(id) => <TextInput id={id} inputMode="numeric" value={totalInput} onChange={(e) => setTotalInput(e.target.value.replace(/\D/g, ""))} placeholder={kishtLeftInput || "e.g. 24"} />}
                    </Field>
                    {rateField(rateInput, setRateInput, "Interest rate a year, as the lender said (optional)")}
                    {rateInput ? <Segmented value={rateType} onChange={setRateType} size="sm" options={rateTypeOptions} /> : null}
                  </div>
                ) : (
                  <button type="button" className="text-[14px] font-semibold text-brand-700" onClick={() => setShowDetails(true)}>
                    + Add loan amount to see the interest
                  </button>
                )}
              </>
            ) : (
              <>
                <Field label="How much did you borrow?" hint="After any down payment">
                  {(id) => <MoneyInput id={id} value={principalInput} onChange={setPrincipalInput} />}
                </Field>
                <div className="grid grid-cols-2 gap-2.5">
                  {rateField(rateInput, setRateInput, "Interest rate a year")}
                  <Field label="How many kisht?">
                    {(id) => <TextInput id={id} inputMode="numeric" value={totalInput} onChange={(e) => setTotalInput(e.target.value.replace(/\D/g, ""))} placeholder="e.g. 24" />}
                  </Field>
                </div>
                <Segmented value={rateType} onChange={setRateType} size="sm" options={rateTypeOptions} />
                <p className="text-[12.5px] text-ink-muted">
                  Not sure? Banks usually say reducing. Bike and phone dealers often say flat, which costs more.
                </p>
                <Field
                  label="Kisht from your loan papers (if you have it)"
                  hint={estimated > 0 ? `If empty, FLOVA uses about ${formatINR(estimated)}` : undefined}
                >
                  {(id) => <MoneyInput id={id} value={kishtInput} onChange={setKishtInput} />}
                </Field>
              </>
            )}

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
