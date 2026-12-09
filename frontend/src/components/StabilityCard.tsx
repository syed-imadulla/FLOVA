import { useState } from "react";
import { formatINR } from "../lib/money";
import { recordDebtSettlement } from "../services/peerDebts";
import { keepForSlowWeek, useFromSlowWeek } from "../stability/slowWeekActions";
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

  if (feedback) {
    return (
      <div
        data-testid="stability-card"
        data-state="feedback"
        className="rounded-[22px] bg-brand-50 border border-brand-200 px-4 py-3 text-[14px] font-semibold text-brand-800"
      >
        {feedback}
      </div>
    );
  }

  if (showLean) {
    const amtStr = formatINR(pattern.suggestedUsePaise);
    return (
      <div
        data-testid="stability-card"
        data-state="lean"
        className="rounded-[22px] bg-haldi-50 border-[1.5px] border-haldi-200 px-4 py-3.5 space-y-3"
      >
        <p className="text-[14px] font-semibold text-ink leading-snug">
          {t(L.stabilityLeanPrompt).replace("{amount}", amtStr)}
        </p>
        {errorMsg ? <p className="text-[12px] text-terra-700">{errorMsg}</p> : null}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={handleUse}
            className="flex-1 min-h-[44px] rounded-xl bg-brand-700 px-4 py-2 text-[14px] font-bold text-white active:scale-[0.98] disabled:opacity-60"
          >
            {t(L.stabilityUseBtn).replace("{amount}", amtStr)}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => dismiss(leanKey)}
            className="min-h-[44px] rounded-xl border border-line bg-surface px-4 py-2 text-[14px] font-semibold text-ink-muted active:scale-[0.98] disabled:opacity-60"
          >
            {t(L.stabilityNotNow)}
          </button>
        </div>
      </div>
    );
  }

  if (showGood) {
    const extraStr = formatINR(pattern.extraEarnedPaise);
    const keepStr = canKeep ? formatINR(pattern.suggestedKeepPaise) : "";
    const repayStr = canPayDebt ? formatINR(debtSuggestion!.amountPaise) : "";
    const creditorName = debtSuggestion?.creditorName ?? "";

    const promptText =
      canKeep && canPayDebt
        ? t(L.stabilityGoodKeepAndDebtPrompt)
            .replace("{extra}", extraStr)
            .replace("{keep}", keepStr)
            .replace("{repay}", repayStr)
            .replace("{name}", creditorName)
        : canKeep
          ? t(L.stabilityGoodPrompt)
              .replace("{extra}", extraStr)
              .replace("{keep}", keepStr)
          : t(L.stabilityGoodDebtOnlyPrompt)
              .replace("{extra}", extraStr)
              .replace("{repay}", repayStr)
              .replace("{name}", creditorName);

    return (
      <div
        data-testid="stability-card"
        data-state="good"
        className="rounded-[22px] bg-brand-50 border-[1.5px] border-brand-200 px-4 py-3.5 space-y-3"
      >
        <p className="text-[14px] font-semibold text-ink leading-snug">{promptText}</p>
        {errorMsg ? <p className="text-[12px] text-terra-700">{errorMsg}</p> : null}

        {confirmDebt && canPayDebt ? (
          <div className="rounded-xl bg-surface border border-brand-200 p-3 space-y-2.5">
            <p className="text-[13px] font-medium text-ink leading-snug">
              {t(L.stabilityConfirmDebtTitle)
                .replace("{amount}", repayStr)
                .replace("{name}", creditorName)}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleRecordDebt}
                className="flex-1 min-h-[44px] rounded-xl bg-brand-700 px-4 py-2 text-[14px] font-bold text-white active:scale-[0.98] disabled:opacity-60"
              >
                {t(L.stabilityRecordBtn)}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDebt(false)}
                className="min-h-[44px] rounded-xl border border-line bg-surface px-4 py-2 text-[14px] font-semibold text-ink-muted active:scale-[0.98] disabled:opacity-60"
              >
                {t(L.stabilityCancelBtn)}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {canKeep ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleKeep}
                className="flex-1 min-w-[120px] min-h-[44px] rounded-xl bg-brand-700 px-3.5 py-2 text-[13.5px] font-bold text-white active:scale-[0.98] disabled:opacity-60"
              >
                {t(L.stabilityKeepBtn).replace("{amount}", keepStr)}
              </button>
            ) : null}
            {canPayDebt ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDebt(true)}
                className="flex-1 min-w-[140px] min-h-[44px] rounded-xl bg-haldi-500 px-3.5 py-2 text-[13.5px] font-bold text-[#3B2A06] active:scale-[0.98] disabled:opacity-60"
              >
                {t(L.stabilityPaidDebtBtn)
                  .replace("{amount}", repayStr)
                  .replace("{name}", creditorName)}
              </button>
            ) : null}
            <button
              type="button"
              disabled={saving}
              onClick={() => dismiss(goodKey)}
              className="min-h-[44px] rounded-xl border border-line bg-surface px-3.5 py-2 text-[13.5px] font-semibold text-ink-muted active:scale-[0.98] disabled:opacity-60"
            >
              {t(L.stabilityNotNow)}
            </button>
          </div>
        )}
      </div>
    );
  }

  if (pattern.status === "learning") {
    return (
      <div
        data-testid="stability-card"
        data-state="learning"
        className="rounded-[22px] bg-surface border border-line/70 px-4 py-3 text-[13px] text-ink-muted"
      >
        {t(L.stabilityLearning)}
      </div>
    );
  }

  if (potBalancePaise > 0 || debtProgress.owedNowPaise > 0) {
    const amtStr = formatINR(potBalancePaise);
    const pct =
      pattern.targetPaise > 0
        ? Math.min(100, Math.round((potBalancePaise / pattern.targetPaise) * 100))
        : Math.min(100, Math.round((pattern.coverDays / 7) * 100));

    // Goal in days of costs: 7 while learning, 7–21 once the real swing is learned (Phase 4).
    const dailyCostPaise = Math.round(pattern.weeklyEssentialsPaise / 7);
    const goalDays =
      dailyCostPaise > 0 && pattern.targetPaise > 0 ? Math.ceil(pattern.targetPaise / dailyCostPaise) : 7;
    const swingLine =
      pattern.swing.status === "ready" && pattern.swing.swingLevel !== "steady"
        ? t(L.stabilitySwing)
            .replace("{normal}", formatINR(pattern.swing.normalWeekPaise))
            .replace("{slow}", formatINR(pattern.swing.slowWeekPaise))
        : null;

    let debtLine: string | null = null;
    if (debtProgress.netChangePaise > 0) {
      debtLine = t(L.stabilityDebtDown).replace(
        "{amount}",
        formatINR(debtProgress.netChangePaise)
      );
    } else if (debtProgress.netChangePaise < 0) {
      debtLine = t(L.stabilityDebtUp)
        .replace("{net}", formatINR(Math.abs(debtProgress.netChangePaise)))
        .replace("{borrowed}", formatINR(debtProgress.borrowedPaise))
        .replace("{repaid}", formatINR(debtProgress.repaidPaise));
    }

    const extraDebtBadge =
      debtProgress.owedNowPaise === 0
        ? t(L.stabilityOweNobody)
        : debtProgress.borrowedPaise === 0
          ? t(L.stabilityNoNewBorrowing)
          : null;

    return (
      <div
        data-testid="stability-card"
        data-state="progress"
        className="rounded-[22px] bg-surface border border-line/70 px-4 py-3 space-y-2"
      >
        {potBalancePaise > 0 ? (
          <>
            <div className="text-[13.5px] font-semibold text-ink">
              {t(L.stabilityProgress)
                .replace("{amount}", amtStr)
                .replace("{goalDays}", String(goalDays))
                .replace("{days}", String(Math.min(goalDays, pattern.coverDays)))}
            </div>
            <div className="h-2 w-full rounded-full bg-brand-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-brand-600 transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
          </>
        ) : null}
        {swingLine ? (
          <div data-testid="stability-swing" className="text-[12.5px] text-ink-muted">{swingLine}</div>
        ) : null}
        {debtLine ? (
          <div className="text-[13px] font-semibold text-ink-muted">{debtLine}</div>
        ) : null}
        {extraDebtBadge ? (
          <div className="text-[12.5px] font-medium text-brand-700">{extraDebtBadge}</div>
        ) : null}
      </div>
    );
  }

  return null;
}
