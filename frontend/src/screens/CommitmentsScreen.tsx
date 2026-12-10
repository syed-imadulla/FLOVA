// Bills & debts — upcoming commitments the runway deducts on their due date.
import { useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { IS_NATIVE_APP } from "../native/platform";
import {
  checkReminderPermission,
  hasAskedBillReminderPrompt,
  markAskedBillReminderPrompt,
  refreshReminders,
  requestReminderPermission,
} from "../notifications/reminderScheduler";
import { buildCommitmentsIntelligenceModel } from "../app/insightsCommitmentsModel";
import { paiseToInput } from "../app/moneyText";
import {
  FINANCIAL_TERMS,
  formatFinancialAmount,
  useFinancialIntelligence,
} from "../app/useFinancialIntelligence";
import type { ReviewState } from "./AddScreen";
import { useCommitments } from "../data/useCommitments";
import { todayLocalISO } from "../data/dates";
import { formatINR, toPaise } from "../lib/money";
import { parseRequiredRupees } from "../profile/parseRupees";
import type { Commitment, CommitmentKind, CommitmentStatus, RepeatRule } from "../types/contracts";
import { repeatLabel, repeatRuleOf } from "../services/recurrence";
import { Button, Card, EmptyState, Field, ListRow, MoneyInput, Notice, Screen, SectionTitle, Segmented, SelectInput, Sheet, Skeleton, TextInput, daysFromToday, formatDay } from "../ui/kit";

// Common repeat choices for gig-worker households: rent, EMI, school terms, festivals.
const REPEAT_OPTIONS: Array<{ value: string; label: string; rule: RepeatRule | null }> = [
  { value: "none", label: "Does not repeat", rule: null },
  { value: "week-1", label: "Every week", rule: { unit: "week", every: 1 } },
  { value: "month-1", label: "Every month", rule: { unit: "month", every: 1 } },
  { value: "month-3", label: "Every 3 months", rule: { unit: "month", every: 3 } },
  { value: "month-4", label: "Every 4 months (school term)", rule: { unit: "month", every: 4 } },
  { value: "month-6", label: "Every 6 months", rule: { unit: "month", every: 6 } },
  { value: "year-1", label: "Every year (festival, insurance)", rule: { unit: "year", every: 1 } },
];

function repeatValue(rule: RepeatRule | null): string {
  if (!rule) return "none";
  const v = `${rule.unit}-${rule.every}`;
  return REPEAT_OPTIONS.some((o) => o.value === v) ? v : "none";
}
import { IconCalendar, IconPlus } from "../ui/icons";

export interface CommitmentPrefillState {
  prefill: { title?: string; amount?: string; dueDate?: string; repeat?: RepeatRule | null; kind?: CommitmentKind };
  aiNote?: string;
}

export function CommitmentsScreen() {
  const navigate = useNavigate();
  const nav = (useLocation().state as CommitmentPrefillState | null) ?? null;
  const [filter, setFilter] = useState<CommitmentStatus | "all">("upcoming");
  const { items, loading, error, add, update, setStatus, close } = useCommitments(filter);
  const { data: intel } = useFinancialIntelligence({ horizonDays: 30 });
  const [formOpen, setFormOpen] = useState<boolean>(!!nav?.prefill);
  const [editing, setEditing] = useState<Commitment | null>(null);
  const [selected, setSelected] = useState<Commitment | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [askReminderPrompt, setAskReminderPrompt] = useState(false);
  const today = todayLocalISO();
  // A loan stores every remaining kisht as a bill. In "Upcoming", show only each loan's next kisht,
  // with how much is left on that loan, so Bills does not fill up with 12 rows per loan.
  const loanLeft = useMemo(() => {
    const m = new Map<string, { leftPaise: number; count: number }>();
    for (const c of items) {
      if (!c.loan_id || c.status !== "upcoming") continue;
      const e = m.get(c.loan_id) ?? { leftPaise: 0, count: 0 };
      e.leftPaise += toPaise(c.amount);
      e.count += 1;
      m.set(c.loan_id, e);
    }
    return m;
  }, [items]);
  const shownItems = useMemo(() => {
    if (filter !== "upcoming") return items;
    const seen = new Set<string>();
    return items.filter((c) => {
      if (!c.loan_id) return true;
      if (seen.has(c.loan_id)) return false;
      seen.add(c.loan_id);
      return true;
    });
  }, [items, filter]);
  const model = useMemo(
    () => buildCommitmentsIntelligenceModel({ items: shownItems, filter, intel, todayISO: today }),
    [shownItems, filter, intel, today]
  );
  const total = model.displayedTotalPaise;

  async function mark(status: CommitmentStatus, recordExpense: boolean, createNext = true) {
    if (!selected) return;
    setBusy(true);
    setActionErr(null);
    try {
      // Paid / cancelled go through the database step that also creates the next repeating bill.
      if (status === "paid" || status === "cancelled") await close(selected.id, status, createNext);
      else await setStatus(selected.id, status);
      void refreshReminders();
      const c = selected;
      setSelected(null);
      if (recordExpense) {
        const state: ReviewState = {
          draft: { type: "expense", amount: paiseToInput(toPaise(c.amount)), category: c.category || "other", expenseType: "", ownership: "mine", date: today, note: c.title },
        };
        navigate("/add", { state });
      }
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Could not update");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title="Bills" subtitle="Rent, EMI, fees and money you owe" back="/more">
      {nav?.aiNote ? <Notice tone="info">{nav.aiNote}</Notice> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {askReminderPrompt ? (
        <Card tone="soft" className="p-3.5 space-y-2">
          <p className="text-[14px] font-semibold text-ink">
            Want a gentle reminder 2 days before bills are due?
          </p>
          <p className="text-[12px] text-ink-muted">
            Reminders are set on this phone only.
          </p>
          <div className="flex gap-2">
            <Button
              onClick={async () => {
                markAskedBillReminderPrompt();
                setAskReminderPrompt(false);
                const res = await requestReminderPermission();
                if (res === "granted") void refreshReminders();
              }}
            >
              Allow reminders
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                markAskedBillReminderPrompt();
                setAskReminderPrompt(false);
              }}
            >
              Not now
            </Button>
          </div>
        </Card>
      ) : null}

      <Card className="p-4 flex items-center gap-3">
        <IconCalendar className="text-brand-700 shrink-0" />
        <div className="flex-1">
          <p className="text-[13px] text-ink-muted">
            {filter === "upcoming"
              ? "Upcoming total"
              : filter === "paid"
                ? "Paid total"
                : filter === "cancelled"
                  ? "Cancelled total"
                  : "All commitments total"}
          </p>
          <p className="text-[22px] font-extrabold tabular-nums">{loading ? "…" : formatINR(total)}</p>
        </div>
      </Card>

      {/* Safe-to-Spend & Overdue Impact */}
      {!loading && (model.confirmedCashPaise !== null || model.overdueCount > 0) ? (
        <Card tone={model.hasPressure ? "warn" : "soft"} className="p-3.5 space-y-2 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-ink-muted">Remaining monthly allowance (after this month&apos;s bills)</p>
              <p className="text-[16px] font-extrabold tabular-nums text-ink">
                {formatFinancialAmount(model.remainingMonthlyAllowancePaise)}
              </p>
            </div>
            <Link to="/insights" className="min-h-[44px] inline-flex items-center px-2 -my-2 font-semibold text-brand-700 shrink-0">
              View insights →
            </Link>
          </div>
          {model.overdueCount > 0 ? (
            <p className="text-terra-700 font-semibold">
              {model.overdueCount} overdue commitment{model.overdueCount === 1 ? "" : "s"} ({formatINR(model.overdueTotalPaise)}) — already kept aside.
            </p>
          ) : model.shortfallPaise > 0 ? (
            <p className="text-terra-700 font-semibold">
              Shortfall of {formatINR(model.shortfallPaise)} after cushion, debts, and due bills.
            </p>
          ) : model.laterMonthCommitmentsPaise > 0 ? (
            <p className="text-ink-muted">
              {formatINR(model.laterMonthCommitmentsPaise)} due after{" "}
              {model.nextExpectedIncomeDate ? formatDay(model.nextExpectedIncomeDate) : "your current horizon"} is deducted from your monthly allowance ({formatFinancialAmount(model.remainingMonthlyAllowancePaise)}), not from short-horizon {FINANCIAL_TERMS.safeToSpend.label} ({formatFinancialAmount(model.safeToSpendPaise)}).
            </p>
          ) : (
            <p className="text-ink-muted">
              Upcoming bills within your {FINANCIAL_TERMS.safeToSpend.label} ({formatFinancialAmount(model.safeToSpendPaise)}) are already deducted once; paid and cancelled bills are excluded.
            </p>
          )}
        </Card>
      ) : null}

      {formOpen || editing ? (
        <CommitmentForm
          initial={editing ?? undefined}
          prefill={editing ? undefined : nav?.prefill}
          onCancel={() => {
            setFormOpen(false);
            setEditing(null);
            if (nav?.prefill) navigate("/commitments", { replace: true, state: null });
          }}
          onSave={async (c) => {
            if (editing) {
              await update(editing.id, c, editing);
              setEditing(null);
            } else {
              await add(c);
              setFormOpen(false);
              if (nav?.prefill) navigate("/commitments", { replace: true, state: null });
              if (IS_NATIVE_APP && !hasAskedBillReminderPrompt()) {
                const perm = await checkReminderPermission();
                if (perm === "prompt") {
                  setAskReminderPrompt(true);
                } else {
                  markAskedBillReminderPrompt();
                }
              }
            }
            void refreshReminders();
          }}
        />
      ) : (
        <Button variant="secondary" icon={<IconPlus size={18} />} onClick={() => setFormOpen(true)}>
          Add bill or debt
        </Button>
      )}

      <Segmented
        value={filter}
        onChange={setFilter}
        size="sm"
        options={[
          { value: "upcoming", label: "Upcoming" },
          { value: "paid", label: "Paid" },
          { value: "cancelled", label: "Cancelled" },
          { value: "all", label: "All" },
        ]}
      />

      <SectionTitle>
        {filter === "upcoming"
          ? "Upcoming"
          : filter === "paid"
            ? "Paid history"
            : filter === "cancelled"
              ? "Cancelled history"
              : "All history"}
      </SectionTitle>
      <Card className="p-1">
        {loading ? (
          <div className="p-3 space-y-3">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : shownItems.length === 0 ? (
          <EmptyState icon={<IconCalendar size={22} />} title={filter === "upcoming" ? "No bills coming up" : "No records here"}>
            {filter === "upcoming" ? "Add rent, EMI, school fees or money you owe." : "Paid or cancelled bills and debts will appear here."}
          </EmptyState>
        ) : (
          <div className="divide-y divide-line">
            {shownItems.map((c) => {
              const loan = c.loan_id ? loanLeft.get(c.loan_id) : undefined;
              const d = daysFromToday(c.due_date, today);
              const statusText =
                c.status === "paid"
                  ? `Paid · Due ${formatDay(c.due_date)}`
                  : c.status === "cancelled"
                    ? `Cancelled · Due ${formatDay(c.due_date)}`
                    : d < 0
                      ? `Overdue since ${formatDay(c.due_date)}`
                      : d === 0
                        ? "Due today"
                        : `Due ${formatDay(c.due_date)}`;
              return (
                <ListRow
                  key={c.id}
                  onClick={() => {
                    setSelected(c);
                    setActionErr(null);
                  }}
                  icon={<IconCalendar size={18} />}
                  iconTone={c.status === "paid" ? "income" : c.status === "cancelled" ? "neutral" : d < 0 ? "expense" : d <= 3 ? "warn" : "neutral"}
                  title={c.title}
                  subtitle={
                    loan && filter === "upcoming"
                      ? `Loan kisht · ${formatINR(loan.leftPaise)} left${loan.count > 1 ? ` · +${loan.count - 1} more kisht` : ""} · ${statusText}`
                      : `${c.kind === "debt" ? "Debt" : "Bill"}${repeatRuleOf(c) ? ` · Repeats ${repeatLabel(repeatRuleOf(c))}` : ""} · ${statusText}`
                  }
                  value={formatINR(toPaise(c.amount))}
                />
              );
            })}
          </div>
        )}
      </Card>

      <Sheet open={!!selected} onClose={() => setSelected(null)} title={selected?.title ?? ""}>
        {selected ? (
          <div className="space-y-3">
            <p className="text-[13px] text-ink-muted">
              {formatINR(toPaise(selected.amount))} · due {formatDay(selected.due_date)} · {selected.status}
              {repeatRuleOf(selected) ? ` · repeats ${repeatLabel(repeatRuleOf(selected))}` : ""}
            </p>
            {selected.loan_id ? (
              <Link to="/people" className="block text-[13px] font-semibold text-brand-700">
                Kisht of a loan{loanLeft.get(selected.loan_id) ? ` · ${formatINR(loanLeft.get(selected.loan_id)!.leftPaise)} left` : ""} · see it in Udhaar &amp; loans →
              </Link>
            ) : null}
            {actionErr ? <Notice tone="danger">{actionErr}</Notice> : null}
            <Button
              variant="secondary"
              onClick={() => {
                setEditing(selected);
                setFormOpen(false);
                setSelected(null);
              }}
              disabled={busy}
            >
              Edit details
            </Button>
            {selected.status === "upcoming" ? (
              <>
                <Button onClick={() => mark("paid", true)} loading={busy}>
                  Paid. Record the expense
                </Button>
                <Button variant="secondary" onClick={() => mark("paid", false)} disabled={busy}>
                  Paid, already recorded
                </Button>
                {repeatRuleOf(selected) ? (
                  <>
                    <Button variant="secondary" onClick={() => mark("cancelled", false, true)} disabled={busy}>
                      Skip this time, keep repeating
                    </Button>
                    <Button variant="danger" onClick={() => mark("cancelled", false, false)} disabled={busy}>
                      Stop repeating, remove it
                    </Button>
                    <p className="text-[11.5px] text-ink-muted">After you pay or skip, FLOVA adds the next one automatically.</p>
                  </>
                ) : (
                  <Button variant="danger" onClick={() => mark("cancelled", false)} disabled={busy}>
                    No longer due, remove it
                  </Button>
                )}
              </>
            ) : (
              <Button variant="secondary" onClick={() => mark("upcoming", false)} loading={busy}>
                Move back to upcoming
              </Button>
            )}
          </div>
        ) : null}
      </Sheet>
    </Screen>
  );
}

function CommitmentForm({
  initial,
  prefill,
  onSave,
  onCancel,
}: {
  initial?: Commitment;
  prefill?: CommitmentPrefillState["prefill"];
  onSave: (c: { title: string; amount: number; dueDate: string; kind: CommitmentKind; repeat: RepeatRule | null }) => Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? prefill?.title ?? "");
  const [amount, setAmount] = useState(initial ? paiseToInput(toPaise(initial.amount)) : prefill?.amount ?? "");
  const [due, setDue] = useState(initial?.due_date ?? prefill?.dueDate ?? todayLocalISO());
  const [kind, setKind] = useState<CommitmentKind>(initial?.kind ?? prefill?.kind ?? "bill");
  const [repeat, setRepeat] = useState<string>(repeatValue(initial ? repeatRuleOf(initial) : prefill?.repeat ?? null));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  async function save() {
    if (saving || savingRef.current) return;
    const e: Record<string, string> = {};
    const a = parseRequiredRupees(amount);
    if (!title.trim()) e.title = "Give it a name, e.g. Rent";
    if (!a.ok) e.amount = a.message;
    if (!due) e.due = "Choose the due date";
    setErrs(e);
    if (Object.keys(e).length || !a.ok) return;
    savingRef.current = true;
    setSaving(true);
    setSaveErr(null);
    try {
      await onSave({ title: title.trim(), amount: a.paise, dueDate: due, kind, repeat: REPEAT_OPTIONS.find((o) => o.value === repeat)?.rule ?? null });
    } catch (er) {
      setSaveErr(er instanceof Error ? er.message : "Could not save");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Card className="p-4 space-y-4">
      <Segmented value={kind} onChange={setKind} size="sm" options={[{ value: "bill", label: "Bill" }, { value: "debt", label: "Debt / EMI" }]} />
      {kind === "debt" ? (
        <p className="text-[11.5px] text-ink-muted">
          Use this for bank or finance EMIs. To see how much is left, add it as a loan in{" "}
          <Link to="/people" className="font-semibold text-brand-700">Udhaar &amp; loans</Link>. Udhaar from people goes there too, so it isn&apos;t counted twice.
        </p>
      ) : null}
      <Field label="Name" error={errs.title}>
        {(id) => <TextInput id={id} value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Room rent" invalid={!!errs.title} />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount" error={errs.amount}>
          {(id) => <MoneyInput id={id} value={amount} onChange={setAmount} invalid={!!errs.amount} />}
        </Field>
        <Field label="Due on" error={errs.due}>
          {(id) => <TextInput id={id} type="date" value={due} onChange={(e) => setDue(e.target.value)} invalid={!!errs.due} />}
        </Field>
      </div>
      <Field label="Repeats" hint={repeat === "none" ? undefined : "FLOVA plans for the next ones and adds each after you pay."}>
        {(id) => (
          <SelectInput id={id} value={repeat} onChange={(e) => setRepeat(e.target.value)}>
            {REPEAT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </SelectInput>
        )}
      </Field>
      {saveErr ? <Notice tone="danger">{saveErr}</Notice> : null}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={save} loading={saving}>
          Save
        </Button>
      </div>
    </Card>
  );
}
