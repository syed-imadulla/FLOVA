// Udhaar & loans — one place for money between you and people: what you have to give, what you will get,
// and confirmation-gated lending, borrowing and repayments. The two sides are never netted, and nothing
// here moves money on its own.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type { LoanPrefill } from "../voice/loanSetup";
import { buildDebtPlannerModel } from "../app/debtPlannerModel";
import { useFinancialIntelligence } from "../app/useFinancialIntelligence";
import { todayLocalISO } from "../data/dates";
import { useDataVersion } from "../data/DataVersionProvider";
import { formatINR, toPaiseStrict } from "../lib/money";
import {
  computeMoneyOverview,
  createPeerDebt,
  createPerson,
  listDebtSettlements,
  listPeerDebts,
  listPeople,
  recordDebtSettlement,
  recordGiftTransaction,
  type MoneyOverview,
} from "../services/peerDebts";
import { listGroupExpenses, listGroupSplits, settleGroupShares } from "../services/groupExpenses";
import { groupSharesByPerson, type PersonGroupShare } from "../owed/groupShares";
import { PaymentModeChoice } from "../app/PaymentModeChoice";
import { listLoans } from "../services/loans";
import { listCommitments } from "../services/data";
import { LoansSection } from "../components/LoansSection";
import { owedTotals } from "../owed/owedTotals";
import type { Commitment, DebtSettlement, GroupExpense, GroupExpenseSplit, LoanWithKisht, PeerDebt, PeerDebtDirection, Person, SettlementPaymentMode } from "../types/contracts";
import { Button, Card, Field, MoneyInput, Notice, Screen, SectionTitle, Segmented, SelectInput, Skeleton, TextInput, cx, formatDay } from "../ui/kit";
import { IconArrowDown, IconArrowUp, IconCheckCircle, IconMic, IconPlus, IconUser } from "../ui/icons";

type MoneyTab = "receive" | "repay";

function parseRupees(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!cleaned) return null;
  try {
    const p = toPaiseStrict(cleaned);
    return p > 0 ? p : null;
  } catch {
    return null;
  }
}

export function MoneyScreen() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { version, bump } = useDataVersion();
  const { data: intel } = useFinancialIntelligence({ horizonDays: 30 });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [debts, setDebts] = useState<PeerDebt[]>([]);
  const [, setSettlements] = useState<DebtSettlement[]>([]);
  const [groupSplits, setGroupSplits] = useState<GroupExpenseSplit[]>([]);
  const [groupExpenses, setGroupExpenses] = useState<GroupExpense[]>([]);
  const [loans, setLoans] = useState<LoanWithKisht[]>([]);
  const [emiBills, setEmiBills] = useState<Commitment[]>([]);
  // After the first load the loans section stays mounted during refreshes, so an open sheet
  // (loan details, I paid this kisht) is not closed by the reload that follows a save.
  const [loansLoaded, setLoansLoaded] = useState(false);
  const [tab, setTab] = useState<MoneyTab>("repay");
  // From voice ("I took a bike on EMI ..."): open Add loan once, then drop it from history so Back
  // or a reload does not open it again.
  const location = useLocation();
  const routerNavigate = useNavigate();
  const [loanPrefill] = useState<LoanPrefill | null>(
    () => (location.state as { loanPrefill?: LoanPrefill } | null)?.loanPrefill ?? null
  );
  useEffect(() => {
    if ((location.state as { loanPrefill?: LoanPrefill } | null)?.loanPrefill) {
      routerNavigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
  }, [location, routerNavigate]);

  // Read-only repayment budget simulator state

  // Record Borrowing / Lending / Gift state
  const [showRecord, setShowRecord] = useState(false);
  const [entryKind, setEntryKind] = useState<"loan" | "gift">("loan");
  const [giftDir, setGiftDir] = useState<"received" | "given">("received");
  const [recordDir, setRecordDir] = useState<PeerDebtDirection>("they_owe");
  const [selectedPersonId, setSelectedPersonId] = useState<string>("");
  const [quickPersonName, setQuickPersonName] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [dateInput, setDateInput] = useState(todayLocalISO());
  const [dueDateInput, setDueDateInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [confirmPreview, setConfirmPreview] = useState(false);
  const [recordErr, setRecordErr] = useState<string | null>(null);
  const [savingRecord, setSavingRecord] = useState(false);

  // Repayment / Settlement state
  const [settlingDebt, setSettlingDebt] = useState<(PeerDebt & { personName: string }) | null>(null);
  const [settleMode, setSettleMode] = useState<SettlementPaymentMode | null>(null);
  // Group shares with one person, settled together ("Paid back" / "Got it back" on Udhaar).
  const [settlingShare, setSettlingShare] = useState<PersonGroupShare | null>(null);
  const [shareAmountInput, setShareAmountInput] = useState("");
  const [shareDateInput, setShareDateInput] = useState(todayLocalISO());
  const [shareMode, setShareMode] = useState<SettlementPaymentMode | null>(null);
  const [shareErr, setShareErr] = useState<string | null>(null);
  const [savingShare, setSavingShare] = useState(false);
  // The repayment card opens above the list: bring it into view instead of making people scroll up.
  const settleCardRef = useRef<HTMLDivElement | null>(null);
  const shareCardRef = useRef<HTMLDivElement | null>(null);
  const [settleAmountInput, setSettleAmountInput] = useState("");
  const [settleDateInput, setSettleDateInput] = useState(todayLocalISO());
  const [settleNoteInput, setSettleNoteInput] = useState("");
  const [settleErr, setSettleErr] = useState<string | null>(null);
  const [savingSettle, setSavingSettle] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [p, d, s, gs, ge, ln, bills] = await Promise.all([
        listPeople(),
        listPeerDebts(),
        listDebtSettlements(),
        listGroupSplits().catch(() => [] as GroupExpenseSplit[]),
        listGroupExpenses().catch(() => [] as GroupExpense[]),
        listLoans().catch(() => [] as LoanWithKisht[]),
        listCommitments("upcoming").catch(() => [] as Commitment[]),
      ]);
      setPeople(p);
      setDebts(d);
      setSettlements(s);
      setGroupSplits(gs);
      setGroupExpenses(ge);
      setLoans(ln);
      setEmiBills(bills.filter((b) => b.kind === "debt" && !b.loan_id));
      setLoansLoaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load money records.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, version]);

  // Handle deep-linked actions from PeopleScreen (?mode=lend|borrow&personId=... or ?settle=...)
  useEffect(() => {
    const mode = searchParams.get("mode");
    const pId = searchParams.get("personId");
    const settleId = searchParams.get("settle");

    if (mode === "lend" || mode === "borrow") {
      setRecordDir(mode === "lend" ? "they_owe" : "you_owe");
      if (pId) setSelectedPersonId(pId);
      setShowRecord(true);
      setConfirmPreview(false);
      setSearchParams({}, { replace: true });
    } else if (settleId && debts.length > 0) {
      const target = debts.find((d) => d.id === settleId);
      if (target) {
        const pName = people.find((p) => p.id === target.person_id)?.name ?? "Person";
        setSettlingDebt({ ...target, personName: pName });
        setSettleAmountInput((target.remaining_amount_paise / 100).toString());
        setSettleMode(null);
        setSettleErr(null);
        setTab(target.direction === "they_owe" ? "receive" : "repay");
        setSearchParams({}, { replace: true });
      }
    }
  }, [searchParams, setSearchParams, debts, people]);

  const overview: MoneyOverview = useMemo(
    () => computeMoneyOverview(people, debts, groupSplits),
    [people, debts, groupSplits]
  );
  const items = tab === "receive" ? overview.receivables : overview.payables;
  // The "I have to give" total also counts kisht left on loans (same total as Home and the slow-week card).
  const totals = useMemo(() => owedTotals(debts, groupSplits, loans, todayLocalISO()), [debts, groupSplits, loans]);
  const activeReceiveCount = useMemo(
    () => overview.receivables.filter((d) => d.status === "active" || d.status === "partially_settled").length,
    [overview.receivables]
  );
  const activeRepayCount = useMemo(
    () => overview.payables.filter((d) => d.status === "active" || d.status === "partially_settled").length,
    [overview.payables]
  );

  const planner = useMemo(() => {
    const today = intel?.todayISO ?? todayLocalISO();
    return buildDebtPlannerModel({
      debtPlan: intel?.debtPlan ?? null,
      safeToSpend: intel?.safeToSpend ?? null,
      peerDebts: debts.map((d) => ({
        id: d.id,
        personId: d.person_id,
        personName: people.find((p) => p.id === d.person_id)?.name,
        direction: d.direction,
        totalAmountPaise: d.total_amount_paise,
        remainingAmountPaise: d.remaining_amount_paise,
        status: d.status,
        dueDate: d.due_date,
        createdAt: d.created_at,
      })),
      groupSplits: groupSplits.map((gs) => ({
        id: gs.id,
        groupExpenseId: gs.group_expense_id,
        isSelf: gs.is_self,
        personId: gs.person_id,
        direction: gs.direction,
        shareAmountPaise: gs.share_amount_paise,
        remainingAmountPaise: gs.remaining_amount_paise,
        status: gs.status,
        createdAt: gs.created_at,
      })),
      todayISO: today,
      simulatedDailyBudgetPaise: null,
    });
  }, [intel, debts, people, groupSplits]);

  function openNewRecord(dir: PeerDebtDirection) {
    setEntryKind("loan");
    setGiftDir("received");
    setRecordDir(dir);
    setSelectedPersonId(people[0]?.id ?? "__new__");
    setQuickPersonName("");
    setAmountInput("");
    setDateInput(todayLocalISO());
    setDueDateInput("");
    setNoteInput("");
    setConfirmPreview(false);
    setRecordErr(null);
    setShowRecord(true);
  }

  function handlePreviewRecord() {
    setRecordErr(null);
    const paise = parseRupees(amountInput);
    if (!paise || paise <= 0) {
      setRecordErr("Enter a valid amount greater than ₹0.");
      return;
    }
    if (entryKind === "loan" && (selectedPersonId === "__new__" || !selectedPersonId)) {
      if (!quickPersonName.trim()) {
        setRecordErr("Select a person or enter a new person's name.");
        return;
      }
    }
    setConfirmPreview(true);
  }

  async function handleConfirmRecord() {
    setRecordErr(null);
    const paise = parseRupees(amountInput);
    if (!paise || paise <= 0) {
      setRecordErr("Invalid amount.");
      return;
    }
    setSavingRecord(true);
    try {
      if (entryKind === "gift") {
        const pName =
          selectedPersonId && selectedPersonId !== "__new__"
            ? people.find((p) => p.id === selectedPersonId)?.name ?? null
            : quickPersonName.trim() || null;
        await recordGiftTransaction({
          direction: giftDir,
          amountPaise: paise,
          personName: pName,
          date: dateInput,
          note: noteInput || null,
        });
        setShowRecord(false);
        setConfirmPreview(false);
        bump();
        return;
      }

      let personId = selectedPersonId;
      if (!personId || personId === "__new__") {
        const created = await createPerson({ name: quickPersonName.trim() });
        personId = created.id;
      }
      await createPeerDebt({
        personId,
        direction: recordDir,
        totalAmountPaise: paise,
        dueDate: dueDateInput || null,
        reason: noteInput || null,
        createdAt: `${dateInput}T12:00:00Z`,
      });
      setShowRecord(false);
      setConfirmPreview(false);
      setTab(recordDir === "they_owe" ? "receive" : "repay");
      bump();
    } catch (err) {
      setRecordErr(err instanceof Error ? err.message : "Could not save record.");
    } finally {
      setSavingRecord(false);
    }
  }

  async function handleConfirmSettlement() {
    if (!settlingDebt) return;
    setSettleErr(null);
    const paise = parseRupees(settleAmountInput);
    if (!paise || paise <= 0) {
      setSettleErr("Enter a repayment amount greater than ₹0.");
      return;
    }
    if (paise > settlingDebt.remaining_amount_paise) {
      setSettleErr(`Amount cannot exceed remaining ${formatINR(settlingDebt.remaining_amount_paise)}.`);
      return;
    }
    if (!settleMode) {
      setSettleErr("Choose cash, UPI or bank.");
      return;
    }
    setSavingSettle(true);
    try {
      await recordDebtSettlement(settlingDebt, {
        direction: settlingDebt.direction === "you_owe" ? "repayment_out" : "repayment_in",
        amountPaise: paise,
        settledAt: `${settleDateInput}T12:00:00Z`,
        notes: settleNoteInput || null,
        paymentMode: settleMode,
      });
      setSettlingDebt(null);
      bump();
    } catch (err) {
      setSettleErr(err instanceof Error ? err.message : "Could not record repayment.");
    } finally {
      setSavingSettle(false);
    }
  }

  const groupShares = useMemo(
    () => groupSharesByPerson(groupSplits, groupExpenses, people),
    [groupSplits, groupExpenses, people]
  );
  const tabShares = groupShares.filter((g) => (tab === "receive" ? g.direction === "they_owe" : g.direction === "you_owe"));

  useEffect(() => {
    if (settlingDebt) settleCardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [settlingDebt]);
  useEffect(() => {
    if (settlingShare) shareCardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [settlingShare]);

  function openShareSettle(g: PersonGroupShare) {
    setSettlingDebt(null);
    setSettlingShare(g);
    setShareAmountInput((g.remainingPaise / 100).toString());
    setShareDateInput(todayLocalISO());
    setShareMode(null);
    setShareErr(null);
  }

  async function handleConfirmShareSettlement() {
    if (!settlingShare) return;
    setShareErr(null);
    const paise = parseRupees(shareAmountInput);
    if (!paise || paise <= 0) {
      setShareErr("Enter an amount greater than ₹0.");
      return;
    }
    if (paise > settlingShare.remainingPaise) {
      setShareErr(`Amount cannot be more than ${formatINR(settlingShare.remainingPaise)}.`);
      return;
    }
    if (!shareMode) {
      setShareErr("Choose cash, UPI or bank.");
      return;
    }
    setSavingShare(true);
    try {
      await settleGroupShares(settlingShare.splits, {
        amountPaise: paise,
        paymentMode: shareMode,
        settledAt: `${shareDateInput}T12:00:00Z`,
      });
      setSettlingShare(null);
      bump();
    } catch (err) {
      setShareErr(err instanceof Error ? err.message : "Could not save. Please try again.");
    } finally {
      setSavingShare(false);
    }
  }

  const previewPersonName =
    selectedPersonId && selectedPersonId !== "__new__"
      ? people.find((p) => p.id === selectedPersonId)?.name ?? "Person"
      : quickPersonName.trim();
  const previewPaise = parseRupees(amountInput) ?? 0;

  return (
    <Screen title="Udhaar & loans" subtitle="Udhaar from people, group shares and loans" back="/more">
      {error ? <Notice tone="danger">{error}</Notice> : null}

      {/* Two totals that double as the list switch */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          aria-pressed={tab === "repay"}
          onClick={() => setTab("repay")}
          className={cx(
            "rounded-[22px] p-3.5 text-left border-[2px] transition-colors",
            tab === "repay" ? "bg-terra-50 border-terra-600" : "bg-white border-line"
          )}
        >
          <span className="flex items-center gap-1.5 text-[14px] font-semibold text-terra-800">
            <span className="grid place-items-center w-6 h-6 rounded-full bg-terra-600 text-white shrink-0"><IconArrowUp size={14} /></span>
            I have to give
          </span>
          <span className="block text-[12.5px] text-ink-muted mt-0.5">{activeRepayCount} {activeRepayCount === 1 ? "person" : "people"}{overview.groupToRepayPaise > 0 ? " + group" : ""}{totals.activeLoanCount > 0 ? ` + ${totals.activeLoanCount} ${totals.activeLoanCount === 1 ? "loan" : "loans"}` : ""}</span>
          <span className="block font-display tabular-nums text-[26px] font-extrabold leading-tight text-terra-800 mt-1 whitespace-nowrap">
            {formatINR(totals.givePaise)}
          </span>
        </button>
        <button
          type="button"
          aria-pressed={tab === "receive"}
          onClick={() => setTab("receive")}
          className={cx(
            "rounded-[22px] p-3.5 text-left border-[2px] transition-colors",
            tab === "receive" ? "bg-brand-50 border-brand-700" : "bg-white border-line"
          )}
        >
          <span className="flex items-center gap-1.5 text-[14px] font-semibold text-brand-800">
            <span className="grid place-items-center w-6 h-6 rounded-full bg-brand-700 text-white shrink-0"><IconArrowDown size={14} /></span>
            I will get
          </span>
          <span className="block text-[12.5px] text-ink-muted mt-0.5">{activeReceiveCount} {activeReceiveCount === 1 ? "person" : "people"}{overview.groupToReceivePaise > 0 ? " + group" : ""}</span>
          <span className="block font-display tabular-nums text-[26px] font-extrabold leading-tight text-brand-800 mt-1 whitespace-nowrap">
            {formatINR(overview.totalToReceivePaise)}
          </span>
        </button>
      </div>

      {planner.overdueTotalPaise > 0 ? (
        <div className="rounded-[16px] bg-terra-50 px-3.5 py-3 text-[15px] font-semibold text-terra-800">
          {formatINR(planner.overdueTotalPaise)} is past its date
        </div>
      ) : null}

      {/* Big actions */}
      {!showRecord && !settlingDebt ? (
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => openNewRecord("they_owe")}
            className="min-h-[64px] rounded-[18px] bg-brand-700 text-white flex flex-col items-center justify-center active:scale-[0.98]"
          >
            <span className="flex items-center gap-1.5 text-[16px] font-bold"><IconPlus size={18} /> I gave</span>
            <span className="text-[12.5px] text-white/80">I will get it back</span>
          </button>
          <button
            type="button"
            onClick={() => openNewRecord("you_owe")}
            className="min-h-[64px] rounded-[18px] bg-white border-[1.5px] border-line text-ink flex flex-col items-center justify-center active:scale-[0.98]"
          >
            <span className="flex items-center gap-1.5 text-[16px] font-bold"><IconPlus size={18} /> I took</span>
            <span className="text-[12.5px] text-ink-muted">I have to give it back</span>
          </button>
        </div>
      ) : null}

      {/* Record Borrowing / Lending Flow with Mandatory Confirmation Preview */}
      {showRecord ? (
        <Card className="p-4 space-y-3">
          <SectionTitle>{confirmPreview ? "Is this right?" : recordDir === "they_owe" && entryKind === "loan" ? "I gave" : entryKind === "loan" ? "I took" : "Gift"}</SectionTitle>
          {recordErr ? <Notice tone="danger">{recordErr}</Notice> : null}

          {confirmPreview ? (
            <div className="space-y-3">
              <Card tone="soft" className="p-3.5 space-y-1">
                <p className="text-xs font-semibold text-ink-soft">
                  {entryKind === "gift"
                    ? giftDir === "received"
                      ? "Gift received (non-repayable, not earned income)"
                      : "Gift given (expense, not a receivable)"
                    : recordDir === "they_owe"
                      ? "I will get this back"
                      : "I have to give this back"}
                </p>
                <p className="text-[22px] font-extrabold tabular-nums text-ink">{formatINR(previewPaise)}</p>
                <p className="text-[13px] text-ink">
                  {entryKind === "gift"
                    ? giftDir === "received"
                      ? `Gift received${previewPersonName ? ` from ${previewPersonName}` : ""}`
                      : `Gift given${previewPersonName ? ` to ${previewPersonName}` : ""}`
                    : recordDir === "they_owe"
                      ? `You gave ${formatINR(previewPaise)} to ${previewPersonName}`
                      : `You took ${formatINR(previewPaise)} from ${previewPersonName}`}
                </p>
                <p className="text-xs text-ink-muted">
                  Taken on: {formatDay(dateInput)}
                  {entryKind === "loan" && dueDateInput ? ` · Due: ${formatDay(dueDateInput)}` : ""}
                  {noteInput ? ` · ${noteInput}` : ""}
                </p>
              </Card>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={() => setConfirmPreview(false)}>Edit</Button>
                <Button loading={savingRecord} icon={<IconCheckCircle size={18} />} onClick={handleConfirmRecord}>
                  Yes, save
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <Segmented
                value={entryKind}
                onChange={setEntryKind}
                size="sm"
                options={[
                  { value: "loan", label: "Udhaar" },
                  { value: "gift", label: "Gift" },
                ]}
              />

              {entryKind === "loan" ? (
                <Segmented
                  value={recordDir}
                  onChange={setRecordDir}
                  options={[
                    { value: "they_owe", label: "I gave" },
                    { value: "you_owe", label: "I took" },
                  ]}
                />
              ) : (
                <Segmented
                  value={giftDir}
                  onChange={setGiftDir}
                  options={[
                    { value: "received", label: "Gift received" },
                    { value: "given", label: "Gift given" },
                  ]}
                />
              )}

              <Field label="Person">
                {(id) => (
                  <SelectInput
                    id={id}
                    value={selectedPersonId}
                    onChange={(e) => setSelectedPersonId(e.target.value)}
                  >
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                    <option value="__new__">+ Add new person</option>
                  </SelectInput>
                )}
              </Field>

              {selectedPersonId === "__new__" || people.length === 0 ? (
                <Field label="New person's name">
                  {(id) => (
                    <TextInput
                      id={id}
                      value={quickPersonName}
                      onChange={(e) => setQuickPersonName(e.target.value)}
                      placeholder="e.g. Ahmed"
                    />
                  )}
                </Field>
              ) : null}

              <Field label="Amount">
                {(id) => <MoneyInput id={id} value={amountInput} onChange={setAmountInput} large />}
              </Field>

              <div className="grid grid-cols-2 gap-2.5">
                <Field label={entryKind === "gift" ? "Date" : "When was it?"}>
                  {(id) => <TextInput id={id} type="date" max={todayLocalISO()} value={dateInput} onChange={(e) => setDateInput(e.target.value)} />}
                </Field>
                <Field label="Give back by (optional)">
                  {(id) => <TextInput id={id} type="date" value={dueDateInput} onChange={(e) => setDueDateInput(e.target.value)} />}
                </Field>
              </div>

              <Field label="Note (optional)">
                {(id) => <TextInput id={id} value={noteInput} onChange={(e) => setNoteInput(e.target.value)} placeholder="e.g. Medical help, Rent" />}
              </Field>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <Button variant="secondary" onClick={() => setShowRecord(false)}>Cancel</Button>
                <Button onClick={handlePreviewRecord}>Next</Button>
              </div>
            </div>
          )}
        </Card>
      ) : null}

      {/* Repayment / Settlement Card */}
      {settlingDebt ? (
        <div ref={settleCardRef}>
        <Card className="p-4 space-y-3 border-brand-200">
          <SectionTitle>
            {settlingDebt.direction === "they_owe"
              ? `Received from ${settlingDebt.personName}`
              : `Paid back to ${settlingDebt.personName}`}
          </SectionTitle>
          <p className="text-xs text-ink-soft">
            Original: {formatINR(settlingDebt.total_amount_paise)} · Remaining:{" "}
            <strong className="text-ink">{formatINR(settlingDebt.remaining_amount_paise)}</strong>
          </p>
          {settleErr ? <Notice tone="danger">{settleErr}</Notice> : null}
          <Field label="How much?">
            {(id) => <MoneyInput id={id} value={settleAmountInput} onChange={setSettleAmountInput} large />}
          </Field>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Date">
              {(id) => <TextInput id={id} type="date" value={settleDateInput} onChange={(e) => setSettleDateInput(e.target.value)} />}
            </Field>
            <Field label="Note (optional)">
              {(id) => <TextInput id={id} value={settleNoteInput} onChange={(e) => setSettleNoteInput(e.target.value)} placeholder="Optional" />}
            </Field>
          </div>
          <PaymentModeChoice
            label={settlingDebt.direction === "they_owe" ? "How did you get it?" : "How did you pay?"}
            value={settleMode}
            onChange={(m) => {
              setSettleMode(m);
              setSettleErr(null);
            }}
            invalid={settleErr === "Choose cash, UPI or bank."}
          />
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button variant="secondary" onClick={() => setSettlingDebt(null)}>Cancel</Button>
            <Button loading={savingSettle} onClick={handleConfirmSettlement}>Yes, save</Button>
          </div>
        </Card>
        </div>
      ) : null}

      {/* Group shares with one person, settled together */}
      {settlingShare ? (
        <div ref={shareCardRef}>
          <Card className="p-4 space-y-3 border-brand-200">
            <SectionTitle>
              {settlingShare.direction === "they_owe"
                ? `Got back from ${settlingShare.personName}`
                : `Paid back to ${settlingShare.personName}`}
            </SectionTitle>
            <p className="text-xs text-ink-soft">
              Group share{settlingShare.splits.length > 1 ? `s (${settlingShare.splits.length})` : ""} left:{" "}
              <strong className="text-ink">{formatINR(settlingShare.remainingPaise)}</strong>
              {settlingShare.splits.length > 1 ? " · all settled together, oldest first" : ""}
            </p>
            {shareErr ? <Notice tone="danger">{shareErr}</Notice> : null}
            <Field label="How much?">
              {(id) => <MoneyInput id={id} value={shareAmountInput} onChange={setShareAmountInput} large />}
            </Field>
            <Field label="Date">
              {(id) => <TextInput id={id} type="date" value={shareDateInput} onChange={(e) => setShareDateInput(e.target.value)} />}
            </Field>
            <PaymentModeChoice
              label={settlingShare.direction === "they_owe" ? "How did you get it?" : "How did you pay?"}
              value={shareMode}
              onChange={(m) => {
                setShareMode(m);
                setShareErr(null);
              }}
              invalid={shareErr === "Choose cash, UPI or bank."}
            />
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button variant="secondary" onClick={() => setSettlingShare(null)}>Cancel</Button>
              <Button loading={savingShare} onClick={handleConfirmShareSettlement}>Yes, save</Button>
            </div>
          </Card>
        </div>
      ) : null}

      <div className="flex items-baseline gap-2 px-1">
        <h2 className="font-display text-[18px] font-bold text-ink">{tab === "receive" ? "I will get" : "Udhaar from people"}</h2>
      </div>

      {loading ? (
        <div className="space-y-2.5">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border-[1.5px] border-line rounded-[22px] p-5 flex items-center gap-3.5">
          <span className="w-12 h-12 shrink-0 rounded-full bg-indigo-50 text-indigo-700 flex items-center justify-center">
            <IconUser size={24} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[16px] font-semibold text-ink">{tab === "receive" ? "Nobody has to give you anything" : "No udhaar to give back"}</div>
            <div className="text-[13px] text-ink-muted">Tap the mic and just say it</div>
          </div>
          <Link to="/voice" aria-label="Speak" className="w-12 h-12 shrink-0 rounded-full bg-haldi-500 text-[#3B2A06] flex items-center justify-center">
            <IconMic size={22} />
          </Link>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((d) => {
            const settledPct = d.total_amount_paise > 0 ? Math.min(100, Math.floor((d.settledPaise * 100) / d.total_amount_paise)) : 0;
            const done = d.remaining_amount_paise <= 0;
            return (
              <div key={d.id} className="bg-white border-[1.5px] border-line rounded-[22px] p-3.5">
                <div className="flex items-center gap-3">
                  <Link
                    to={`/people/${d.person_id}`}
                    className="w-11 h-11 shrink-0 rounded-full bg-indigo-50 text-indigo-800 font-display text-[18px] font-bold flex items-center justify-center"
                    aria-label={`Open ${d.personName}`}
                  >
                    {(d.personName || "?").charAt(0).toUpperCase()}
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link to={`/people/${d.person_id}`} className="block text-[16px] font-semibold text-ink truncate">
                      {d.personName}
                    </Link>
                    <div className="text-[13px] text-ink-muted">
                      {done ? "All settled" : d.due_date ? `By ${formatDay(d.due_date)}` : `of ${formatINR(d.total_amount_paise)}`}
                    </div>
                  </div>
                  <span
                    className={cx(
                      "font-display tabular-nums text-[22px] font-extrabold shrink-0",
                      done ? "text-ink-muted" : tab === "receive" ? "text-brand-800" : "text-terra-700"
                    )}
                  >
                    {formatINR(done ? d.total_amount_paise : d.remaining_amount_paise)}
                  </span>
                </div>
                {d.settledPaise > 0 && !done ? (
                  <div className="mt-2.5 h-2 rounded-full bg-[#F6EFE2] overflow-hidden" role="img" aria-label={`${settledPct} percent paid`}>
                    <div className={cx("h-full rounded-full", tab === "receive" ? "bg-brand-600" : "bg-terra-400")} style={{ width: `${settledPct}%` }} />
                  </div>
                ) : null}
                {!done ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSettlingShare(null);
                      setSettlingDebt(d);
                      setSettleAmountInput((d.remaining_amount_paise / 100).toString());
                      setSettleMode(null);
                      setSettleErr(null);
                    }}
                    className="mt-3 w-full min-h-[46px] rounded-[14px] bg-[#F6EFE2] text-[15px] font-semibold text-ink flex items-center justify-center gap-1.5 active:scale-[0.99]"
                  >
                    <IconCheckCircle size={18} className={tab === "receive" ? "text-brand-700" : "text-terra-600"} />
                    {tab === "receive" ? "Got back" : "I paid back"}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {!loading && tabShares.length > 0 ? (
        <div className="space-y-2.5">
          <div className="flex items-baseline justify-between px-1">
            <h2 className="font-display text-[18px] font-bold text-ink">Group shares</h2>
            <Link to="/groups" className="text-[13px] font-semibold text-brand-700">See groups →</Link>
          </div>
          {tabShares.map((g) => (
            <div key={`${g.direction}-${g.personId}`} className="bg-white border-[1.5px] border-line rounded-[22px] p-4">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 shrink-0 rounded-full bg-haldi-50 text-haldi-800 flex items-center justify-center">
                  <IconUser size={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[16px] font-semibold text-ink truncate">{g.personName}</div>
                  <div className="text-[13px] text-ink-muted">
                    {g.splits.length} group {g.splits.length === 1 ? "share" : "shares"}
                  </div>
                </div>
                <span className={cx("font-display tabular-nums text-[22px] font-extrabold shrink-0", tab === "receive" ? "text-brand-800" : "text-terra-700")}>
                  {formatINR(g.remainingPaise)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => openShareSettle(g)}
                className="mt-3 w-full min-h-[46px] rounded-[14px] bg-[#F6EFE2] text-[15px] font-semibold text-ink flex items-center justify-center gap-1.5 active:scale-[0.99]"
              >
                <IconCheckCircle size={18} className={tab === "receive" ? "text-brand-700" : "text-terra-600"} />
                {tab === "receive" ? "Got it back" : "I paid back"}
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {tab === "repay" && loansLoaded ? (
        <LoansSection loans={loans} unlinkedEmiBills={emiBills} onChanged={bump} prefill={loanPrefill} />
      ) : null}

      <Link
        to="/people?view=all"
        className="block text-center text-[14px] font-semibold text-brand-700 py-2"
      >
        Everyone ({people.length}) · add or edit a person →
      </Link>
    </Screen>
  );
}
