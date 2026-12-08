// Pure week/month chart model for InsightsScreen. Integer paise only, no React, no I/O.
import type { ActivityItem, ISODate, Paise } from "../types/contracts";

export interface ChartBar {
  key: string;
  label: string;
  inPaise: Paise;
  outPaise: Paise;
  isToday: boolean;
}

export interface WeekChartModel {
  bars: ChartBar[];
  earnedPaise: Paise;
  spentPaise: Paise;
  keptPaise: Paise;
  bestIndex: number | null;
  zeroDays: string[];
  sentence: string;
  topCategories: { category: string; paise: Paise }[];
}

const WEEKDAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"] as const;
const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

function parseISODate(iso: ISODate): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function shiftISODate(iso: ISODate, deltaDays: number): ISODate {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + deltaDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isPersonalTransaction(it: ActivityItem): boolean {
  if (it.ownership === "not_mine") return false;
  if (it.kind === "checkin" || it.kind === "expected_payout") return false;
  return it.type === "income" || it.type === "expense";
}

/** Earned income only: family support, gifts and other non-earned inflows are not "earned". Null category = legacy earned. */
export function isEarnedIncome(it: ActivityItem): boolean {
  return it.type === "income" && (it.inflowCategory ?? "earned") === "earned";
}

export function buildWeekChart(
  items: ActivityItem[],
  today: ISODate,
  range: "week" | "month"
): WeekChartModel {
  const bars: ChartBar[] = [];
  const barIndexByDate = new Map<ISODate, number>();

  if (range === "week") {
    for (let offset = -6; offset <= 0; offset += 1) {
      const date = shiftISODate(today, offset);
      const dayOfWeek = parseISODate(date).getDay();
      barIndexByDate.set(date, bars.length);
      bars.push({
        key: date,
        label: WEEKDAY_LETTERS[dayOfWeek],
        inPaise: 0,
        outPaise: 0,
        isToday: date === today,
      });
    }
  } else {
    for (let w = 0; w < 4; w += 1) {
      const startOffset = -27 + w * 7;
      const startDate = shiftISODate(today, startOffset);
      for (let d = 0; d < 7; d += 1) {
        barIndexByDate.set(shiftISODate(today, startOffset + d), w);
      }
      bars.push({
        key: startDate,
        label: `W${w + 1}`,
        inPaise: 0,
        outPaise: 0,
        isToday: w === 3,
      });
    }
  }

  const categoryTotals = new Map<string, Paise>();

  for (const it of items) {
    if (!isPersonalTransaction(it)) continue;
    const idx = barIndexByDate.get(it.date);
    if (idx === undefined) continue;
    const amt = typeof it.amountPaise === "number" && Number.isSafeInteger(it.amountPaise) ? it.amountPaise : 0;
    if (it.type === "income") {
      if (isEarnedIncome(it)) bars[idx].inPaise += amt;
    } else if (it.type === "expense") {
      bars[idx].outPaise += amt;
      const cat = it.category || "other";
      categoryTotals.set(cat, (categoryTotals.get(cat) ?? 0) + amt);
    }
  }

  let earnedPaise = 0;
  let spentPaise = 0;
  let bestIndex: number | null = null;
  let bestIn = 0;

  for (let i = 0; i < bars.length; i += 1) {
    earnedPaise += bars[i].inPaise;
    spentPaise += bars[i].outPaise;
    if (bars[i].inPaise > bestIn) {
      bestIn = bars[i].inPaise;
      bestIndex = i;
    }
  }

  const keptPaise = earnedPaise - spentPaise;
  const zeroBars = range === "week" ? bars.filter((b) => b.inPaise === 0) : [];
  const zeroDays = zeroBars.map((b) => b.label);

  let sentence: string;
  if (bestIndex === null) {
    sentence = range === "week" ? "No money in yet this week." : "No money in yet this month.";
  } else if (range === "week") {
    const bestDayName = WEEKDAY_NAMES[parseISODate(bars[bestIndex].key).getDay()];
    if (zeroBars.length === 1) {
      const zeroDayName = WEEKDAY_NAMES[parseISODate(zeroBars[0].key).getDay()];
      sentence = `${bestDayName} was your best day. ${zeroDayName} you earned nothing.`;
    } else if (zeroBars.length > 1) {
      sentence = `${bestDayName} was your best day. You earned nothing on ${zeroBars.length} days.`;
    } else {
      sentence = `${bestDayName} was your best day.`;
    }
  } else {
    sentence = `${bars[bestIndex].label} was your best week.`;
  }

  const topCategories = [...categoryTotals.entries()]
    .map(([category, paise]) => ({ category, paise }))
    .sort((a, b) => b.paise - a.paise)
    .slice(0, 4);

  return {
    bars,
    earnedPaise,
    spentPaise,
    keptPaise,
    bestIndex,
    zeroDays,
    sentence,
    topCategories,
  };
}
