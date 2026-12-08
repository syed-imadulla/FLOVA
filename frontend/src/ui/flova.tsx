import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { formatINR } from "../lib/money";
import { createTtsController } from "../services/tts";
import type { Paise } from "../types/contracts";
import { IconArrowDown, IconArrowUp, IconStop } from "./icons";
import { cx } from "./kit";
import type { BiText } from "./labels";

export type FlovaTone = "green" | "haldi" | "terra" | "indigo";

const TONE_BOX: Record<FlovaTone, string> = {
  green: "bg-brand-50 text-brand-800",
  haldi: "bg-haldi-50 text-haldi-900",
  terra: "bg-terra-50 text-terra-800",
  indigo: "bg-indigo-50 text-indigo-700",
};

export function BiLabel({ label, className }: { label: BiText; className?: string }) {
  return (
    <div className={cx("flex flex-col", className)}>
      <span>{label.en}</span>
    </div>
  );
}

const AMOUNT_SIZE: Record<"sm" | "md" | "lg" | "xl" | "2xl", string> = {
  sm: "text-base",
  md: "text-lg",
  lg: "text-[22px]",
  xl: "text-[32px]",
  "2xl": "text-[44px]",
};

export function MoneyAmount({
  paise,
  direction,
  size = "md",
  className,
}: {
  paise: Paise;
  direction?: "in" | "out";
  size?: "sm" | "md" | "lg" | "xl" | "2xl";
  className?: string;
}) {
  const formatted =
    direction === "in"
      ? `+${formatINR(Math.abs(paise))}`
      : direction === "out"
        ? `−${formatINR(Math.abs(paise))}`
        : formatINR(paise);

  const color =
    direction === "in"
      ? "text-brand-800"
      : direction === "out"
        ? "text-terra-600"
        : "text-ink";

  return (
    <span className={cx("inline-flex items-center gap-1 font-display tabular-nums font-extrabold", AMOUNT_SIZE[size], color, className)}>
      {direction === "in" ? <IconArrowDown size={16} strokeWidth={2.6} /> : null}
      {direction === "out" ? <IconArrowUp size={16} strokeWidth={2.6} /> : null}
      <span>{formatted}</span>
    </span>
  );
}

export function ListenButton({
  text,
  lang = "auto",
  label = "Listen",
  className,
}: {
  text: string;
  lang?: string;
  label?: string;
  className?: string;
}) {
  const ctrlRef = useRef<ReturnType<typeof createTtsController> | null>(null);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    return () => {
      ctrlRef.current?.cleanup();
    };
  }, []);

  const toggle = async () => {
    if (!ctrlRef.current) {
      ctrlRef.current = createTtsController();
    }
    if (speaking) {
      ctrlRef.current.stop();
      setSpeaking(false);
      return;
    }
    setSpeaking(true);
    try {
      await ctrlRef.current.speak(text, lang);
    } finally {
      setSpeaking(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      aria-label={label}
      className={cx(
        "w-11 h-11 rounded-full bg-haldi-50 text-haldi-900 flex items-center justify-center shrink-0 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700",
        className
      )}
    >
      {speaking ? (
        <IconStop size={20} />
      ) : (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 10v4h4l5 4V6L8 10H4z" />
          <path d="M16 9a4 4 0 0 1 0 6" />
          <path d="M18.5 6.5a8 8 0 0 1 0 11" />
        </svg>
      )}
    </button>
  );
}

export function BigTile({
  to,
  icon,
  tone,
  title,
  value,
  sub,
  badge,
  badgeTone = "terra",
  rightSlot,
}: {
  to: string;
  icon: React.ReactNode;
  tone: FlovaTone;
  title: string;
  local?: string;
  value?: React.ReactNode;
  sub?: React.ReactNode;
  badge?: string;
  badgeTone?: "terra" | "green" | "haldi";
  rightSlot?: React.ReactNode;
}) {
  const badgeClasses =
    badgeTone === "terra"
      ? "bg-terra-600 text-white"
      : badgeTone === "haldi"
        ? "bg-haldi-500 text-ink"
        : "bg-brand-700 text-white";

  return (
    <Link
      to={to}
      className="relative bg-white border-[1.5px] border-line rounded-[22px] p-3 min-h-[112px] flex flex-col gap-1.5 transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700"
    >
      {badge ? (
        <span className={cx("absolute top-3 right-3 text-[12px] font-semibold rounded-full px-2.5 py-0.5 leading-tight", badgeClasses)}>
          {badge}
        </span>
      ) : rightSlot ? (
        <div className="absolute top-3 right-3">{rightSlot}</div>
      ) : null}

      <span className={cx("w-10 h-10 rounded-xl flex items-center justify-center shrink-0", TONE_BOX[tone])}>
        {icon}
      </span>

      <span className="font-display text-[18px] font-bold leading-tight text-ink">
        {title}
      </span>

      {value || sub ? (
        <span className="text-[14px] text-ink-muted leading-snug">
          {value}
          {value && sub ? " " : null}
          {sub}
        </span>
      ) : null}
    </Link>
  );
}

export function IconTile({
  to,
  icon,
  tone,
  name,
  badge,
}: {
  to: string;
  icon: React.ReactNode;
  tone: FlovaTone;
  name: string;
  local?: string;
  badge?: string | number;
}) {
  return (
    <Link
      to={to}
      className="relative aspect-square bg-white border-[1.5px] border-line rounded-[20px] px-1.5 py-2 flex flex-col items-center justify-center gap-2 text-center transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700"
    >
      <span className={cx("w-[46px] h-[46px] rounded-[15px] flex items-center justify-center shrink-0", TONE_BOX[tone])}>
        {icon}
      </span>
      <span className="text-[15px] font-semibold leading-tight text-ink">{name}</span>
      {badge !== undefined && badge !== "" && badge !== 0 ? (
        <span className="absolute top-2 right-2 min-w-[22px] h-[22px] rounded-full bg-terra-600 text-white text-[12px] font-bold flex items-center justify-center px-1.5">
          {badge}
        </span>
      ) : null}
    </Link>
  );
}
