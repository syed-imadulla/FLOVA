import React, { useRef } from "react";
import { MaskReveal, Reveal, useCountUp, useSettledAtTop } from "./motion";

interface MetricItem {
  target: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  label: string;
  subtext: string;
  source: string;
  /** FLOVA's own promise, not a study: shown without the "Source:" prefix. */
  selfCited?: boolean;
}

const METRICS: MetricItem[] = [
  {
    target: 12.5,
    decimals: 1,
    suffix: "M+",
    label: "Irregular & Independent Workers",
    subtext: "Mechanics, plumbers, electricians, tailors, vendors, freelancers & drivers across India",
    source: "NITI Aayog (2022) Booming Gig Economy Study",
  },
  {
    target: 34,
    decimals: 0,
    suffix: "%",
    label: "Average Income Volatility",
    subtext: "Week-to-week fluctuation in take-home gig payouts",
    source: "IDInsight 2024 Gig Worker Financial Study",
  },
  {
    target: 0,
    decimals: 0,
    prefix: "₹",
    label: "Bank Passwords or UPI PINs",
    subtext: "We never read your bank data. Your financial details stay strictly on your phone.",
    source: "Guaranteed by FLOVA's privacy-first architecture",
    selfCited: true,
  },
];

const ROW_1 = [
  { label: "Mechanics & Auto Repair", platforms: "Two-wheeler · Car · Garage" },
  { label: "Plumbers & Electricians", platforms: "Home visits · Urban Company" },
  { label: "Tailors & Beauty", platforms: "Boutique · Mehendi · Salon" },
  { label: "Carpenters & Painters", platforms: "Site work · Daily wages" },
];

const ROW_2 = [
  { label: "Freelancers & Tech", platforms: "Design · Code · Consulting" },
  { label: "Kirana & Local Vendors", platforms: "Daily cash · UPI stalls" },
  { label: "Drivers & Delivery", platforms: "Cab · Auto · Delivery apps" },
  { label: "Seasonal & Agro", platforms: "Harvest · Regional trade" },
];

const MetricCard: React.FC<{ item: MetricItem; delayMs: number }> = ({ item, delayMs }) => {
  const { ref, value } = useCountUp(item.target, 850);
  const formatted =
    item.target === 0
      ? `${item.prefix ?? ""}0`
      : `${item.prefix ?? ""}${item.decimals ? value.toFixed(item.decimals) : Math.round(value)}${item.suffix ?? ""}`;

  return (
    <Reveal delayMs={delayMs} className="h-full">
      <div
        ref={ref}
        className="flova-card-motion h-full bg-[#FBF6EC] rounded-2xl p-6 sm:p-8 border border-[#EADFCB] shadow-xs hover:shadow-md hover:border-[#0B5D4F]/30 text-center flex flex-col justify-between"
      >
        <div>
          <div className="text-4xl sm:text-5xl font-black text-[#0B5D4F] font-mono tabular-nums tracking-tight mb-2">
            {formatted}
          </div>
          <div className="text-base font-bold text-[#1F1A14] mb-1">
            {item.label}
          </div>
          <div className="text-xs text-[#5E554A]">
            {item.subtext}
          </div>
        </div>
        <div className="mt-4 pt-3 border-t border-[#EADFCB] text-[11px] text-[#766C5E] font-medium">
          {item.selfCited ? item.source : `Source: ${item.source}`}
        </div>
      </div>
    </Reveal>
  );
};

export const FlovaIndiaContext: React.FC = () => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const settled = useSettledAtTop(wrapRef);

  return (
    <div ref={wrapRef} id="reality" className="relative z-[13] lg:h-[235svh] lg:-mb-[100svh]">
      <section
        className={`lg:sticky lg:top-0 min-h-[100svh] flex flex-col justify-center bg-white py-16 sm:py-20 shadow-[0_-20px_50px_rgba(31,26,20,0.08)] transition-[border-radius] duration-200 ${
          settled ? "rounded-t-none" : "rounded-t-2xl sm:rounded-t-3xl"
        }`}
      >
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 my-auto">
        <Reveal className="text-center max-w-3xl mx-auto mb-10">
          <span className="text-xs font-bold text-[#0B5D4F] block mb-2">
            The Indian reality
          </span>
          <MaskReveal
            lines={["Designed for India's", "Unpredictable Weekly Earnings"]}
            className="text-3xl sm:text-4xl font-black text-[#1F1A14] tracking-tight"
          />
          <p className="mt-3 text-base text-[#3D352B]">
            When payouts vary weekly and platform incentives shift daily, a conventional monthly budget is useless. FLOVA is purpose-built for Indian gig work.
          </p>
        </Reveal>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-10">
          {METRICS.map((m, idx) => (
            <MetricCard key={m.label} item={m} delayMs={idx * 80} />
          ))}
        </div>
      </div>

      {/* PhonePe-style dual-row horizontal pill marquee */}
      <div className="w-full overflow-hidden flova-marquee-wrap space-y-3 py-2" aria-label="Adaptive work profiles supported">
        <div className="flova-marquee-left gap-3">
          {[...ROW_1, ...ROW_1].map((p, i) => (
            <div
              key={`${p.label}-${i}`}
              className="mx-1.5 px-4 py-2.5 rounded-xl bg-[#FBF6EC] flex items-center gap-2 text-xs text-[#1F1A14] shrink-0"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#0B5D4F]" aria-hidden="true" />
              <span className="font-bold">{p.label}</span>
              <span className="text-[#766C5E]">({p.platforms})</span>
            </div>
          ))}
        </div>
        <div className="flova-marquee-right gap-3">
          {[...ROW_2, ...ROW_2].map((p, i) => (
            <div
              key={`${p.label}-${i}`}
              className="mx-1.5 px-4 py-2.5 rounded-xl bg-[#E3F1EC] flex items-center gap-2 text-xs text-[#1F1A14] shrink-0"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#0B5D4F]" aria-hidden="true" />
              <span className="font-bold">{p.label}</span>
              <span className="text-[#5E554A]">({p.platforms})</span>
            </div>
          ))}
        </div>
      </div>
      </section>
    </div>
  );
};
