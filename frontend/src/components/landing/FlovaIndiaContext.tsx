import React from "react";
import { MaskReveal, Reveal, useCountUp } from "./motion";

interface MetricItem {
  target: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  label: string;
  subtext: string;
  source: string;
}

const METRICS: MetricItem[] = [
  {
    target: 12.5,
    decimals: 1,
    suffix: "M+",
    label: "Irregular & Independent Workers",
    subtext: "Mechanics, plumbers, drivers, freelancers, vendors & delivery across India",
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
    subtext: "Zero banking data scraping; private client-side security",
    source: "FLOVA Core Privacy Principle",
  },
];

const ROW_1 = [
  { label: "Mechanics & Auto Repair", platforms: "Two-wheeler · Car · Garage" },
  { label: "Plumbers & Electricians", platforms: "Home visits · Urban Company" },
  { label: "Cab & Auto Drivers", platforms: "Uber · Ola · Rapido" },
  { label: "Food & Quick Delivery", platforms: "Zomato · Swiggy · Zepto" },
];

const ROW_2 = [
  { label: "Freelancers & Tech", platforms: "Design · Code · Consulting" },
  { label: "Kirana & Local Vendors", platforms: "Daily cash · UPI stalls" },
  { label: "Carpenters & Trades", platforms: "Site work · Daily wages" },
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
        className="flova-card-motion h-full bg-[#FAF7F2] rounded-2xl p-6 sm:p-8 border border-[#E5E2DC] shadow-xs hover:shadow-md hover:border-[#0F5C4C]/30 text-center flex flex-col justify-between"
      >
        <div>
          <div className="text-4xl sm:text-5xl font-black text-[#0F5C4C] font-mono tabular-nums tracking-tight mb-2">
            {formatted}
          </div>
          <div className="text-base font-bold text-[#16181D] mb-1">
            {item.label}
          </div>
          <div className="text-xs text-[#5A635B]">
            {item.subtext}
          </div>
        </div>
        <div className="mt-4 pt-3 border-t border-[#E5E2DC] text-[11px] text-[#7A7468] font-medium">
          Source: {item.source}
        </div>
      </div>
    </Reveal>
  );
};

export const FlovaIndiaContext: React.FC = () => {
  return (
    <section id="reality" className="relative bg-white border-b border-[#E5E2DC] min-h-[100svh] flex flex-col justify-between pb-16 sm:pb-20">
      {/* Vela-style S-curve SVG notch transitioning from the sage How-It-Works band */}
      <div className="w-full bg-[#EEF4EC] relative overflow-hidden">
        <svg
          viewBox="0 0 1440 44"
          preserveAspectRatio="none"
          className="block w-full h-8 sm:h-11 text-white"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M0 44 H1062 C1092 44 1098 38 1116 24 C1138 7 1146 1 1178 1 H1440 V44 Z"
          />
        </svg>
        <span className="hidden lg:block absolute right-8 bottom-1.5 text-[11px] font-medium text-[#5D6B66]">
          ↓ Real Indian context
        </span>
      </div>

      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-10 sm:pt-12">
        <Reveal className="text-center max-w-3xl mx-auto mb-10">
          <span className="text-xs font-bold text-[#0F5C4C] block mb-2">
            The Indian reality
          </span>
          <MaskReveal
            lines={["Designed for India's", "Unpredictable Weekly Earnings"]}
            className="text-3xl sm:text-4xl font-black text-[#16181D] tracking-tight"
          />
          <p className="mt-3 text-base text-[#4A524C]">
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
              className="mx-1.5 px-4 py-2.5 rounded-xl bg-[#FAF7F2] border border-[#E5E2DC] flex items-center gap-2 text-xs text-[#16181D] shrink-0"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#0F5C4C]" aria-hidden="true" />
              <span className="font-bold">{p.label}</span>
              <span className="text-[#7A7468]">({p.platforms})</span>
            </div>
          ))}
        </div>
        <div className="flova-marquee-right gap-3">
          {[...ROW_2, ...ROW_2].map((p, i) => (
            <div
              key={`${p.label}-${i}`}
              className="mx-1.5 px-4 py-2.5 rounded-xl bg-[#EEF4EC] border border-[#DDE7DA] flex items-center gap-2 text-xs text-[#16181D] shrink-0"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#0F5C4C]" aria-hidden="true" />
              <span className="font-bold">{p.label}</span>
              <span className="text-[#5D6B66]">({p.platforms})</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
