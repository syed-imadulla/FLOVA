// =====================================================================
// FLOVA 2.0 | Phase 10.3: Compact Upcoming Expenses Card
// Renders Phase 10.2 UpcomingExpenseAssessment directly without any
// independent math, duplicate alerts, or DB mutations.
// =====================================================================

import { useState } from "react";
import { Link } from "react-router-dom";
import type {
  CoverageStatus,
  UpcomingExpenseAssessment,
  UpcomingExpenseItem,
} from "../app/upcomingExpenseIntelligence";
import { formatINR } from "../lib/money";
import { Card, Notice, cx, formatDay } from "../ui/kit";
import { IconChevronRight } from "../ui/icons";

export interface UpcomingExpensesCardProps {
  assessment: UpcomingExpenseAssessment | null;
}

const COVERAGE_BADGE: Record<CoverageStatus, { label: string; tone: string }> = {
  covered: { label: "Covered (7d)", tone: "bg-brand-50 text-brand-700" },
  partially_covered: { label: "Partially covered", tone: "bg-haldi-50 text-haldi-800" },
  not_covered: { label: "Not covered", tone: "bg-terra-50 text-terra-700" },
  insufficient_data: { label: "Needs check-in", tone: "bg-[#F5EEE0] text-ink-soft" },
};

function windowLabel(item: UpcomingExpenseItem): string {
  switch (item.window) {
    case "overdue":
      return item.daysDelta !== null ? `${Math.abs(item.daysDelta)}d overdue` : "Overdue";
    case "due_today":
      return "Due today";
    case "due_within_3_days":
    case "due_within_7_days":
    case "due_within_30_days":
    case "later":
      return item.dueDate ? `Due ${formatDay(item.dueDate)}` : "Scheduled";
    default:
      return "Date not set";
  }
}

function coverageSentence(assessment: UpcomingExpenseAssessment): string {
  const c7 = assessment.coverage.within7Days;
  switch (c7.status) {
    case "covered":
      return "Your confirmed cash can cover this week's recorded payments.";
    case "partially_covered":
      return `You're short by ${formatINR(c7.shortfallPaise)} for the obligations due this week.`;
    case "not_covered":
      return `You're short by ${formatINR(c7.shortfallPaise)} for the obligations due this week.`;
    default:
      return "Complete a balance check-in to check whether your cash covers upcoming payments.";
  }
}

export function UpcomingExpensesCard({ assessment }: UpcomingExpensesCardProps) {
  const [expanded, setExpanded] = useState(false);

  if (!assessment) return null;

  const { items, totals, coverage, conflicts, missingInputs } = assessment;
  const badge = COVERAGE_BADGE[coverage.within7Days.status];
  const immediateCount =
    assessment.windows.overdue.length +
    assessment.windows.due_today.length +
    assessment.windows.due_within_3_days.length;

  const visibleItems = expanded ? items : items.slice(0, 3);

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-ink">Upcoming payments</h3>
          <p className="text-[12px] text-ink-muted">
            {items.length === 0
              ? "No recorded upcoming obligations"
              : `${items.length} recorded${immediateCount > 0 ? ` · ${immediateCount} needing attention soon` : ""}`}
          </p>
        </div>
        <span className={cx("shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-semibold", badge.tone)}>
          {badge.label}
        </span>
      </div>

      {missingInputs.length > 0 && coverage.within7Days.status === "insufficient_data" ? (
        <Notice tone="info">
          <p>{coverageSentence(assessment)}</p>
          <p className="mt-0.5 text-[11.5px]">Missing: {missingInputs.join(", ")}</p>
        </Notice>
      ) : items.length === 0 ? (
        <p className="text-[12.5px] text-ink-soft">
          No upcoming bills, loan instalments, or shared contributions are recorded right now.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#FAFBF9] border border-line px-3 py-2.5 text-xs">
            <div>
              <p className="text-ink-muted">Due in 7 days (incl. overdue)</p>
              <p className="mt-0.5 text-[14px] font-bold tabular-nums text-ink">
                {formatINR(coverage.within7Days.requiredPaise)}
              </p>
            </div>
            <div>
              <p className="text-ink-muted">Due in 30 days</p>
              <p className="mt-0.5 text-[14px] font-bold tabular-nums text-ink">
                {formatINR(coverage.within30Days.requiredPaise)}
              </p>
            </div>
          </div>

          <p className="text-[12px] text-ink-soft leading-4">
            {coverageSentence(assessment)}
            {totals.overduePaise > 0 ? ` (${formatINR(totals.overduePaise)} overdue)` : ""}
          </p>

          {conflicts.length > 0 ? (
            <Notice tone="warn" title={conflicts[0].title}>
              {conflicts[0].description}
            </Notice>
          ) : null}

          <div className="divide-y divide-line rounded-xl border border-line bg-white">
            {visibleItems.map((it) => {
              const isOverdue = it.window === "overdue";
              const isToday = it.window === "due_today";
              return (
                <div key={`${it.source}-${it.id}`} className="px-3 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-ink truncate">{it.title}</p>
                    <p
                      className={cx(
                        "text-[11.5px]",
                        isOverdue
                          ? "text-terra-700 font-semibold"
                          : isToday
                            ? "text-haldi-800 font-semibold"
                            : "text-ink-muted"
                      )}
                    >
                      {windowLabel(it)}
                    </p>
                  </div>
                  <span className="text-[13.5px] font-bold tabular-nums text-ink shrink-0">
                    {it.amountPaise !== null ? formatINR(it.amountPaise) : "Amount needed"}
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}

      <div className="flex items-center justify-between gap-2 pt-0.5">
        {items.length > 3 ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="min-h-[44px] -my-2 inline-flex items-center text-[12px] font-semibold text-brand-700"
          >
            {expanded ? "Show less" : `Show all (${items.length})`}
          </button>
        ) : (
          <span />
        )}
        <Link
          to="/commitments"
          className="min-h-[44px] -my-2 inline-flex items-center gap-0.5 text-[12px] font-semibold text-brand-700"
        >
          Manage bills <IconChevronRight size={14} />
        </Link>
      </div>
    </Card>
  );
}
