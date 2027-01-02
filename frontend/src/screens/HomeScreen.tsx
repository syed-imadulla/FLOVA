// Home — Haldi & Peacock redesign. Powered by the shared Sprint 6B financial intelligence layer.
import { dueBadge, nextDueForTiles } from "../app/homeDueTiles";
import { homeGreeting } from "../ui/greeting";
import { usualDailyCostPaise } from "../app/dailyCost";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { cancelTodaysCheckinNudge, refreshReminders } from "../notifications/reminderScheduler";
import { resolveReminderLang } from "../notifications/reminderPlan";
import { useSession } from "../auth/useSession";
import { todayLocalISO } from "../data/dates";
import { formatINR, toPaise } from "../lib/money";
import { useProfile } from "../profile/useProfile";
import { buildHomeDashboardModel } from "../app/homeDashboardModel";
import { useActivity } from "../app/useActivity";
import { buildWeekChart, isEarnedIncome, shiftISODate } from "../app/weekChartModel";
import { useFinancialIntelligence } from "../app/useFinancialIntelligence";
import { useDataVersion } from "../data/DataVersionProvider";
import { useStabilityData } from "../stability/useStabilityData";
import { deriveProtectionHorizon } from "../engine/adaptiveBuffer";
import { owedTotals } from "../owed/owedTotals";
import { monthDebtProgress, suggestGoodWeekDebtPayment } from "../stability/debtProgress";
import { analyzeWeekPattern, findSlowWeekPot, sumKeptThisWeekPaise } from "../stability/weekPattern";
import { StabilityCard } from "../components/StabilityCard";
import { useWish } from "../wish/useWish";
import { useLatestCheckin } from "../data/useLatestCheckin";
import { checkinReason, needsCheckinToday, type CheckinReason } from "../checkin/voiceCheckin";
import { BigTile, ListenButton } from "../ui/flova";
import { L } from "../ui/labels";
import { Notice, Sheet, Skeleton, cx, formatDay } from "../ui/kit";
import { buildSpendExplanation } from "../app/spendExplanation";
import { buildNextWeekOutlook, nextWeekLines } from "../stability/safetyPlan";
import { IconBank, IconMic, IconCalendar, IconCamera, IconChevronRight, IconInsights, IconArrowDown, IconArrowUp, IconWish, IconShield, IconWallet } from "../ui/icons";


const CHECKIN_WHY_TEXT: Record<CheckinReason, string> = {
  first: "Tell Flova how much money you have now.",
  stale: "It has been over 2 weeks. Count your cash and bank once.",
  unmarked: "Some money is not marked cash or bank. Count once to fix it.",
  negative: "Cash or bank looks below zero. Count once to fix it.",
};

export function HomeScreen() {
  const { user } = useSession();
  const { profile } = useProfile();
  const { bump } = useDataVersion();
  const { data: intel, rawInput, wishGoals, loading, error, reload: reloadIntel } = useFinancialIntelligence({ horizonDays: 7 });
  const today = todayLocalISO();
  const {
    transactions: stabilityTxs,
    peerDebts,
    debtSettlements,
    groupSplits,
    loans,
  } = useStabilityData(user?.id, today);
  const todayActivity = useActivity({ from: today, to: today, includeExpectedPayouts: false });
  const weekActivity = useActivity({ from: shiftISODate(today, -6), to: today, includeExpectedPayouts: false });
  const weekBars = useMemo(() => buildWeekChart(weekActivity.items ?? [], today, "week").bars, [weekActivity.items, today]);
  const weekMax = weekBars.reduce((m, b) => Math.max(m, b.inPaise), 0);
  const { wish } = useWish();
  const { checkin, loading: checkinLoading } = useLatestCheckin();

  useEffect(() => {
    if (checkinLoading || todayActivity.loading) return;
    const hasTodayActivity =
      (todayActivity.items?.length ?? 0) > 0 || !needsCheckinToday(checkin?.checked_at, today);
    if (hasTodayActivity) {
      void cancelTodaysCheckinNudge();
    }
  }, [checkinLoading, checkin?.checked_at, todayActivity.loading, todayActivity.items, today]);

  const [activeSlide, setActiveSlide] = useState(0);
  const [showWhy, setShowWhy] = useState(false);
  const carouselRef = useRef<HTMLDivElement | null>(null);

  const model = useMemo(() => buildHomeDashboardModel(intel), [intel]);
  const spendWhy = useMemo(() => {
    if (!model.spendBreakdown) return null;
    const p = rawInput?.profile;
    // Known only when both home and work costs are known (₹0 counts as known).
    const usual = usualDailyCostPaise(p);
    const from = p?.essentialsFrom;
    return buildSpendExplanation({
      breakdown: model.spendBreakdown,
      dailyAllowancePaise: model.dailyAllowancePaise,
      usualDailyPaise: usual,
      usualFrom: from && (from.living === "learned" || from.work === "learned") ? "learned" : usual !== null ? "stated" : null,
    });
  }, [model, rawInput]);
  // Ask for a cash count only when the figures may have drifted, not every day.
  const checkinWhy: CheckinReason | null = checkinLoading
    ? null
    : checkinReason({
        checkedAt: checkin?.checked_at,
        todayISO: today,
        unallocatedDeltaPaise: model.unallocatedDeltaPaise,
        cashPaise: model.cashBalancePaise,
        bankPaise: model.bankBalancePaise,
      });

  const runway = intel?.runway ?? null;
  const displayName = profile?.display_name?.trim() || "";
  const firstName = displayName ? displayName.split(/\s+/)[0] : "";
  const greeting = homeGreeting(firstName);
  const avatarInitial = (displayName || user?.email || "F").charAt(0).toUpperCase();
  const userLang = profile?.preferred_language ?? "auto";

  const { todayEarnedPaise, todaySpentPaise } = useMemo(() => {
    let earned = 0;
    let spent = 0;
    for (const it of todayActivity.items ?? []) {
      if (it.ownership === "not_mine") continue;
      if (it.kind === "checkin" || it.kind === "expected_payout") continue;
      if (isEarnedIncome(it)) earned += it.amountPaise ?? 0;
      else if (it.type === "expense") spent += it.amountPaise ?? 0;
    }
    return { todayEarnedPaise: earned, todaySpentPaise: spent };
  }, [todayActivity.items]);
  const todayNetPaise = todayEarnedPaise - todaySpentPaise;

  const runwayDays = runway?.runwayDays ?? null;
  const heroAmountPaise =
    model.dailyAllowancePaise !== null
      ? model.dailyAllowancePaise
      : model.safeToSpendPaise;
  // Today's limit, counted down by today's spending (null before any spending today).
  const dayCount = model.dailyAllowancePaise !== null && model.todaySpend && model.todaySpend.spentPaise > 0 ? model.todaySpend : null;
  const rupees = (p: number) => formatINR(Math.floor(p / 100) * 100);
  const heroLabel =
    model.dailyAllowancePaise !== null ? (dayCount ? { en: "Left to spend today" } : L.spendToday) : L.spendWeek;
  const heroSubline = dayCount
    ? dayCount.overPaise > 0
      ? `${rupees(dayCount.overPaise)} over today's ${rupees(dayCount.limitPaise)}`
      : `of ${rupees(dayCount.limitPaise)} · spent ${rupees(dayCount.spentPaise)}`
    : null;
  const heroListenText =
    heroAmountPaise !== null
      ? `${
          model.dailyAllowancePaise === null
            ? `You can spend ${rupees(heroAmountPaise)} this week.`
            : dayCount
              ? dayCount.overPaise > 0
                ? `Today's limit was ${rupees(dayCount.limitPaise)}. You spent ${rupees(dayCount.overPaise)} more than that, so tomorrow will be about ${rupees(dayCount.tomorrowLessPaise)} lower.`
                : `You can still spend ${rupees(heroAmountPaise)} today, out of ${rupees(dayCount.limitPaise)}.`
              : `You can spend ${rupees(heroAmountPaise)} today.`
        }${runwayDays !== null ? ` Money lasts ${runwayDays} days.` : ""}${spendWhy?.slowDaysLine ? ` ${spendWhy.slowDaysLine}` : ""}`
      : "";

  const todayListenText = `Today you earned ${formatINR(Math.floor(todayEarnedPaise / 100) * 100)} and spent ${formatINR(Math.floor(todaySpentPaise / 100) * 100)}.`;

  const showSlide3 = model.confirmedCashPaise !== null;
  const showStabilitySlide = Boolean(user?.id && intel && !loading);
  const slideLabels = [
    "You can spend today",
    ...(showStabilitySlide ? ["Slow-week money"] : []),
    "Today",
    ...(showSlide3 ? ["Money in hand"] : []),
  ];

  const handleCarouselScroll = () => {
    const el = carouselRef.current;
    if (!el || el.clientWidth <= 0) return;
    const first = el.firstElementChild as HTMLElement | null;
    const step = first ? first.offsetWidth + 12 : el.clientWidth;
    const idx = Math.round(el.scrollLeft / step);
    if (idx !== activeSlide && idx >= 0 && idx < slideLabels.length) {
      setActiveSlide(idx);
    }
  };

  const jumpToSlide = (idx: number) => {
    setActiveSlide(idx);
    const el = carouselRef.current;
    if (el) {
      const first = el.firstElementChild as HTMLElement | null;
      const step = first ? first.offsetWidth + 12 : el.clientWidth;
      el.scrollTo({ left: idx * step, behavior: "smooth" });
    }
  };

  const leanWeekGoal = useMemo(() => findSlowWeekPot(wishGoals), [wishGoals]);
  const slowWeekPotBalancePaise = leanWeekGoal ? toPaise(leanWeekGoal.saved_amount) : 0;
  const keptThisWeekPaise = useMemo(
    () => sumKeptThisWeekPaise(wishGoals, today),
    [wishGoals, today]
  );
  // Effective daily costs (learned from entries once ready, else the onboarding answer).
  // Unknown costs keep nothing (the card then asks for them); never guessed as ₹0.
  const dailyEssentialCostPaise = usualDailyCostPaise(rawInput?.profile) ?? 0;

  const profileProtectionDays = deriveProtectionHorizon({
    workProfile: profile?.work_profile ?? undefined,
    incomeVariability: profile?.income_variability ?? undefined,
  });
  const weekPattern = useMemo(
    () =>
      analyzeWeekPattern({
        transactions: stabilityTxs,
        todayISO: today,
        dailyEssentialCostPaise,
        safeToSpendThisWeekPaise: intel?.safeToSpendThisWeekPaise ?? 0,
        shortfallBeforeNextIncomePaise: intel?.safeToSpend?.shortfallPaise ?? 0,
        slowWeekPotBalancePaise,
        keptThisWeekPaise,
        profileProtectionDays,
      }),
    [
      profileProtectionDays,
      stabilityTxs,
      today,
      dailyEssentialCostPaise,
      intel?.safeToSpendThisWeekPaise,
      intel?.safeToSpend?.shortfallPaise,
      slowWeekPotBalancePaise,
      keptThisWeekPaise,
    ]
  );

  const debtSuggestion = useMemo(
    () =>
      suggestGoodWeekDebtPayment({
        weekPattern,
        obligations: intel?.debtPlan?.obligations ?? [],
        peerDebts,
        settlements: debtSettlements,
        todayISO: today,
        safeToSpendThisWeekPaise: intel?.safeToSpendThisWeekPaise ?? 0,
      }),
    [
      weekPattern,
      intel?.debtPlan?.obligations,
      peerDebts,
      debtSettlements,
      today,
      intel?.safeToSpendThisWeekPaise,
    ]
  );

  const targetDebt = useMemo(
    () => (debtSuggestion ? peerDebts.find((d) => d.id === debtSuggestion.debtId) ?? null : null),
    [debtSuggestion, peerDebts]
  );

  // Same totals as the Udhaar & loans hub: what you have to give and what you will get, never netted.
  const owed = useMemo(() => owedTotals(peerDebts, groupSplits, loans, today), [peerDebts, groupSplits, loans, today]);

  const debtProgress = useMemo(
    () => monthDebtProgress({ peerDebts, settlements: debtSettlements, todayISO: today, groupSplits, loans }),
    [peerDebts, debtSettlements, today, groupSplits, loans]
  );

  // Next bill for the Bills tile (bills only); repaying udhaar and loan kisht go on Udhaar & loans.
  const { bill: nextBill, owed: nextOwed } = useMemo(() => {
    const kishtIds = new Set((loans ?? []).flatMap((l) => l.kisht.map((k) => k.id)));
    return nextDueForTiles(model.upcomingExpenses?.items ?? [], kishtIds);
  }, [model.upcomingExpenses, loans]);

  const billBadge = dueBadge(nextBill?.daysDelta);
  const owedBadge = dueBadge(nextOwed?.daysDelta);

  const wishPct = wish && wish.targetPaise > 0
    ? Math.min(100, Math.floor((wish.savedPaise * 100) / wish.targetPaise))
    : 0;

  const tipSentence = model.advisorBriefing?.nextBestAction
    ? (() => {
        const raw = model.advisorBriefing.nextBestAction.trim();
        const dotIdx = raw.indexOf(".");
        return dotIdx >= 0 ? raw.slice(0, dotIdx + 1) : raw;
      })()
    : "";

  return (
    <div className="relative overflow-x-hidden">
      {/* Curved peacock band */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-10 -right-10 top-0 h-[316px] rounded-b-[50%_64px] bg-brand-700 bg-[radial-gradient(rgba(255,255,255,0.10)_1.4px,transparent_1.6px)] [background-size:18px_18px]"
      />

      {/* Header */}
      <header className="relative flex items-center justify-between px-[22px] pt-[22px]">
        <div className="min-w-0 flex flex-col">
          <span className="text-[14px] text-brand-100">{formatDay(today)}</span>
          <h1 className="font-display text-[26px] font-bold text-white leading-[1.2] truncate">{greeting}</h1>
        </div>
        <Link
          to="/profile"
          aria-label="Profile"
          className="w-12 h-12 shrink-0 rounded-full bg-haldi-500 text-[#3B2A06] border-[3px] border-white/35 font-display text-[20px] font-extrabold flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {avatarInitial}
        </Link>
      </header>

      {/* Hero carousel */}
      <div className="relative mt-[18px] px-[18px]">
        {error ? (
          <Notice tone="danger" title="Couldn't load your money">{error}</Notice>
        ) : loading && !intel ? (
          <>
            <Skeleton className="h-[188px] w-[86%] rounded-[26px]" />
            <div className="h-2 mt-3.5" />
          </>
        ) : (
          <>
            <div>
              {/* Cards sit side by side; the next one peeks in from the right. */}
              <div
                ref={carouselRef}
                onScroll={handleCarouselScroll}
                className="-mx-[18px] px-[18px] scroll-px-[18px] flex gap-3 snap-x snap-mandatory overflow-x-auto no-scrollbar py-1"
              >
                {/* Slide 1: Spend today / this week / check in */}
                <div className="snap-start w-[86%] shrink-0 bg-white rounded-[26px] shadow-pill p-4 h-[188px] box-border flex flex-col justify-between">
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="text-[15px] font-semibold text-brand-700">{heroLabel.en}</span>
                      {heroAmountPaise !== null ? (
                        <>
                          <span className="font-display tabular-nums text-[42px] font-extrabold leading-[1.05] text-ink mt-1">
                            {formatINR(Math.floor(heroAmountPaise / 100) * 100)}
                          </span>
                          {heroSubline ? (
                            <span
                              className={cx(
                                "text-[14px] font-semibold",
                                dayCount && dayCount.overPaise > 0 ? "text-terra-700" : "text-ink-muted"
                              )}
                            >
                              {heroSubline}
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <>
                          <Link
                            to="/checkin/voice"
                            className="mt-3 inline-flex min-h-[48px] items-center gap-2 rounded-2xl bg-haldi-500 px-5 font-display text-[17px] font-bold text-[#3B2A06] active:scale-[0.98]"
                          >
                            <IconMic size={20} /> {L.tellCash.en}
                          </Link>
                          <span className="mt-2 text-[13px] text-ink-muted">Say “I have ₹500 cash and ₹2,000 in bank”</span>
                        </>
                      )}
                    </div>
                    {weekMax > 0 ? (
                      <div className="flex items-end gap-[5px] h-[72px] pt-2 shrink-0" aria-hidden="true" title="Earned, last 7 days">
                        {weekBars.map((b) => (
                          <div
                            key={b.key}
                            className={cx("w-[9px] rounded-[5px]", b.isToday ? "bg-brand-700" : "bg-brand-200")}
                            style={{ height: `${b.inPaise > 0 ? Math.max(6, Math.round((b.inPaise * 64) / weekMax)) : 3}px` }}
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {heroAmountPaise !== null ? (
                    <div className="flex items-center gap-2.5 mt-3">
                      {runwayDays !== null ? (
                        <span className="inline-flex items-center gap-1.5 bg-brand-50 text-brand-800 rounded-full px-3 py-1.5 text-[14px] font-semibold">
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                            <rect x="3" y="7" width="16" height="10" rx="2" />
                            <path d="M21 10v4" />
                            <path d="M6 10v4M9 10v4M12 10v4" />
                          </svg>
                          Money lasts {runwayDays} {runwayDays === 1 ? "day" : "days"}
                        </span>
                      ) : null}
                      {spendWhy ? (
                        <button
                          type="button"
                          onClick={() => setShowWhy(true)}
                          className="text-[14px] font-semibold text-brand-700 underline underline-offset-2 min-h-[40px] px-1"
                        >
                          Why this amount?
                        </button>
                      ) : null}
                      <ListenButton text={heroListenText} lang={userLang} label="Listen" className="ml-auto" />
                    </div>
                  ) : null}
                </div>

                {/* Slide 2: Slow-week money (good week / lean week / progress) */}
                {user?.id && intel && !loading ? (
                  <StabilityCard
                    userId={user.id}
                    lang={resolveReminderLang(userLang) === "hi" ? "hi" : "en"}
                    todayISO={today}
                    pattern={weekPattern}
                    leanWeekGoal={leanWeekGoal}
                    potBalancePaise={slowWeekPotBalancePaise}
                    debtSuggestion={debtSuggestion}
                    targetDebt={targetDebt}
                    debtProgress={debtProgress}
                    onUpdated={async () => {
                      bump();
                      await reloadIntel();
                      void refreshReminders();
                    }}
                  />
                ) : null}
                {/* Slide 2: Today */}
                <div className="snap-start w-[86%] shrink-0 bg-white rounded-[26px] shadow-pill p-4 h-[188px] box-border flex flex-col">
                  <span className="text-[15px] font-semibold text-brand-700">{L.today.en}</span>
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    <div className="bg-brand-50 rounded-[16px] px-2.5 py-2 min-w-0">
                      <div className="flex items-center gap-1.5 text-[14px] font-semibold text-brand-800">
                        <span className="grid place-items-center w-6 h-6 rounded-full bg-brand-700 text-white shrink-0"><IconArrowDown size={14} /></span>
                        Earned
                      </div>
                      <div className="font-display tabular-nums text-[24px] font-extrabold leading-tight text-brand-800 mt-0.5 whitespace-nowrap overflow-hidden text-ellipsis">
                        {formatINR(Math.floor(todayEarnedPaise / 100) * 100)}
                      </div>
                    </div>
                    <div className="bg-terra-50 rounded-[16px] px-2.5 py-2 min-w-0">
                      <div className="flex items-center gap-1.5 text-[14px] font-semibold text-terra-800">
                        <span className="grid place-items-center w-6 h-6 rounded-full bg-terra-600 text-white shrink-0"><IconArrowUp size={14} /></span>
                        Spent
                      </div>
                      <div className="font-display tabular-nums text-[24px] font-extrabold leading-tight text-terra-800 mt-0.5 whitespace-nowrap overflow-hidden text-ellipsis">
                        {formatINR(Math.floor(todaySpentPaise / 100) * 100)}
                      </div>
                    </div>
                  </div>
                  <div className="mt-auto flex items-center gap-2">
                    <span
                      className={cx(
                        "flex-1 min-w-0 truncate rounded-[14px] px-3 py-2 text-[14px] font-semibold",
                        todayNetPaise >= 0 ? "bg-haldi-50 text-[#5A3F05]" : "bg-terra-50 text-terra-800"
                      )}
                    >
                      {todayEarnedPaise === 0 && todaySpentPaise === 0
                        ? "Nothing yet today"
                        : todayNetPaise >= 0
                          ? `You kept ${formatINR(todayNetPaise)}`
                          : `${formatINR(Math.abs(todayNetPaise))} more spent`}
                    </span>
                    <ListenButton text={todayListenText} lang={userLang} label="Listen" />
                  </div>
                </div>

                {/* Slide 3: Money in hand */}
                {showSlide3 && model.confirmedCashPaise !== null ? (
                  <div className="snap-start w-[86%] shrink-0 bg-white rounded-[26px] shadow-pill p-4 h-[188px] box-border flex flex-col">
                    <span className="text-[15px] font-semibold text-brand-700">{L.moneyInHand.en}</span>
                    <div className="font-display tabular-nums text-[36px] font-extrabold leading-[1.1] text-ink mt-0.5">
                      {formatINR(model.confirmedCashPaise)}
                    </div>
                    <div className="flex gap-2 mt-2">
                      <span className="flex-1 min-w-0 flex items-center gap-1.5 border-[1.5px] border-line rounded-[14px] px-2 py-1.5 text-[13px] text-ink">
                        <IconWallet size={18} className="text-brand-700 shrink-0" />
                        <span>Cash</span>
                        <b className="font-display tabular-nums ml-auto">
                          {model.cashBalancePaise !== null ? formatINR(model.cashBalancePaise) : "—"}
                        </b>
                      </span>
                      <span className="flex-1 min-w-0 flex items-center gap-1.5 border-[1.5px] border-line rounded-[14px] px-2 py-1.5 text-[13px] text-ink">
                        <IconBank size={18} className="text-brand-700 shrink-0" />
                        <span>Bank</span>
                        <b className="font-display tabular-nums ml-auto">
                          {model.bankBalancePaise !== null ? formatINR(model.bankBalancePaise) : "—"}
                        </b>
                      </span>
                    </div>
                    {model.unallocatedDeltaPaise !== 0 ? (
                      <p className="text-[13px] leading-tight text-ink-muted mt-1.5 truncate">
                        {model.unallocatedDeltaPaise > 0 ? "+" : "−"}
                        {formatINR(Math.abs(model.unallocatedDeltaPaise))} not marked cash or bank
                      </p>
                    ) : null}
                    {model.custodialOwedPaise > 0 ? (
                      <p className="text-[13px] leading-tight font-semibold text-indigo-700 mt-1 truncate">
                        {formatINR(model.custodialOwedPaise)} is not yours (COD)
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            {/* Dots • — • */}
            <div className="flex justify-center items-center gap-2 mt-3.5">
              {slideLabels.map((label, i) => (
                <button
                  key={label}
                  type="button"
                  aria-label={`Show ${label}`}
                  onClick={() => jumpToSlide(i)}
                  className={cx(
                    "h-2 rounded-full transition-all",
                    i === activeSlide ? "w-[26px] bg-haldi-500" : "w-2 bg-line"
                  )}
                />
              ))}
            </div>
          </>
        )}
      </div>

      <Sheet open={showWhy && !!spendWhy} onClose={() => setShowWhy(false)} title="How is this worked out?">
        {spendWhy ? (
          <div className="space-y-3">
            <div className="rounded-[18px] border-[1.5px] border-line divide-y divide-line">
              {spendWhy.rows.map((r, i) => (
                <div key={`${i}-${r.label}`} className={cx("flex items-center justify-between gap-3 px-3.5 py-2.5 text-[15px]", r.kind === "total" && "font-bold")}>
                  <span className="text-ink">{r.label}</span>
                  <span className="font-display tabular-nums text-ink shrink-0">
                    {r.kind === "minus" ? "− " : ""}
                    {formatINR(r.amountPaise)}
                  </span>
                </div>
              ))}
            </div>
            {spendWhy.todayLine ? <p className="text-[15px] font-semibold text-ink">{spendWhy.todayLine}</p> : null}
            {spendWhy.shortLine ? <p className="text-[15px] font-semibold text-terra-700">{spendWhy.shortLine}</p> : null}
            <p className="text-[15px] text-ink">{spendWhy.daysLine}</p>
            {spendWhy.billLines.map((line) => (
              <p key={line} className="text-[15px] text-ink">{line}</p>
            ))}
            {spendWhy.slowDaysLine ? <p className="text-[15px] text-ink">{spendWhy.slowDaysLine}</p> : null}
            {spendWhy.usualLine ? <p className="text-[15px] text-ink">{spendWhy.usualLine}</p> : null}
            {spendWhy.debtLaterLine ? <p className="text-[14px] text-ink-muted">{spendWhy.debtLaterLine}</p> : null}
          </div>
        ) : null}
      </Sheet>

      {/* Main body below band */}
      <div className="relative px-[18px] pt-6 pb-6 space-y-4">
        {/* Cash count by voice, offered only when cash/bank may have drifted. */}
        {checkinWhy && heroAmountPaise !== null ? (
          <Link
            to="/checkin/voice"
            className="flex items-center gap-3.5 rounded-[22px] bg-haldi-50 border-[1.5px] border-haldi-200 px-4 py-3.5 active:scale-[0.99]"
          >
            <span className="grid place-items-center w-12 h-12 rounded-full bg-haldi-500 text-[#3B2A06] shrink-0">
              <IconMic size={22} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-[17px] font-bold text-ink">Check in by voice</span>
              <span className="block text-[14px] text-ink-muted">{CHECKIN_WHY_TEXT[checkinWhy]}</span>
            </span>
            <IconChevronRight size={20} className="text-ink-muted shrink-0" />
          </Link>
        ) : null}
        {/* Next week: what a usual and a slow week bring, and what to keep (only for people who earn). */}
        {weekPattern.weeksLearned > 0 || weekPattern.thisWeekEarnedPaise > 0 ? (
          <div data-testid="next-week" className="rounded-[22px] bg-white border-[1.5px] border-line px-4 py-3.5">
            <h2 className="font-display text-[17px] font-bold text-ink">Next week</h2>
            {nextWeekLines(buildNextWeekOutlook(weekPattern, slowWeekPotBalancePaise), formatINR).map((line) => (
              <p key={line} className="text-[14.5px] text-ink leading-snug mt-1">{line}</p>
            ))}
          </div>
        ) : null}
        {/* Useful for you */}
        <div>
          <div className="flex items-baseline justify-between mb-2.5">
            <h2 className="font-display text-[19px] font-bold text-ink">{L.usefulForYou.en}</h2>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <BigTile
              to="/commitments"
              tone="terra"
              icon={<IconCalendar size={24} />}
              title={L.bills.en}
              badge={billBadge}
              badgeTone={nextBill && nextBill.daysDelta !== null && nextBill.daysDelta <= 3 ? "terra" : "green"}
              value={nextBill ? nextBill.title : undefined}
              sub={
                nextBill
                  ? nextBill.amountPaise !== null
                    ? <b className="font-display text-ink">{formatINR(nextBill.amountPaise)}</b>
                    : undefined
                  : "No bills soon"
              }
            />

            <BigTile
              to="/people"
              tone="haldi"
              icon={<IconInsights size={24} />}
              title={L.udhaar.en}
              badge={owedBadge}
              badgeTone={nextOwed && nextOwed.daysDelta !== null && nextOwed.daysDelta <= 3 ? "terra" : "green"}
              value={nextOwed ? `${nextOwed.title}${nextOwed.amountPaise !== null ? ` ${formatINR(nextOwed.amountPaise)}` : ""}` : undefined}
              sub={
                owed.givePaise > 0 || owed.getPaise > 0 ? (
                  <>
                    {owed.givePaise > 0 ? (
                      <>Give <b className="font-display text-terra-700">{formatINR(owed.givePaise)}</b></>
                    ) : null}
                    {owed.givePaise > 0 && owed.getPaise > 0 ? " · " : null}
                    {owed.getPaise > 0 ? (
                      <>Get <b className="font-display text-brand-800">{formatINR(owed.getPaise)}</b></>
                    ) : null}
                  </>
                ) : (
                  "All clear"
                )
              }
            />

            <BigTile
              to="/wish"
              tone="green"
              icon={<IconWish size={24} />}
              title={L.gullak.en}
              sub={wish ? wish.name : "Start saving"}
              rightSlot={
                wish ? (
                  <span
                    className="w-10 h-10 rounded-full flex items-center justify-center"
                    style={{ background: `conic-gradient(#0B5D4F 0 ${wishPct}%, #E3F1EC ${wishPct}% 100%)` }}
                  >
                    <span className="w-[30px] h-[30px] rounded-full bg-white flex items-center justify-center font-display text-[11px] font-bold text-brand-800">
                      {wishPct}%
                    </span>
                  </span>
                ) : undefined
              }
            />

            <BigTile
              to="/catch"
              tone="indigo"
              icon={<IconCamera size={24} />}
              title={L.billPhoto.en}
              sub="Snap a receipt"
            />
          </div>
        </div>

        {/* Flova tip */}
        {model.advisorBriefing ? (
          <div className="bg-haldi-50 rounded-[18px] p-3 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-[15px] leading-[1.35] text-[#3B2A06]">
                <b>Flova says:</b> {tipSentence}
              </p>
              <Link
                to="/voice"
                className="inline-flex items-center gap-1 text-[13px] font-semibold text-haldi-900 mt-1"
              >
                Ask Flova about this <IconChevronRight size={14} />
              </Link>
            </div>
            <ListenButton text={tipSentence} lang={userLang} label="Listen to tip" className="bg-haldi-500 text-[#3B2A06]" />
          </div>
        ) : null}

        <div className="flex items-center justify-center gap-1.5 pt-1 text-[11.5px] text-ink-faint">
          <IconShield size={14} />
          <span>Private by design. AI suggests, you confirm.</span>
        </div>
      </div>
    </div>
  );
}

