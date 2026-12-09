import { useState } from "react";
import { formatINR } from "../lib/money";
import { addWishContribution, createWishGoal, withdrawFromWishGoal } from "../services/wish";
import type { WeekPatternResult } from "../stability/weekPattern";
import type { ISODate, Paise, WishGoal } from "../types/contracts";
import { L } from "../ui/labels";

interface StabilityCardProps {
  userId: string;
  todayISO: ISODate;
  pattern: WeekPatternResult;
  leanWeekGoal: WishGoal | null;
  potBalancePaise: Paise;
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
  todayISO,
  pattern,
  leanWeekGoal,
  potBalancePaise,
  onUpdated,
}: StabilityCardProps) {
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [, setDismissTick] = useState(0);

  const leanKey = dismissKey(userId, todayISO, "lean");
  const goodKey = dismissKey(userId, todayISO, "good");

  const showLean = pattern.leanWeek && pattern.suggestedUsePaise > 0 && !isDismissed(leanKey);
  const showGood = !showLean && pattern.goodWeek && pattern.suggestedKeepPaise > 0 && !isDismissed(goodKey);

  const dismiss = (key: string) => {
    try {
      localStorage.setItem(key, "1");
    } catch {
      // Ignore storage errors in restricted contexts
    }
    setDismissTick((t) => t + 1);
  };

  const handleKeep = async () => {
    if (saving || pattern.suggestedKeepPaise <= 0) return;
    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      let goalId = leanWeekGoal?.id;
      if (!goalId) {
        const targetPaise = Math.max(pattern.targetPaise, pattern.suggestedKeepPaise, 10000);
        const created = await createWishGoal({
          title: L.slowWeekPotTitle.en,
          targetAmountPaise: targetPaise,
          category: "lean_week",
          targetDate: null,
        });
        goalId = created.id;
      }
      await addWishContribution(goalId, {
        amountPaise: pattern.suggestedKeepPaise,
        notes: "Kept from good week",
      });
      const amtStr = formatINR(pattern.suggestedKeepPaise);
      setFeedback(L.stabilityKeptDone.en.replace("{amount}", amtStr));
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
      await withdrawFromWishGoal(leanWeekGoal.id, pattern.suggestedUsePaise, "Used in short week");
      const amtStr = formatINR(pattern.suggestedUsePaise);
      setFeedback(L.stabilityUsedDone.en.replace("{amount}", amtStr));
      await onUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not update right now.");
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

  if (pattern.status === "learning") {
    return (
      <div
        data-testid="stability-card"
        data-state="learning"
        className="rounded-[22px] bg-surface border border-line/70 px-4 py-3 text-[13px] text-ink-muted"
      >
        {L.stabilityLearning.en}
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
          {L.stabilityLeanPrompt.en.replace("{amount}", amtStr)}
        </p>
        {errorMsg ? <p className="text-[12px] text-terra-700">{errorMsg}</p> : null}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={handleUse}
            className="flex-1 min-h-[44px] rounded-xl bg-brand-700 px-4 py-2 text-[14px] font-bold text-white active:scale-[0.98] disabled:opacity-60"
          >
            {L.stabilityUseBtn.en.replace("{amount}", amtStr)}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => dismiss(leanKey)}
            className="min-h-[44px] rounded-xl border border-line bg-surface px-4 py-2 text-[14px] font-semibold text-ink-muted active:scale-[0.98] disabled:opacity-60"
          >
            {L.stabilityNotNow.en}
          </button>
        </div>
      </div>
    );
  }

  if (showGood) {
    const extraStr = formatINR(pattern.extraEarnedPaise);
    const keepStr = formatINR(pattern.suggestedKeepPaise);
    return (
      <div
        data-testid="stability-card"
        data-state="good"
        className="rounded-[22px] bg-brand-50 border-[1.5px] border-brand-200 px-4 py-3.5 space-y-3"
      >
        <p className="text-[14px] font-semibold text-ink leading-snug">
          {L.stabilityGoodPrompt.en
            .replace("{extra}", extraStr)
            .replace("{keep}", keepStr)}
        </p>
        {errorMsg ? <p className="text-[12px] text-terra-700">{errorMsg}</p> : null}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={handleKeep}
            className="flex-1 min-h-[44px] rounded-xl bg-brand-700 px-4 py-2 text-[14px] font-bold text-white active:scale-[0.98] disabled:opacity-60"
          >
            {L.stabilityKeepBtn.en.replace("{amount}", keepStr)}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => dismiss(goodKey)}
            className="min-h-[44px] rounded-xl border border-line bg-surface px-4 py-2 text-[14px] font-semibold text-ink-muted active:scale-[0.98] disabled:opacity-60"
          >
            {L.stabilityNotNow.en}
          </button>
        </div>
      </div>
    );
  }

  if (potBalancePaise > 0) {
    const amtStr = formatINR(potBalancePaise);
    const pct =
      pattern.targetPaise > 0
        ? Math.min(100, Math.round((potBalancePaise / pattern.targetPaise) * 100))
        : Math.min(100, Math.round((pattern.coverDays / 7) * 100));
    return (
      <div
        data-testid="stability-card"
        data-state="progress"
        className="rounded-[22px] bg-surface border border-line/70 px-4 py-3 space-y-2"
      >
        <div className="text-[13.5px] font-semibold text-ink">
          {L.stabilityProgress.en
            .replace("{amount}", amtStr)
            .replace("{days}", String(Math.min(7, pattern.coverDays)))}
        </div>
        <div className="h-2 w-full rounded-full bg-brand-100 overflow-hidden">
          <div
            className="h-full rounded-full bg-brand-600 transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  }

  return null;
}
