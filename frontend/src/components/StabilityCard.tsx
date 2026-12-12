import { useState } from "react";
import { formatINR } from "../lib/money";
import { recordDebtSettlement } from "../services/peerDebts";
import { keepForSlowWeek, startSlowWeekPot, useFromSlowWeek } from "../stability/slowWeekActions";
import { buildSafetyMoneyPlan } from "../stability/safetyPlan";
import type { DebtPaymentSuggestion, MonthDebtProgressResult } from "../stability/debtProgress";
import type { WeekPatternResult } from "../stability/weekPattern";
import type { ISODate, Paise, PeerDebt, WishGoal } from "../types/contracts";
import { L, type BiText } from "../ui/labels";

interface StabilityCardProps {
  userId: string;
  lang?: "en" | "hi";
  todayISO: ISODate;
  pattern: WeekPatternResult;
  leanWeekGoal: WishGoal | null;
  potBalancePaise: Paise;
  debtSuggestion: DebtPaymentSuggestion | null;
  targetDebt: PeerDebt | null;
  debtProgress: MonthDebtProgressResult;
  onUpdated: () => Promise<void>;
}

function mondayKeyForDate(iso: ISODate): ISODate {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const utc = Date.UTC(y, (m || 1) - 1, d || 1);
  const day = new Date(utc).getUTCDay();
  const offset = (day + 6) % 7;
  const mon = new Date(utc - offset * 86_400_000);
  return `${mon.getUTCFullYear()}-${String(mon.getUTCMonth() + 1).padStart(2, "0")}-${String(mon.getUTCDate()).padStart(2, "0")}`;
}

function dismissKey(userId: string, todayISO: ISODate, kind: "good" | "lean"): string {
  return `flova_stability_dismissed_${userId}_${mondayKeyForDate(todayISO)}_${kind}`;
}

function isDismissed(key: string): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function StabilityCard({
  userId,
  lang = "en",
  todayISO,
  pattern,
  leanWeekGoal,
  potBalancePaise,
  debtSuggestion,
  targetDebt,
  debtProgress,
  onUpdated,
}: StabilityCardProps) {
  const t = (bi: BiText) => bi[lang];
  const [saving, setSaving] = useState(false);
  const [confirmDebt, setConfirmDebt] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [, setDismissTick] = useState(0);

  const leanKey = dismissKey(userId, todayISO, "lean");
  const goodKey = dismissKey(userId, todayISO, "good");

  const canKeep = pattern.goodWeek && pattern.suggestedKeepPaise > 0;
  const canPayDebt = debtSuggestion !== null && targetDebt !== null;

  const showLean = pattern.leanWeek && pattern.suggestedUsePaise > 0 && !isDismissed(leanKey);
  const showGood = !showLean && (canKeep || canPayDebt) && !isDismissed(goodKey);

  const dismiss = (key: string) => {
    try {
      localStorage.setItem(key, "1");
    } catch {
      // Ignore storage errors in restricted contexts
    }
    setConfirmDebt(false);
    setDismissTick((t) => t + 1);
  };

  const handleKeep = async () => {
    if (saving || pattern.suggestedKeepPaise <= 0) return;
    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await keepForSlowWeek({
        amountPaise: pattern.suggestedKeepPaise,
        leanWeekGoal,
        targetPaise: pattern.targetPaise,
        note: "Kept from good week",
      });
      const amtStr = formatINR(pattern.suggestedKeepPaise);
      setFeedback(t(L.stabilityKeptDone).replace("{amount}", amtStr));
      await onUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save right now.");
    } finally {
      setSaving(false);
    }
  };

  const safety = buildSafetyMoneyPlan(pattern, potBalancePaise);

  /** "Start safety money" (no pot yet) or "I kept ₹Y aside" (records what the person kept). */
  const handleSafety = async (keptPaise: Paise | null) => {
    if (saving || safety.status !== "plan") return;
    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      if (keptPaise && keptPaise > 0) {
        await keepForSlowWeek({ amountPaise: keptPaise, leanWeekGoal, targetPaise: safety.targetPaise, note: "Kept for safety money" });
        setFeedback(t(L.stabilityKeptDone).replace("{amount}", formatINR(keptPaise)));
      } else {
        await startSlowWeekPot(safety.targetPaise);
        setFeedback(t(L.safetyStarted).replace("{amount}", formatINR(safety.targetPaise)));
      }
      await onUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save right now.");
    } finally {
      setSaving(false);
    }
  };

  // Nothing kept yet: show the goal as an amount, with a concrete step.
  const safetySlide = (state: string, extra?: string | null) => {
    if (safety.status !== "plan") {
      return slide(state, <p className="text-[14.5px] text-ink-muted leading-snug my-auto">{t(L.safetyNeedCosts)}</p>);
    }
    const perDay = safety.keepPerEarningDayPaise;
    return slide(
      state,
      <>
        <div>
          <p className="font-display text-[19px] font-bold leading-tight text-ink">
            {t(L.safetyGoal).replace("{amount}", formatINR(safety.targetPaise))}
          </p>
          <p className="text-[13px] text-ink-muted leading-snug">{t(L.safetyGoalDays).replace("{days}", String(safety.goalDays))}</p>
          <p className="text-[13px] text-ink leading-snug line-clamp-2 mt-0.5">
            {perDay !== null && safety.weeksToGoal !== null
              ? t(L.safetyKeepPerDay).replace("{amount}", formatINR(perDay)).replace("{weeks}", String(safety.weeksToGoal))
              : extra ?? t(L.safetyKeepGoodDays)}
          </p>
        </div>
        {errorMsg ? <p className="text-[12px] text-terra-700 truncate">{errorMsg}</p> : null}
        <div className="flex gap-2">
          {perDay !== null ? (
            <button type="button" disabled={saving} onClick={() => void handleSafety(perDay)} className={btnPrimary}>
              {t(L.safetyKeptBtn).replace("{amount}", formatINR(perDay))}
            </button>
          ) : !leanWeekGoal ? (
            <button type="button" disabled={saving} onClick={() => void handleSafety(null)} className={btnPrimary}>
              {t(L.safetyStartBtn)}
            </button>
          ) : null}
        </div>
      </>
    );
  };

  const handleUse = async () => {
    if (saving || !leanWeekGoal || pattern.suggestedUsePaise <= 0) return;
    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await useFromSlowWeek({
        amountPaise: pattern.suggestedUsePaise,
        leanWeekGoal,
        note: "Used in short week",
      });
      const amtStr = formatINR(pattern.suggestedUsePaise);
      setFeedback(t(L.stabilityUsedDone).replace("{amount}", amtStr));
      await onUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not update right now.");
    } finally {
      setSaving(false);
    }
  };

  const handleRecordDebt = async () => {
    if (saving || !debtSuggestion || !targetDebt) return;
    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await recordDebtSettlement(targetDebt, {
        direction: "repayment_out",
        amountPaise: debtSuggestion.amountPaise,
        settledAt: new Date().toISOString(),
        notes: "Paid from good week",
      });
      const amtStr = formatINR(debtSuggestion.amountPaise);
      setFeedback(
        t(L.stabilityRecordedDebtDone)
          .replace("{amount}", amtStr)
          .replace("{name}", debtSuggestion.creditorName)
      );
      setConfirmDebt(false);
      await onUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not record payment right now.");
    } finally {
      setSaving(false);
    }
  };

  const btnPrimary =
    "flex-1 min-w-0 min-h-[44px] rounded-[14px] bg-brand-700 px-3 py-2 text-[13.5px] font-bold text-white leading-tight active:scale-[0.98] disabled:opacity-60";
  const btnHaldi =
    "flex-1 min-w-0 min-h-[44px] rounded-[14px] bg-haldi-500 px-3 py-2 text-[13.5px] font-bold text-[#3B2A06] leading-tight active:scale-[0.98] disabled:opacity-60";
  const btnQuiet =
    "min-h-[44px] rounded-[14px] border-[1.5px] border-line bg-white px-3.5 py-2 text-[13.5px] font-semibold text-ink-muted active:scale-[0.98] disabled:opacity-60";

  // Same size and look as the other Home carousel cards.
  const slide = (state: string, body: React.ReactNode, onDismiss?: () => void) => (
    <div
      data-testid="stability-card"
      data-state={state}
      className="snap-start w-[86%] shrink-0 bg-white rounded-[26px] shadow-pill p-4 h-[188px] box-border flex flex-col"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[15px] font-semibold text-brand-700 truncate">{t(L.stabilitySlideTitle)}</span>
        {onDismiss ? (
          <button
            type="button"
            aria-label={t(L.stabilityNotNow)}
            disabled={saving}
            onClick={onDismiss}
            className="-mr-1.5 -mt-1 w-9 h-9 grid place-items-center rounded-full text-ink-muted text-[20px] leading-none active:bg-line/40"
          >
            ×
          </button>
        ) : null}
      </div>
      <div className="flex-1 min-h-0 flex flex-col justify-between mt-1">{body}</div>
    </div>
  );

  if (feedback) {
    return slide(
      "feedback",
      <p className="font-display text-[19px] font-bold leading-snug text-brand-800 my-auto">{feedback}</p>
    );
  }

  if (showLean) {
    const amtStr = formatINR(pattern.suggestedUsePaise);
    return slide(
      "lean",
      <>
        <p className="text-[14.5px] font-semibold text-ink leading-snug line-clamp-3">
          {t(L.stabilityLeanPrompt).replace("{amount}", amtStr)}
        </p>
        {errorMsg ? <p className="text-[12px] text-terra-700 truncate">{errorMsg}</p> : null}
        <div className="flex gap-2">
          <button type="button" disabled={saving} onClick={handleUse} className={btnPrimary}>
            {t(L.stabilityUseBtn).replace("{amount}", amtStr)}
          </button>
        </div>
      </>,
      () => dismiss(leanKey)
    );
  }

  if (showGood) {
    const keepStr = canKeep ? formatINR(pattern.suggestedKeepPaise) : "";
    const repayStr = canPayDebt ? formatINR(debtSuggestion!.amountPaise) : "";
    const creditorName = debtSuggestion?.creditorName ?? "";

    if (confirmDebt && canPayDebt) {
      return slide(
        "good",
        <>
          <p className="text-[14px] font-semibold text-ink leading-snug line-clamp-3">
            {t(L.stabilityConfirmDebtTitle).replace("{amount}", repayStr).replace("{name}", creditorName)}
          </p>
          {errorMsg ? <p className="text-[12px] text-terra-700 truncate">{errorMsg}</p> : null}
          <div className="flex gap-2">
            <button type="button" disabled={saving} onClick={handleRecordDebt} className={btnPrimary}>
              {t(L.stabilityRecordBtn)}
            </button>
            <button type="button" disabled={saving} onClick={() => setConfirmDebt(false)} className={btnQuiet}>
              {t(L.stabilityCancelBtn)}
            </button>
          </div>
        </>
      );
    }

    return slide(
      "good",
      <>
        <div>
          <p className="font-display text-[20px] font-bold leading-tight text-ink">{t(L.stabilityGoodShort)}</p>
          <p className="text-[13.5px] text-ink-muted leading-snug truncate">
            {t(L.stabilityGoodExtra).replace("{extra}", formatINR(pattern.extraEarnedPaise))}
          </p>
        </div>
        {errorMsg ? <p className="text-[12px] text-terra-700 truncate">{errorMsg}</p> : null}
        <div className="flex gap-2">
          {canKeep ? (
            <button type="button" disabled={saving} onClick={handleKeep} className={btnPrimary}>
              {t(L.stabilityKeepBtn).replace("{amount}", keepStr)}
            </button>
          ) : null}
          {canPayDebt ? (
            <button type="button" disabled={saving} onClick={() => setConfirmDebt(true)} className={btnHaldi}>
              <span className="line-clamp-2">
                {t(L.stabilityPaidShort).replace("{amount}", repayStr).replace("{name}", creditorName)}
              </span>
            </button>
          ) : null}
        </div>
      </>,
      () => dismiss(goodKey)
    );
  }

  if (pattern.status === "learning") {
    if (potBalancePaise <= 0) return safetySlide("learning", t(L.stabilityLearning));
    return slide(
      "learning",
      <p className="text-[14.5px] text-ink-muted leading-snug my-auto">{t(L.stabilityLearning)}</p>
    );
  }

  if (potBalancePaise <= 0) return safetySlide("progress");

  // Goal in days of costs: 7 while learning, 7–21 once the real swing is learned (Phase 4).
  const dailyCostPaise = Math.round(pattern.weeklyEssentialsPaise / 7);
  const goalDays =
    dailyCostPaise > 0 && pattern.targetPaise > 0 ? Math.ceil(pattern.targetPaise / dailyCostPaise) : 7;
  const pct =
    pattern.targetPaise > 0 ? Math.min(100, Math.round((potBalancePaise / pattern.targetPaise) * 100)) : 0;
  const swingLine =
    pattern.swing.status === "ready" && pattern.swing.swingLevel !== "steady"
      ? t(L.stabilitySwing)
          .replace("{normal}", formatINR(pattern.swing.normalWeekPaise))
          .replace("{slow}", formatINR(pattern.swing.slowWeekPaise))
      : null;

  // Same "still to give" total as Home and the Udhaar & loans hub (udhaar you took + your group shares).
  const movedThisMonth = debtProgress.borrowedPaise > 0 || debtProgress.repaidPaise > 0;
  const monthLine = movedThisMonth
    ? t(L.stabilityMonthLine)
        .replace("{took}", formatINR(debtProgress.borrowedPaise))
        .replace("{gave}", formatINR(debtProgress.repaidPaise))
    : null;
  let debtLine: string | null = null;
  if (debtProgress.owedNowPaise > 0) {
    debtLine = t(L.stabilityStillToGive).replace("{amount}", formatINR(debtProgress.owedNowPaise));
  } else if (movedThisMonth || potBalancePaise > 0) {
    debtLine = t(L.stabilityNothingToGive);
  }
  // The card has room for two small lines: debt lines win over the swing line.
  const showSwing = Boolean(swingLine) && !(monthLine && debtLine);

  return slide(
    "progress",
    <>
      <div>
        <div className="font-display tabular-nums text-[34px] font-extrabold leading-[1.1] text-ink">
          {formatINR(potBalancePaise)}
        </div>
        <div className="mt-1.5 h-2 w-full rounded-full bg-brand-100 overflow-hidden">
          <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1 text-[13px] text-ink-muted truncate">
          {potBalancePaise > 0
            ? t(L.stabilityCoverLine)
                .replace("{goalDays}", String(goalDays))
                .replace("{days}", String(Math.min(goalDays, pattern.coverDays)))
            : t(L.stabilityEmpty)}
        </p>
      </div>
      <div className="space-y-0.5">
        {showSwing ? (
          <p data-testid="stability-swing" className="text-[12.5px] text-ink-muted truncate">{swingLine}</p>
        ) : null}
        {monthLine ? <p className="text-[12.5px] text-ink-muted truncate">{monthLine}</p> : null}
        {debtLine ? <p className="text-[12.5px] font-semibold text-brand-700 truncate">{debtLine}</p> : null}
      </div>
    </>
  );
}
