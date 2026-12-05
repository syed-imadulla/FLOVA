// Home — "Your money at a glance". Powered by the shared Sprint 6B financial intelligence layer.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useSession } from "../auth/useSession";
import { todayLocalISO } from "../data/dates";
import { formatINR, toPaise } from "../lib/money";
import { useProfile } from "../profile/useProfile";
import type { ProcessedRunway } from "../runway/adapter";
import { ActivityRow } from "../app/ActivityRow";
import { buildHomeDashboardModel } from "../app/homeDashboardModel";
import { allocateIncomingMoney, type AllocationBucketKey } from "../app/moneyAllocation";
import { useActivity } from "../app/useActivity";
import {
  FINANCIAL_TERMS,
  formatFinancialAmount,
  useFinancialIntelligence,
} from "../app/useFinancialIntelligence";
import { MoneyAllocationCard } from "../components/MoneyAllocationCard";
import { UpcomingExpensesCard } from "../components/UpcomingExpensesCard";
import type { Paise } from "../types/contracts";
import { Card, IconButton, MoneyInput, Notice, ProgressBar, SectionTitle, Segmented, Skeleton, cx, daysFromToday, formatDay } from "../ui/kit";
import { IconAlert, IconCamera, IconCheckCircle, IconInfo, IconMic, IconPencil, IconShield, IconWallet, IconChevronRight } from "../ui/icons";

export function HomeScreen() {
  const { user } = useSession();
  const { profile } = useProfile();
  const { data: intel, loading, error } = useFinancialIntelligence({ horizonDays: 7 });
  const recent = useActivity({ limit: 5, includeExpectedPayouts: false });
  const [showInfo, setShowInfo] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [allocMode, setAllocMode] = useState<"existing" | "incoming">("existing");
  const [hypotheticalRupees, setHypotheticalRupees] = useState("2000");
  const [extraExpenseRupees, setExtraExpenseRupees] = useState("");
  const [allocOverrides, setAllocOverrides] = useState<Partial<Record<AllocationBucketKey, Paise>>>({});
  const today = todayLocalISO();

  const model = useMemo(() => buildHomeDashboardModel(intel), [intel]);
  const activeAllocation = useMemo(() => {
    if (!intel) return null;
    const hasOverrides = Object.keys(allocOverrides).length > 0;
    const extraNum = Number(extraExpenseRupees);
    const extraPaise = Number.isFinite(extraNum) && extraNum > 0 ? toPaise(extraNum) : undefined;

    if (allocMode === "existing" && !hasOverrides && !extraPaise) {
      return model.defaultAllocation;
    }

    const amountPaise =
      allocMode === "incoming"
        ? (() => {
            const n = Number(hypotheticalRupees);
            return Number.isFinite(n) && n > 0 ? toPaise(n) : 0;
          })()
        : Math.max(1, intel.confirmedCashPaise ?? 0);

    return allocateIncomingMoney(amountPaise, intel, {
      moneySource: allocMode === "incoming" ? "hypothetical_incoming" : "existing_confirmed",
      extraExpensePaise: extraPaise,
      customOverridesPaise: hasOverrides ? allocOverrides : undefined,
    });
  }, [intel, model.defaultAllocation, allocMode, hypotheticalRupees, extraExpenseRupees, allocOverrides]);
  const runway = intel?.runway ?? null;
  const name = profile?.display_name?.trim() || user?.email?.split("@")[0] || "there";

  const header = (
    <header className="px-4 pt-5 pb-2 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[13px] text-ink-muted">Today, {formatDay(today)}</p>
        <h1 className="text-[22px] font-bold text-ink truncate">Hi, {name} 👋</h1>
      </div>
      <Link
        to="/profile"
        aria-label="Profile"
        className="w-11 h-11 shrink-0 rounded-full bg-brand-700 text-white font-bold flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700 focus-visible:ring-offset-2"
      >
        {name.charAt(0).toUpperCase()}
      </Link>
    </header>
  );

  const today0 = runway?.projections[0];
  const budgetTotal = runway?.dailyEssentialExpensePaise ?? null;
  const budgetLeft =
    today0 && (today0.remainingLivingBudgetPaise !== undefined || today0.remainingWorkBudgetPaise !== undefined)
      ? (today0.remainingLivingBudgetPaise ?? 0) + (today0.remainingWorkBudgetPaise ?? 0)
      : null;

  const pressureBadge = {
    none: { label: "None", tone: "bg-brand-50 text-brand-700" },
    low: { label: "Low", tone: "bg-brand-50 text-brand-700" },
    moderate: { label: "Moderate", tone: "bg-amber-50 text-amber-800" },
    high: { label: "High", tone: "bg-red-50 text-red-700" },
  }[model.safetySummary.debtPressureLevel];

  const healthTone = {
    healthy: "bg-brand-50 text-brand-700",
    watch: "bg-amber-50 text-amber-800",
    attention: "bg-red-50 text-red-700",
    insufficient_data: "bg-[#F1F3EE] text-ink-soft",
  }[model.healthSummary.status];

  return (
    <div>
      {header}
      <div className="px-4 pb-6 space-y-4">
        {error ? <Notice tone="danger" title="Couldn't load your money">{error}</Notice> : null}

        {/* 1. Primary Hero: Safe-to-Spend */}
        {loading && !intel ? (
          <Skeleton className="h-[196px]" />
        ) : !error ? (
          <Card tone="brand" className="p-4 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 text-[13px] font-semibold text-brand-800">
                  <span>{FINANCIAL_TERMS.safeToSpend.label}</span>
                  <IconButton aria-label="What is safe-to-spend and confirmed cash?" onClick={() => setShowInfo((v) => !v)} className="-my-2.5 text-brand-700">
                    <IconInfo size={16} />
                  </IconButton>
                </div>
                {model.hasConfirmedBalance ? (
                  <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-semibold text-brand-800">
                    {model.safeToSpendThisWeekPaise !== null
                      ? "This week"
                      : model.nextExpectedIncomeDate
                        ? `Until ${formatDay(model.nextExpectedIncomeDate)}`
                        : "After cushion & bills"}
                  </span>
                ) : null}
              </div>

              <p className="mt-1 text-[34px] leading-10 font-extrabold text-ink tabular-nums">
                {model.hasConfirmedBalance ? formatFinancialAmount(model.safeToSpendPaise) : "—"}
              </p>

              {!model.hasConfirmedBalance ? (
                <div className="mt-2 space-y-2">
                  <p className="text-[13px] text-ink-muted">
                    Do a balance check-in to see how much you can safely spend.
                  </p>
                  <Link
                    to="/checkin"
                    className="inline-flex min-h-[44px] items-center rounded-full bg-brand-700 px-4 text-xs font-semibold text-white"
                  >
                    Check in balance
                  </Link>
                </div>
              ) : (
                <div className="mt-1.5 space-y-1 text-[12px] text-ink-soft">
                  <p>
                    {model.safeToSpendPaise !== null && model.safeToSpendPaise <= 0
                      ? "Your confirmed cash is currently needed for upcoming bills and your safety cushion."
                      : model.safeToSpendExplanation[0] || FINANCIAL_TERMS.safeToSpend.shortDescription}
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-brand-100">
                    <span className="text-[12px] text-ink-soft">
                      {FINANCIAL_TERMS.confirmedCash.label}: <strong className="text-ink tabular-nums">{formatFinancialAmount(model.confirmedCashPaise)}</strong>
                    </span>
                    <Link
                      to="/insights"
                      className="min-h-[44px] -my-2 inline-flex items-center gap-0.5 px-1 text-[12.5px] font-semibold text-brand-700 shrink-0"
                    >
                      Why? <IconChevronRight size={14} />
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {showInfo ? (
              <div className="text-[12px] leading-5 text-brand-900 bg-white/80 rounded-xl p-3 space-y-1.5">
                <p><strong>{FINANCIAL_TERMS.safeToSpend.label}:</strong> {FINANCIAL_TERMS.safeToSpend.shortDescription}</p>
                <p><strong>{FINANCIAL_TERMS.confirmedCash.label}:</strong> {FINANCIAL_TERMS.confirmedCash.shortDescription}</p>
                <p><strong>{FINANCIAL_TERMS.sustainableCapital.label}:</strong> {FINANCIAL_TERMS.sustainableCapital.shortDescription}</p>
                <p className="text-[11.5px] text-ink-soft">Expected payouts and receivables are excluded until you confirm receiving them.</p>
                {model.safeToSpendExplanation.length > 0 ? (
                  <ul className="list-disc pl-4 pt-1 text-[11.5px] text-ink-soft space-y-0.5">
                    {model.safeToSpendExplanation.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </Card>
        ) : null}

        {/* 1b. Compact Financial Advisor Card */}
        {model.advisorBriefing ? (
          <Card className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-ink-soft">FLOVA Advisor</span>
              <div className="flex items-center gap-1.5">
                {model.advisorBriefing.dataConfidence === "low" && model.advisorBriefing.overallStatus !== "insufficient_data" ? (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#F1F3EE] text-ink-soft">
                    Limited data
                  </span>
                ) : null}
                <span
                  className={cx(
                    "px-2 py-0.5 rounded-full text-[11px] font-semibold",
                    {
                      healthy: "bg-brand-50 text-brand-700",
                      watch: "bg-amber-50 text-amber-800",
                      attention: "bg-red-50 text-red-700",
                      insufficient_data: "bg-[#F1F3EE] text-ink-soft",
                    }[model.advisorBriefing.overallStatus]
                  )}
                >
                  {
                    {
                      healthy: "Healthy",
                      watch: "Watch",
                      attention: "Needs attention",
                      insufficient_data: "Needs baseline",
                    }[model.advisorBriefing.overallStatus]
                  }
                </span>
              </div>
            </div>
            <p className="text-[13.5px] font-semibold text-ink leading-5">
              {model.advisorBriefing.nextBestAction}
            </p>
            <p className="text-[12px] text-ink-soft leading-4">
              {model.advisorBriefing.morningSummary} {model.advisorBriefing.priorityReason}
            </p>
            {(() => {
              const fact =
                model.advisorBriefing.supportingFacts.find(
                  (f) => !f.startsWith("Confirmed cash") && !f.startsWith("Safe-to-Spend")
                ) ?? model.advisorBriefing.supportingFacts[0];
              return fact ? (
                <p className="text-[11.5px] text-ink-muted">{fact}</p>
              ) : null;
            })()}
            <div className="pt-1 border-t border-line flex justify-end">
              <Link
                to="/voice"
                className="min-h-[44px] -my-2 inline-flex items-center gap-1 text-[12.5px] font-semibold text-brand-700"
              >
                Ask FLOVA about this <IconChevronRight size={14} />
              </Link>
            </div>
          </Card>
        ) : null}

        {/* 2. Quick Actions (elevated near top for 1-tap access) */}
        <div className="grid grid-cols-2 gap-3">
          <QuickAction to="/voice?day=true" icon={<IconMic size={22} />} label="Tell me your day" />
          <QuickAction to="/voice" icon={<IconMic size={22} />} label="Add by voice" />
          <QuickAction to="/catch" icon={<IconCamera size={22} />} label="Scan receipt" />
          <QuickAction to="/add" icon={<IconPencil size={22} />} label="Add income / expense" />
          <QuickAction to="/checkin" icon={<IconWallet size={22} />} label="Check in your balance" />
        </div>

        {/* 3. Next-week stability: Runway + Commitments vs Expected */}
        {runway ? <RunwayStatus runway={runway} today={today} /> : null}

        {model.safetySummary.show ? (
          <Card className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-ink-soft">Payouts &amp; debt overview</span>
              <span className={cx("px-2 py-0.5 rounded-full text-[11px] font-semibold", pressureBadge.tone)}>
                Debt pressure: {pressureBadge.label}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-ink-muted">Pending payouts (not cash)</p>
                <p className="mt-0.5 text-[14px] font-bold tabular-nums text-amber-800">
                  {model.expectedPayoutsCount > 0
                    ? `${formatINR(model.expectedPayoutsPaise)} (${model.expectedPayoutsCount})`
                    : "None pending"}
                </p>
              </div>
              <div>
                <p className="text-ink-muted">Owed to you (separate)</p>
                <p className="mt-0.5 text-[14px] font-bold tabular-nums text-ink">
                  {model.receivablesPaise > 0 ? formatINR(model.receivablesPaise) : "None"}
                </p>
              </div>
            </div>
            {model.safetySummary.totalLiabilitiesPaise > 0 ? (
              <Link
                to="/money"
                className="min-h-[44px] flex items-center justify-between rounded-xl bg-[#F1F3EE] px-3 py-2 text-xs text-ink-soft"
              >
                <span>Outstanding debt &amp; splits: <strong className="text-ink">{formatINR(model.safetySummary.totalLiabilitiesPaise)}</strong></span>
                <IconChevronRight size={15} className="text-ink-faint" />
              </Link>
            ) : null}
          </Card>
        ) : null}

        {/* 3a. Upcoming Expenses & Coverage (Phase 10.3) */}
        {model.upcomingExpenses ? (
          <UpcomingExpensesCard assessment={model.upcomingExpenses} />
        ) : null}

        {/* 3b. Money Allocation Plan (confirmed vs hypothetical incoming) */}
        {intel && activeAllocation ? (
          <section className="space-y-2.5" aria-label="Money allocation">
            <Segmented
              value={allocMode}
              onChange={(m) => {
                setAllocMode(m);
                setAllocOverrides({});
              }}
              options={[
                { value: "existing", label: "Confirmed cash" },
                { value: "incoming", label: "Plan incoming" },
              ]}
            />
            {allocMode === "incoming" ? (
              <Card className="p-3.5 grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11.5px] font-semibold text-ink-soft mb-1">
                    Hypothetical incoming (₹)
                  </label>
                  <MoneyInput
                    value={hypotheticalRupees}
                    onChange={setHypotheticalRupees}
                    placeholder="2000"
                    aria-label="Hypothetical incoming amount"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-semibold text-ink-soft mb-1">
                    Extra expense (₹, optional)
                  </label>
                  <MoneyInput
                    value={extraExpenseRupees}
                    onChange={setExtraExpenseRupees}
                    placeholder="0"
                    aria-label="Optional extra expense"
                  />
                </div>
              </Card>
            ) : null}
            <MoneyAllocationCard
              allocation={activeAllocation}
              title={allocMode === "incoming" ? "Projected incoming allocation" : "How your confirmed cash fits"}
              compact
              onOverrideChange={(bucket, paise) =>
                setAllocOverrides((prev) => ({ ...prev, [bucket]: paise }))
              }
              onResetOverrides={() => setAllocOverrides({})}
            />
          </section>
        ) : null}

        {/* 4. Secondary financial metrics (expandable to reduce clutter) */}
        {model.hasConfirmedBalance ? (
          <Card className="p-4 space-y-3">
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              aria-expanded={showDetails}
              className="w-full min-h-[44px] -my-2 flex items-center justify-between text-left"
            >
              <div>
                <span className="text-[13px] font-semibold text-ink-soft">More numbers</span>
                <span className="block text-[11.5px] text-ink-muted">
                  Cash, capital, daily allowance &amp; cushion
                </span>
              </div>
              <span className="text-[12.5px] font-semibold text-brand-700">
                {showDetails ? "Hide" : "Show"}
              </span>
            </button>

            {showDetails ? (
              <div className="pt-2.5 border-t border-line space-y-3">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-ink-muted">{FINANCIAL_TERMS.sustainableCapital.label}</p>
                    <p className="mt-0.5 text-[15px] font-bold tabular-nums text-ink">
                      {formatFinancialAmount(model.sustainableCapitalPaise)}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted">{FINANCIAL_TERMS.safetyCushion.label}</p>
                    <p className="mt-0.5 text-[15px] font-bold tabular-nums text-ink">
                      {formatFinancialAmount(model.safetySummary.safetyCushionPaise)}
                    </p>
                  </div>
                </div>

                {model.cashBalancePaise !== null && model.bankBalancePaise !== null ? (
                  <div className="text-[12px] text-ink-soft space-y-0.5">
                    <p>
                      Cash {formatINR(model.cashBalancePaise)} · Bank {formatINR(model.bankBalancePaise)}
                      {model.unallocatedDeltaPaise !== 0 ? ` · Unallocated ${formatINR(model.unallocatedDeltaPaise)}` : ""}
                    </p>
                    {model.custodialOwedPaise > 0 ? (
                      <p>{formatINR(model.custodialOwedPaise)} held for others is not counted</p>
                    ) : null}
                  </div>
                ) : null}

                {model.dailyAllowancePaise !== null ? (
                  <div className="pt-2 border-t border-line space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-ink-soft">Daily spending allowance</span>
                      <span className="text-[15px] font-extrabold tabular-nums text-ink">
                        {formatFinancialAmount(model.dailyAllowancePaise)}
                        <span className="text-[11.5px] font-medium text-ink-muted"> / day</span>
                      </span>
                    </div>
                    {runway?.status === "PROJECTED" && budgetTotal !== null && budgetLeft !== null ? (
                      <>
                        <ProgressBar ratio={budgetTotal > 0 ? budgetLeft / budgetTotal : 0} tone={budgetLeft < 0 ? "danger" : budgetLeft < budgetTotal * 0.25 ? "warn" : "brand"} />
                        <div className="flex items-center justify-between text-[11.5px] text-ink-muted">
                          <span>Today&apos;s budget left: {formatINR(budgetLeft)} / {formatINR(budgetTotal)}</span>
                          {model.remainingMonthlyAllowancePaise !== null ? (
                            <span>{formatFinancialAmount(model.remainingMonthlyAllowancePaise)} this month</span>
                          ) : null}
                        </div>
                      </>
                    ) : model.remainingMonthlyAllowancePaise !== null ? (
                      <p className="text-[12px] text-ink-muted">
                        Remaining monthly allowance: {formatFinancialAmount(model.remainingMonthlyAllowancePaise)}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </Card>
        ) : null}

        {/* Financial health summary */}
        {model.healthSummary.show ? (
          <Link to="/insights" className="block rounded-2xl bg-white border border-line shadow-card p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[13px] font-semibold text-ink-soft">Financial health</span>
                <span className={cx("px-2 py-0.5 rounded-full text-[11px] font-semibold", healthTone)}>
                  {model.healthSummary.badgeLabel}
                </span>
              </div>
              <span className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-brand-700 shrink-0">
                Insights <IconChevronRight size={15} />
              </span>
            </div>
            <p className="mt-1.5 text-[12.5px] text-ink-muted leading-snug">{model.healthSummary.summary}</p>
          </Link>
        ) : null}

        {/* This month */}
        <Link to="/insights?tab=month" className="block rounded-2xl bg-white border border-line shadow-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-ink-soft">This month</span>
            <span className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-brand-700">Timeline <IconChevronRight size={15} /></span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <div>
              <p className="text-xs text-ink-muted">Earned</p>
              <p className="text-[17px] font-extrabold tabular-nums text-brand-700">
                {loading && !intel ? "…" : formatFinancialAmount(model.monthlyOverview.earnedIncomePaise)}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Work cost</p>
              <p className="text-[17px] font-extrabold tabular-nums text-ink">
                {loading && !intel ? "…" : formatFinancialAmount(model.monthlyOverview.workExpensePaise)}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Net earned</p>
              <p className="text-[17px] font-extrabold tabular-nums text-brand-700">
                {loading && !intel ? "…" : formatFinancialAmount(model.monthlyOverview.netEarningsPaise)}
              </p>
            </div>
          </div>
          {model.monthlyOverview.expensePaise !== null ? (
            <p className="mt-2 text-[11.5px] text-ink-muted">
              Total spent: {formatINR(model.monthlyOverview.expensePaise)} (personal {formatINR(model.monthlyOverview.personalExpensePaise ?? 0)} · work {formatINR(model.monthlyOverview.workExpensePaise ?? 0)})
            </p>
          ) : null}
          {model.monthlyOverview.nonEarnedInflowPaise && model.monthlyOverview.nonEarnedInflowPaise > 0 ? (
            <p className="mt-2 text-[11.5px] text-ink-muted">
              +{formatINR(model.monthlyOverview.nonEarnedInflowPaise)} non-earned inflows (support/gifts) kept separate
            </p>
          ) : null}
        </Link>

        {/* Recent */}
        <SectionTitle action={<Link to="/activity" className="min-h-[44px] inline-flex items-center px-2 -mr-2 text-[13px] font-semibold text-brand-700">See all</Link>}>Recent activity</SectionTitle>
        <Card className="p-1">
          {recent.loading ? (
            <div className="p-3 space-y-3">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          ) : recent.items && recent.items.length > 0 ? (
            <div className="divide-y divide-line">
              {recent.items.slice(0, 4).map((it) => (
                <ActivityRow key={`${it.kind}-${it.id}`} item={it} />
              ))}
            </div>
          ) : (
            <p className="p-4 text-sm text-ink-muted text-center">Nothing recorded yet. Tap the mic and say "Spent 150 on food".</p>
          )}
        </Card>

        <div className="flex items-center justify-center gap-1.5 pt-1 text-[11.5px] text-ink-faint">
          <IconShield size={14} />
          <span>Private by design. AI suggests, you confirm.</span>
        </div>
      </div>
    </div>
  );
}

function QuickAction({ to, icon, label }: { to: string; icon: React.ReactNode; label: string }) {
  return (
    <Link
      to={to}
      className="h-[88px] rounded-2xl bg-white border border-line shadow-card flex flex-col items-center justify-center gap-1.5 text-center px-2 active:scale-[0.98] transition-transform"
    >
      <span className="w-10 h-10 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center">{icon}</span>
      <span className="text-[13px] font-semibold text-ink leading-4">{label}</span>
    </Link>
  );
}

function RunwayStatus({ runway, today }: { runway: ProcessedRunway; today: string }) {
  if (runway.status !== "PROJECTED") {
    return (
      <Notice
        tone="info"
        title="A few details and FLOVA can plan ahead"
        action={
          <div className="flex flex-wrap gap-2">
            {runway.missingInputs.some((m) => m.startsWith("Balance")) ? (
              <Link to="/checkin" className="inline-flex min-h-[44px] items-center rounded-full bg-sky-700 px-4 text-xs font-semibold text-white">Check in balance</Link>
            ) : null}
            {runway.missingInputs.some((m) => m.startsWith("Daily")) ? (
              <Link to="/profile" className="inline-flex min-h-[44px] items-center rounded-full bg-white border border-sky-200 px-4 text-xs font-semibold text-sky-900">Set daily spending</Link>
            ) : null}
          </div>
        }
      >
        Missing: {runway.missingInputs.join(", ") || runway.reason}
      </Notice>
    );
  }
  if (runway.firstShortfallDate) {
    const n = Math.max(0, daysFromToday(runway.firstShortfallDate, today));
    return (
      <StatusLink to="/insights" tone="danger" icon={<IconAlert size={20} />} title={`Possible shortfall ${n === 0 ? "today" : `in ${n} day${n === 1 ? "" : "s"}`}`}>
        Your money may run low on {formatDay(runway.firstShortfallDate)}.
      </StatusLink>
    );
  }
  if (runway.firstBufferShortfallDate) {
    return (
      <StatusLink to="/insights" tone="warn" icon={<IconAlert size={20} />} title="Your safety cushion gets used">
        Spending dips into your cushion on {formatDay(runway.firstBufferShortfallDate)}.
      </StatusLink>
    );
  }
  return (
    <StatusLink to="/insights" tone="brand" icon={<IconCheckCircle size={20} />} title="Covered for the next 7 days">
      Based on your confirmed money, daily spending and bills.
    </StatusLink>
  );
}

function StatusLink({ to, tone, icon, title, children }: { to: string; tone: "danger" | "warn" | "brand"; icon: React.ReactNode; title: string; children: React.ReactNode }) {
  const tones = {
    danger: "bg-red-50 border-red-100 text-red-900 [&_.ic]:text-red-600",
    warn: "bg-amber-50 border-amber-100 text-amber-950 [&_.ic]:text-amber-600",
    brand: "bg-white border-line text-ink [&_.ic]:text-brand-700",
  }[tone];
  return (
    <Link to={to} className={cx("flex items-center gap-3 rounded-2xl border p-3.5 shadow-card", tones)}>
      <span className="ic shrink-0">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-bold">{title}</span>
        <span className="block text-[12.5px] opacity-80">{children}</span>
      </span>
      <IconChevronRight size={18} className="opacity-50 shrink-0" />
    </Link>
  );
}
