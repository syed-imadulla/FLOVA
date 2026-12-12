// Insights — week/month money in and out, days money lasts, where money went, gullak.
// Every number here is computed by the engine or summed in integer paise; nothing is AI-estimated.
import { addDailyCostAsk, missingDailyCostFromInputs } from "../app/dailyCost";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { categoryLabel } from "../app/categories";
import { useFinancialIntelligence } from "../app/useFinancialIntelligence";
import { UpcomingExpensesCard } from "../components/UpcomingExpensesCard";
import { useActivity } from "../app/useActivity";
import { todayLocalISO } from "../data/dates";
import { formatINR } from "../lib/money";
import { buildWeekChart, shiftISODate } from "../app/weekChartModel";
import { useProfile } from "../profile/useProfile";
import { useWish } from "../wish/useWish";
import { ListenButton } from "../ui/flova";
import { L } from "../ui/labels";
import { Screen, cx } from "../ui/kit";
import { IconArrowDown, IconArrowUp, IconCalendar, IconClock, IconHome, IconWish, IconReceipt } from "../ui/icons";

function categoryIcon(cat: string) {
  const k = cat.toLowerCase();
  if (k.includes("rent") || k.includes("housing")) return <IconHome size={20} />;
  if (k.includes("fuel") || k.includes("petrol") || k.includes("transport") || k.includes("vehicle")) return <IconClock size={20} />;
  if (k.includes("bill") || k.includes("phone") || k.includes("utility")) return <IconCalendar size={20} />;
  return <IconReceipt size={20} />;
}

function RangeSwitch({ range, setRange }: { range: "week" | "month"; setRange: (r: "week" | "month") => void }) {
  return (
    <div className="flex bg-white border-[1.5px] border-line rounded-full p-1 shrink-0">
      {(["week", "month"] as const).map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => setRange(r)}
          aria-pressed={range === r}
          className={cx(
            "min-h-[36px] rounded-full px-3.5 text-[14px] font-semibold transition-colors",
            range === r ? "bg-brand-700 text-white" : "text-ink-muted"
          )}
        >
          {r === "week" ? "Week" : "Month"}
        </button>
      ))}
    </div>
  );
}

function InsightsOverview({ range }: { range: "week" | "month" }) {
  const { data: intel } = useFinancialIntelligence({ horizonDays: 7 });
  const { profile } = useProfile();
  const { wish } = useWish();
  const today = intel?.todayISO ?? todayLocalISO();
  const from = shiftISODate(today, -27);
  const { items } = useActivity({ from, to: today, includeExpectedPayouts: false });

  const chart = useMemo(() => buildWeekChart(items ?? [], today, range), [items, today, range]);
  const maxVal = useMemo(() => {
    let m = 0;
    for (const b of chart.bars) {
      if (b.inPaise > m) m = b.inPaise;
      if (b.outPaise > m) m = b.outPaise;
    }
    return m || 1;
  }, [chart.bars]);

  const runwayDays = intel?.runway?.runwayDays ?? null;
  const missing = intel?.runway?.missingInputs ?? [];
  const needsBalance = !intel?.runway || missing.some((m) => m.startsWith("Balance"));
  const userLang = profile?.preferred_language ?? "auto";
  const topMax = chart.topCategories[0]?.paise || 1;
  const wishPct = wish && wish.targetPaise > 0
    ? Math.min(100, Math.floor((wish.savedPaise * 100) / wish.targetPaise))
    : 0;

  return (
    <div className="space-y-3.5">
      {/* Hero: kept this week/month, with earned and spent */}
      <div className="rounded-[24px] bg-brand-700 text-white p-4 shadow-pill">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-white/90">
              {chart.keptPaise >= 0 ? (range === "week" ? "Kept this week" : "Kept this month") : "Spent more than earned"}
            </div>
          </div>
          <ListenButton text={chart.sentence} lang={userLang} label="Listen" className="bg-white/15 text-white border-white/20" />
        </div>
        <div className="font-display tabular-nums text-[42px] font-extrabold leading-[1.05] mt-1">
          {chart.keptPaise < 0 ? "−" : ""}{formatINR(Math.abs(chart.keptPaise))}
        </div>
        <div className="grid grid-cols-2 gap-2.5 mt-3">
          <div className="rounded-[16px] px-3 py-2" style={{ backgroundColor: "rgba(255,255,255,0.12)" }}>
            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-white/90"><IconArrowDown size={15} strokeWidth={2.6} />Earned</div>
            <div className="font-display tabular-nums text-[20px] font-bold leading-tight whitespace-nowrap">{formatINR(chart.earnedPaise)}</div>
          </div>
          <div className="rounded-[16px] px-3 py-2" style={{ backgroundColor: "rgba(255,255,255,0.12)" }}>
            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-white/90"><IconArrowUp size={15} strokeWidth={2.6} />Spent</div>
            <div className="font-display tabular-nums text-[20px] font-bold leading-tight whitespace-nowrap text-haldi-200">{formatINR(chart.spentPaise)}</div>
          </div>
        </div>
      </div>

      {/* Money in and out bar chart */}
      <div className="bg-white border-[1.5px] border-line rounded-[22px] p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-[18px] font-bold text-ink">Money in and out</h2>
        </div>
        <div className="flex gap-3.5 text-[13px] text-ink-muted mt-0.5 mb-2.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-[3px] bg-brand-700" />
            Earned
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-[3px] bg-terra-400" />
            Spent
          </span>
        </div>

        <div
          role="img"
          aria-label={chart.sentence}
          className={cx(
            "grid gap-1 items-end h-[150px] border-b-[1.5px] border-line",
            chart.bars.length === 7 ? "grid-cols-7" : "grid-cols-4"
          )}
        >
          {chart.bars.map((b, i) => {
            const inH = b.inPaise > 0 ? Math.max(4, Math.round((b.inPaise * 118) / maxVal)) : 0;
            const outH = b.outPaise > 0 ? Math.max(4, Math.round((b.outPaise * 118) / maxVal)) : 0;
            return (
              <div key={b.key} className="flex flex-col items-center justify-end h-[150px]">
                {i === chart.bestIndex ? (
                  <span className="font-display tabular-nums text-[11px] font-bold text-brand-800 mb-0.5 truncate max-w-full">
                    {formatINR(b.inPaise)}
                  </span>
                ) : null}
                <div className="flex items-end gap-[3px]">
                  <div className="w-[13px] rounded-t-[5px] bg-brand-700" style={{ height: `${inH}px` }} />
                  <div className="w-[13px] rounded-t-[5px] bg-terra-400" style={{ height: `${outH}px` }} />
                </div>
              </div>
            );
          })}
        </div>

        <div
          className={cx(
            "grid gap-1 mt-1.5",
            chart.bars.length === 7 ? "grid-cols-7" : "grid-cols-4"
          )}
        >
          {chart.bars.map((b) => (
            <span
              key={b.key}
              className={cx(
                "text-center text-[13px]",
                b.isToday ? "font-bold text-brand-800" : "text-ink-muted"
              )}
            >
              {b.label}
            </span>
          ))}
        </div>

        <div className="mt-3 bg-brand-50 rounded-[14px] px-3 py-2.5 text-[14px] text-brand-800 leading-snug">
          {chart.sentence}
        </div>
      </div>

      {/* How long will money last? battery */}
      <div className="bg-white border-[1.5px] border-line rounded-[22px] p-4">
        <h2 className="font-display text-[18px] font-bold text-ink">{L.moneyLasts.en}</h2>
        {runwayDays === null ? (
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-[14px] text-ink-muted">
              {needsBalance
                ? "Say how much cash you have to see this"
                : addDailyCostAsk(missingDailyCostFromInputs(intel?.missingInputs)) ?? "Tell FLOVA your daily spending to see this"}
            </span>
            <Link
              to={needsBalance ? "/voice" : "/profile"}
              className="inline-flex min-h-[44px] items-center rounded-full bg-haldi-500 px-4 text-[14px] font-bold text-[#3B2A06] shrink-0"
            >
              {needsBalance ? "Speak" : "Set it"}
            </Link>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 mt-3">
              <div
                role="img"
                aria-label={`Money lasts ${runwayDays} of 7 days`}
                className="flex-1 grid grid-cols-7 gap-1 border-2 border-ink rounded-[10px] p-1"
              >
                {Array.from({ length: 7 }, (_, i) => {
                  const filled = Math.min(7, runwayDays);
                  const isFilled = i < filled;
                  const isLastWarning = isFilled && runwayDays < 7 && i === filled - 1;
                  return (
                    <div
                      key={i}
                      className={cx(
                        "h-[34px] rounded-[5px]",
                        isLastWarning ? "bg-haldi-500" : isFilled ? "bg-brand-700" : "bg-[#F1EADC]"
                      )}
                    />
                  );
                })}
              </div>
              <div className="flex flex-col items-center shrink-0">
                <span className="font-display tabular-nums text-[38px] font-extrabold leading-none text-ink">
                  {runwayDays}
                </span>
                <span className="text-[13px] text-ink-muted">{runwayDays === 1 ? "day" : "days"}</span>
              </div>
            </div>
            <p className="text-[14px] text-ink-muted mt-2.5 leading-snug">
              Based on your confirmed cash, daily spending and upcoming bills.
            </p>
          </>
        )}
      </div>

      {/* Upcoming payments and whether confirmed cash covers them */}
      {intel?.upcomingExpenses && intel.upcomingExpenses.items.length > 0 ? (
        <UpcomingExpensesCard assessment={intel.upcomingExpenses} />
      ) : null}

      {/* Where money went */}
      <div className="bg-white border-[1.5px] border-line rounded-[22px] p-4">
        <h2 className="font-display text-[18px] font-bold text-ink">Where money went</h2>
        {chart.topCategories.length === 0 ? (
          <p className="text-[14px] text-ink-muted mt-2">No spending recorded in this period.</p>
        ) : (
          <div className="flex flex-col gap-3 mt-3">
            {chart.topCategories.map((c) => {
              const pct = Math.max(4, Math.floor((c.paise * 100) / topMax));
              return (
                <div key={c.category} className="flex items-center gap-2.5">
                  <span className="w-10 h-10 shrink-0 rounded-xl bg-terra-50 text-terra-800 flex items-center justify-center">
                    {categoryIcon(c.category)}
                  </span>
                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <div className="flex justify-between text-[15px]">
                      <span className="font-semibold text-ink truncate">{categoryLabel(c.category)}</span>
                      <span className="font-display tabular-nums font-bold text-ink">{formatINR(c.paise)}</span>
                    </div>
                    <div className="h-2.5 rounded-full bg-[#F6EFE2] overflow-hidden">
                      <div className="h-full rounded-full bg-terra-400" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Gullak progress */}
      {wish ? (
        <Link
          to="/wish"
          className="bg-white border-[1.5px] border-line rounded-[22px] p-4 flex items-center gap-3.5"
        >
          <span className="w-14 h-14 shrink-0 rounded-[18px] bg-haldi-100 text-haldi-900 flex items-center justify-center">
            <IconWish size={28} />
          </span>
          <div className="flex flex-col gap-1 min-w-0 flex-1">
            <span className="font-display text-[18px] font-bold text-ink truncate">{wish.name}</span>
            <div className="h-2.5 rounded-full bg-[#F6EFE2] overflow-hidden" role="img" aria-label={`${wishPct} percent saved`}>
              <div className="h-full rounded-full bg-haldi-500" style={{ width: `${Math.max(3, wishPct)}%` }} />
            </div>
            <span className="text-[15px] text-ink">
              <b className="font-display tabular-nums">{formatINR(wish.savedPaise)}</b>{" "}
              <span className="text-ink-muted">of {formatINR(wish.targetPaise)}</span>
            </span>
            {wish.contributionPaise > 0 ? (
              <span className="text-[14px] font-semibold text-brand-800">
                Keep {formatINR(wish.contributionPaise)} {wish.cadence === "weekly" ? "a week" : "a month"}
              </span>
            ) : null}
          </div>
        </Link>
      ) : null}
    </div>
  );
}

export function InsightsScreen() {
  const [range, setRange] = useState<"week" | "month">("week");
  return (
    <Screen title="Insights" subtitle="Your money, week by week" right={<RangeSwitch range={range} setRange={setRange} />}>
      <InsightsOverview range={range} />
    </Screen>
  );
}
