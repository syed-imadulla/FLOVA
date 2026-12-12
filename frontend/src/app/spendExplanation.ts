// FLOVA | "How is this worked out?" for the spend number. Pure: turns the engine's breakdown
// into plain lines. Every number comes from the deterministic engine; nothing is calculated here
// except one division to compare with the person's usual daily spending.
import type { SafeToSpendBreakdown } from "../engine/safeToSpend";
import { formatINR } from "../lib/money";
import type { Paise } from "../types/contracts";

export interface SpendExplanationRow {
  label: string;
  amountPaise: Paise;
  /** "start" = what you have, "minus" = kept aside, "total" = left to spend. */
  kind: "start" | "minus" | "total";
}

export interface SpendExplanation {
  rows: SpendExplanationRow[];
  /** How the days were chosen, and the per-day result. */
  daysLine: string;
  /** Owed later but not kept aside today (null when nothing). */
  debtLaterLine: string | null;
  /** Compared with what the person usually spends (null when not known). */
  usualLine: string | null;
}

export function buildSpendExplanation(params: {
  breakdown: SafeToSpendBreakdown;
  dailyAllowancePaise: Paise | null;
  /** Usual daily spending (learned, or the person's own number); null when unknown. */
  usualDailyPaise: Paise | null;
  usualFrom: "learned" | "stated" | null;
}): SpendExplanation {
  const b = params.breakdown;
  const rows: SpendExplanationRow[] = [{ label: "You have now (cash + bank, yours)", amountPaise: b.confirmedCashPaise, kind: "start" }];
  if (b.billsPaise > 0) rows.push({ label: "Kept for bills due before money comes", amountPaise: b.billsPaise, kind: "minus" });
  if (b.debtKeptPaise > 0) rows.push({ label: "Kept for money you owe that is due soon", amountPaise: b.debtKeptPaise, kind: "minus" });
  const goals = b.goalSavedPaise + b.goalDaysPaise;
  if (goals > 0) rows.push({ label: "Kept for your goals", amountPaise: goals, kind: "minus" });
  if (b.bufferPaise > 0) rows.push({ label: "Your safety money", amountPaise: b.bufferPaise, kind: "minus" });
  rows.push({ label: "Left to spend", amountPaise: b.leftToSpendPaise, kind: "total" });

  const days = b.planningDays;
  const dayWord = days === 1 ? "day" : "days";
  const perDay = params.dailyAllowancePaise !== null ? formatINR(params.dailyAllowancePaise) : null;
  let daysLine: string;
  if (b.horizonSource === "payout") {
    daysLine = `Your next payout is in ${days} ${dayWord}.`;
  } else if (b.horizonSource === "rhythm") {
    daysLine =
      b.rhythmSource === "history"
        ? `From your entries, money usually comes again in about ${days} ${dayWord}.`
        : `You said how you get paid, so FLOVA plans for ${days} ${dayWord} until money comes.`;
  } else {
    daysLine = b.usedMonthPace
      ? "FLOVA doesn't know yet when money comes next, so it spreads this over the rest of the month."
      : `FLOVA doesn't know yet when money comes next, so it plans for ${days} ${dayWord}.`;
  }
  if (perDay) daysLine += ` That is ${perDay} a day.`;
  daysLine += " Money you expect is not counted until it arrives.";

  const debtLaterLine =
    b.debtNotDueYetPaise > 0
      ? `You also owe ${formatINR(b.debtNotDueYetPaise)} that is not due yet, so it is not kept aside today.`
      : null;

  let usualLine: string | null = null;
  const usual = params.usualDailyPaise;
  if (usual !== null && usual > 0 && params.dailyAllowancePaise !== null) {
    const source = params.usualFrom === "learned" ? "From your entries, you usually spend" : "You said you spend";
    if (params.dailyAllowancePaise >= usual) {
      usualLine = `${source} about ${formatINR(usual)} a day. You are covered until money comes.`;
    } else {
      const lastsDays = Math.floor(b.leftToSpendPaise / usual);
      usualLine =
        `${source} about ${formatINR(usual)} a day. At that pace this money lasts ` +
        `${lastsDays} ${lastsDays === 1 ? "day" : "days"}, so spend less or plan for the gap.`;
    }
  }
  return { rows, daysLine, debtLaterLine, usualLine };
}
