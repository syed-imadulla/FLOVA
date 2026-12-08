import type React from "react";
import { categoryLabel } from "./categories";
import { formatINR } from "../lib/money";
import type { ActivityItem } from "../types/contracts";
import { MoneyAmount } from "../ui/flova";
import { cx } from "../ui/kit";
import { IconArrowDown, IconArrowUp, IconClock, IconWallet } from "../ui/icons";

const INFLOW_LABELS: Record<string, string> = {
  family_support: "Family support",
  pocket_money: "Pocket money",
  gift: "Gift",
  donation: "Donation",
};

const PAYMENT_LABELS: Record<string, string> = {
  cash: "Cash",
  bank: "Bank",
  upi: "UPI",
};

function RowShell({
  icon,
  iconBoxClass,
  title,
  subtitle,
  right,
  onClick,
}: {
  icon: React.ReactNode;
  iconBoxClass: string;
  title: string;
  subtitle: string;
  right?: React.ReactNode;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span className={cx("w-11 h-11 shrink-0 rounded-[14px] flex items-center justify-center", iconBoxClass)}>
        {icon}
      </span>
      <div className="flex-1 min-w-0 flex flex-col">
        <span className="text-[16px] font-semibold text-ink leading-snug truncate">{title}</span>
        {subtitle ? <span className="text-[13px] text-ink-muted leading-snug truncate">{subtitle}</span> : null}
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-full min-h-[52px] px-3.5 py-3 flex items-center gap-3 text-left transition-colors hover:bg-canvas/60 active:bg-canvas"
      >
        {content}
      </button>
    );
  }
  return (
    <div className="w-full min-h-[52px] px-3.5 py-3 flex items-center gap-3 text-left">
      {content}
    </div>
  );
}

/** One activity entry, rendered identically on Home and Activity. */
export function ActivityRow({ item, onClick }: { item: ActivityItem; onClick?: () => void }) {
  if (item.kind === "checkin") {
    return (
      <RowShell
        icon={<IconWallet size={20} />}
        iconBoxClass="bg-[#F5EEE0] text-ink-muted"
        title="Balance check-in"
        subtitle={
          item.snapshot
            ? `Cash ${formatINR(item.snapshot.cashPaise)} · Bank ${formatINR(item.snapshot.bankPaise)}`
            : "Balance recorded"
        }
        right={
          item.snapshot ? (
            <span className="font-display tabular-nums text-[17px] font-bold text-ink-muted">
              {formatINR(item.snapshot.totalPersonalPaise)}
            </span>
          ) : undefined
        }
        onClick={onClick}
      />
    );
  }

  if (item.kind === "expected_payout") {
    return (
      <RowShell
        icon={<IconClock size={20} />}
        iconBoxClass="bg-haldi-50 text-haldi-900"
        title={item.title || "Expected payout"}
        subtitle={`Expected${item.expectedDate ? " " + item.expectedDate : ""} · not counted yet`}
        right={
          item.amountPaise !== undefined ? (
            <span className="font-display tabular-nums text-[17px] font-bold text-ink-muted">
              {formatINR(item.amountPaise)}
            </span>
          ) : undefined
        }
        onClick={onClick}
      />
    );
  }

  const income = item.type === "income";
  const notMine = item.ownership === "not_mine";
  const txType = item.type === "income" || item.type === "expense" ? item.type : undefined;
  const sub = [
    categoryLabel(item.category, txType),
    notMine ? "Not your money" : item.expenseType ? (item.expenseType === "work" ? "Work" : "Living") : null,
    income && item.inflowCategory && INFLOW_LABELS[item.inflowCategory] ? INFLOW_LABELS[item.inflowCategory] : null,
    item.paymentMethod && PAYMENT_LABELS[item.paymentMethod] ? PAYMENT_LABELS[item.paymentMethod] : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <RowShell
      icon={income ? <IconArrowDown size={22} /> : <IconArrowUp size={22} />}
      iconBoxClass={
        notMine
          ? "bg-indigo-50 text-indigo-700"
          : income
            ? "bg-brand-50 text-brand-800"
            : "bg-terra-50 text-terra-800"
      }
      title={!item.title || item.title === item.category ? categoryLabel(item.category, txType) : item.title}
      subtitle={sub}
      right={
        item.amountPaise !== undefined ? (
          notMine ? (
            <span className="font-display tabular-nums text-[18px] font-extrabold text-indigo-700">
              {formatINR(item.amountPaise)}
            </span>
          ) : (
            <MoneyAmount paise={item.amountPaise} direction={income ? "in" : "out"} size="md" />
          )
        ) : undefined
      }
      onClick={onClick}
    />
  );
}
