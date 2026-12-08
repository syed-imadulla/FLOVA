// =====================================================================
// FLOVA 2.0 | Phase 9.4: Reusable Money Allocation Card
// Purely presentational/interactive view over MoneyAllocationResult.
// Never performs independent financial math or database writes.
// =====================================================================

import { useState } from "react";
import type { AllocationBucketKey, MoneyAllocationResult } from "../app/moneyAllocation";
import { formatINR, toPaise } from "../lib/money";
import type { Paise } from "../types/contracts";
import { Button, Card, MoneyInput, Notice, cx } from "../ui/kit";

export interface MoneyAllocationCardProps {
  allocation: MoneyAllocationResult | null;
  title?: string;
  compact?: boolean;
  onOverrideChange?: (bucket: AllocationBucketKey, amountPaise: Paise) => void;
  onResetOverrides?: () => void;
}

const CONFIDENCE_LABEL: Record<MoneyAllocationResult["confidence"], string> = {
  high: "High confidence",
  moderate: "Moderate confidence",
  low: "Limited data",
};

export function MoneyAllocationCard({
  allocation,
  title = "Money allocation plan",
  compact = false,
  onOverrideChange,
  onResetOverrides,
}: MoneyAllocationCardProps) {
  const [expanded, setExpanded] = useState(!compact);
  const [editingBucket, setEditingBucket] = useState<AllocationBucketKey | null>(null);
  const [overrideRupees, setOverrideRupees] = useState("");

  if (!allocation) return null;

  if (allocation.status !== "allocated") {
    const tone =
      allocation.status === "pending_payout_blocked" ? "warn" : "info";
    return (
      <Notice tone={tone} title={title}>
        <p>{allocation.summary}</p>
        {allocation.missingInputs.length > 0 ? (
          <p className="mt-1 text-[11.5px]">
            Missing: {allocation.missingInputs.join(", ")}
          </p>
        ) : null}
      </Notice>
    );
  }

  const hasOverrides = allocation.orderedBuckets.some((b) => b.isOverridden);
  const sourceBadge = allocation.isProjection
    ? "Projection (not yet cash)"
    : "Confirmed cash plan";

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-ink">{title}</h3>
          <p className="text-[12px] text-ink-muted">
            {formatINR(allocation.allocatablePaise)} across {allocation.horizonDays} days ·{" "}
            {CONFIDENCE_LABEL[allocation.confidence]}
          </p>
        </div>
        <span
          className={cx(
            "shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-semibold",
            allocation.isProjection
              ? "bg-haldi-50 text-haldi-800"
              : "bg-brand-50 text-brand-700"
          )}
        >
          {sourceBadge}
        </span>
      </div>

      {allocation.warnings.length > 0 ? (
        <div className="space-y-1.5">
          {allocation.warnings.map((w, idx) => (
            <Notice
              key={idx}
              tone={w.startsWith("Warning:") ? "danger" : "warn"}
            >
              {w}
            </Notice>
          ))}
        </div>
      ) : null}

      <div className="divide-y divide-line rounded-xl border border-line bg-[#FAFBF9]">
        {allocation.orderedBuckets.map((b) => {
          const isZero = b.amountPaise === 0;
          const isEditing = editingBucket === b.key;
          return (
            <div key={b.key} className="px-3 py-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-ink">
                  {b.label}
                  {b.isOverridden ? (
                    <span className="ml-1.5 text-[11px] font-medium text-brand-700">
                      (edited)
                    </span>
                  ) : null}
                </span>
                <div className="flex items-center gap-2">
                  <span
                    className={cx(
                      "text-[14px] font-bold tabular-nums",
                      isZero ? "text-ink-muted" : "text-ink"
                    )}
                  >
                    {formatINR(b.amountPaise)}
                  </span>
                  {onOverrideChange && expanded ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (isEditing) {
                          setEditingBucket(null);
                          setOverrideRupees("");
                        } else {
                          setEditingBucket(b.key);
                          setOverrideRupees(String(Math.round(b.amountPaise / 100)));
                        }
                      }}
                      className="min-h-[44px] -my-2 inline-flex items-center text-[11.5px] font-semibold text-brand-700 px-2 rounded hover:bg-brand-50"
                    >
                      {isEditing ? "Close" : "Try"}
                    </button>
                  ) : null}
                </div>
              </div>

              {expanded ? (
                <p className="text-[11.5px] text-ink-soft leading-4">
                  {b.explanation}
                </p>
              ) : null}

              {isEditing && onOverrideChange ? (
                <div className="pt-1.5 flex items-center gap-2">
                  <div className="flex-1">
                    <MoneyInput
                      value={overrideRupees}
                      onChange={setOverrideRupees}
                      placeholder="Amount in ₹"
                      aria-label={`Hypothetical ${b.label} amount`}
                    />
                  </div>
                  <Button
                    className="px-3 min-h-[40px] text-xs"
                    onClick={() => {
                      const num = Number(overrideRupees);
                      if (Number.isFinite(num) && num >= 0) {
                        onOverrideChange(b.key, toPaise(num));
                        setEditingBucket(null);
                      }
                    }}
                  >
                    Apply
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {allocation.optionalWishSuggestion ? (
        <p className="text-[12px] text-brand-800 bg-brand-50/70 rounded-xl px-3 py-2">
          {allocation.optionalWishSuggestion.note}
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <p className="text-[11px] text-ink-muted">
          Suggestion only — no money is moved automatically.
        </p>
        <div className="flex items-center gap-2 shrink-0">
          {hasOverrides && onResetOverrides ? (
            <button
              type="button"
              onClick={onResetOverrides}
              className="min-h-[44px] -my-2 inline-flex items-center px-1 text-[12px] font-semibold text-ink-soft hover:text-ink"
            >
              Reset
            </button>
          ) : null}
          {compact ? (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="min-h-[44px] -my-2 inline-flex items-center px-1 text-[12px] font-semibold text-brand-700"
            >
              {expanded ? "Hide why" : "Why these amounts?"}
            </button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
