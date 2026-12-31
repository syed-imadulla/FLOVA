import type { SettlementPaymentMode } from "../types/contracts";
import { cx } from "../ui/kit";

const MODES: Array<{ value: SettlementPaymentMode; label: string }> = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank", label: "Bank" },
];

/** "How did the money move?" Cash moves cash; UPI and bank move the bank balance. */
export function PaymentModeChoice({
  value,
  onChange,
  label = "How?",
  invalid,
}: {
  value: SettlementPaymentMode | null;
  onChange: (m: SettlementPaymentMode) => void;
  label?: string;
  invalid?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="space-y-1.5">
      <p className="text-[13px] font-semibold text-ink">{label}</p>
      <div className="grid grid-cols-3 gap-2">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={value === m.value}
            onClick={() => onChange(m.value)}
            className={cx(
              "h-12 rounded-xl border-2 font-display text-[16px] font-bold transition-colors",
              value === m.value
                ? "border-brand-700 bg-brand-700 text-white"
                : invalid
                  ? "border-terra-300 bg-white text-ink"
                  : "border-line bg-white text-ink"
            )}
          >
            {m.label}
          </button>
        ))}
      </div>
    </div>
  );
}
