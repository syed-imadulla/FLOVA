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
  /** Why money is kept for slow days ahead (null when none). */
  slowDaysLine: string | null;
  /** One line per later bill: what it is, when, and the daily share kept. */
  billLines: string[];
  /** When the money does not cover what is kept (null when it does). */
  shortLine: string | null;
  /** Today's limit against what was spent today (null before any spending today). */
  todayLine: string | null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-15" → "15 Dec". */
function dayMonth(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1] ?? ""}`.trim();
}

export function buildSpendExplanation(params: {
  breakdown: SafeToSpendBreakdown;
  dailyAllowancePaise: Paise | null;
  /** Usual daily spending (learned, or the person's own number); null when unknown. */
  usualDailyPaise: Paise | null;
  usualFrom: "learned" | "stated" | null;
}): SpendExplanation {
  const b = params.breakdown;
  const today = b.today ?? null;
  const spentToday = today !== null && today.spentPaise > 0;
  const rows: SpendExplanationRow[] = [
    {
      label: spentToday ? "You had today, before spending (cash + bank, yours)" : "You have now (cash + bank, yours)",
      amountPaise: b.confirmedCashPaise,
      kind: "start",
    },
  ];
  if (b.billsPaise > 0) rows.push({ label: "Kept for bills due before money comes", amountPaise: b.billsPaise, kind: "minus" });
  const billShareTotal = b.billSharePaise ?? 0;
  if (billShareTotal > 0) rows.push({ label: "Kept for bills due later (filling up daily)", amountPaise: billShareTotal, kind: "minus" });
  if (b.debtKeptPaise > 0) {
    // One row per person you owe; anything else owed (group splits) in one row.
    let listed = 0;
    for (const d of b.debtLines ?? []) {
      const who = d.name ? `Kept for ${d.name}` : "Kept for money you owe";
      const when =
        d.perDayPaise && d.owedPaise && d.dueDate
          ? ` (${formatINR(d.owedPaise)} due ${dayMonth(d.dueDate)}, daily share)`
          : d.dueDate
            ? ` (due ${dayMonth(d.dueDate)})`
            : " (no date)";
      rows.push({ label: `${who}${when}`, amountPaise: d.keptPaise, kind: "minus" });
      listed += d.keptPaise;
    }
    const rest = b.debtKeptPaise - listed;
    if (rest > 0) rows.push({ label: listed > 0 ? "Kept for other money you owe" : "Kept for money you owe", amountPaise: rest, kind: "minus" });
  }
  const goals = b.goalSavedPaise + b.goalDaysPaise;
  if (goals > 0) rows.push({ label: "Kept for your goals", amountPaise: goals, kind: "minus" });
  if (b.bufferPaise > 0) rows.push({ label: "Your safety money", amountPaise: b.bufferPaise, kind: "minus" });
  if (b.slowDaysPaise > 0) rows.push({ label: "Kept for slow days coming up", amountPaise: b.slowDaysPaise, kind: "minus" });
  rows.push({ label: "Left to spend", amountPaise: b.leftToSpendPaise, kind: "total" });

  const days = b.planningDays;
  const dayWord = days === 1 ? "day" : "days";
  // The per-day figure is today's limit (before today's spending), when there is one.
  const dayLimit = today !== null ? today.limitPaise : params.dailyAllowancePaise;
  const perDay = dayLimit !== null ? formatINR(dayLimit) : null;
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

  const shared = (b.debtLines ?? []).filter((d) => d.perDayPaise && d.owedPaise && d.dueDate);
  const debtLaterLine =
    shared.length > 0
      ? shared
          .map(
            (d) =>
              `${d.name ? `${d.name} ` : ""}${formatINR(d.owedPaise!)} is due ${dayMonth(d.dueDate!)}, so ${formatINR(d.perDayPaise!)} a day is kept for it.`
          )
          .join(" ")
      : b.debtNotDueYetPaise > 0
        ? `You also owe ${formatINR(b.debtNotDueYetPaise)} that is not due yet, so it is not kept aside today.`
        : null;

  let usualLine: string | null = null;
  const usual = params.usualDailyPaise;
  if (usual !== null && usual > 0 && dayLimit !== null) {
    const source = params.usualFrom === "learned" ? "From your entries, you usually spend" : "You said you spend";
    if (dayLimit >= usual) {
      usualLine = `${source} about ${formatINR(usual)} a day. You are covered until money comes.`;
    } else {
      const lastsDays = Math.floor(b.leftToSpendPaise / usual);
      usualLine =
        `${source} about ${formatINR(usual)} a day. At that pace this money lasts ` +
        `${lastsDays} ${lastsDays === 1 ? "day" : "days"}, so spend less or plan for the gap.`;
    }
  }
  const slowDaysLine = b.slowDaysPaise > 0 ? slowDaysSentence(b.slowDayReasons, b.slowDaysPaise) : null;
  const billLines = (b.billShares ?? []).map((x) =>
    x.startDate
      ? `${x.title} ${formatINR(x.amountPaise)} is due ${dayMonth(x.dueDate)}. Since ${dayMonth(x.startDate)}, ${formatINR(x.perDayPaise)} a day goes into it, so ${formatINR(x.keptPaise)} of it is kept now.`
      : `${x.title} ${formatINR(x.amountPaise)} is due ${dayMonth(x.dueDate)}, so ${formatINR(x.perDayPaise)} a day is kept for it.`
  );
  const short = b.shortfallPaise ?? 0;
  const shortLine =
    short > 0
      ? `Your money does not cover all of this yet: ${formatINR(short)} more is needed. Nothing is left to spend until it is covered.`
      : null;
  let todayLine: string | null = null;
  if (today !== null && spentToday) {
    todayLine =
      today.overPaise > 0
        ? `Today's limit was ${formatINR(today.limitPaise)}. You spent ${formatINR(today.spentPaise)}, ${formatINR(today.overPaise)} more than that. ` +
          `It comes out of the coming days, so tomorrow will be about ${formatINR(today.tomorrowLessPaise)} lower.`
        : `Today's limit is ${formatINR(today.limitPaise)}. You spent ${formatINR(today.spentPaise)}, so ${formatINR(today.leftPaise)} is left for today.`;
  }
  return { rows, daysLine, debtLaterLine, usualLine, slowDaysLine, billLines, shortLine, todayLine };
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** "Monday and Tuesday are usually slow for you, so ₹140 is kept for them." */
export function slowDaysSentence(reasons: string[], keptPaise: Paise): string {
  const what = reasons.length > 0 ? joinWords(reasons.slice(0, 3)) : "Some days ahead";
  const verb = reasons.length > 1 ? "are" : "is";
  const sentence = `${what} ${verb} usually slow for you, so ${formatINR(keptPaise)} is kept for them.`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}
