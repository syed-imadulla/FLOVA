import React from "react";
import { Reveal, useCountUp } from "./motion";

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
    label: "Gig & Platform Delivery Workers",
    subtext: "Actively delivering across Tier 1, 2, and 3 Indian cities",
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

const WORK_PROFILES = [
  { label: "Food Delivery", platforms: "Zomato · Swiggy · Zepto" },
  { label: "Cab / Auto Driver", platforms: "Uber · Ola · Rapido" },
  { label: "Field & Home Tech", platforms: "Urban Company · Local Pros" },
  { label: "Freelancer & Tech", platforms: "Upwork · Design · Code" },
  { label: "Small Shop & Vendor", platforms: "Kirana · Stalls · Markets" },
  { label: "Daily Wage & Trades", platforms: "Construction · Craft Trades" },
  { label: "Seasonal & Agro", platforms: "Harvest · Regional Trade" },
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
        className="flova-card-motion h-full bg-white rounded-2xl p-6 sm:p-8 border border-[#E5E2DC] shadow-xs hover:shadow-md hover:border-[#0F5C4C]/30 text-center flex flex-col justify-between"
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
        <div className="mt-4 pt-3 border-t border-[#F0ECE1] text-[11px] text-[#7A7468] font-medium">
          Source: {item.source}
        </div>
      </div>
    </Reveal>
  );
};

export const FlovaIndiaContext: React.FC = () => {
  return (
    <section className="relative bg-[#FAF7F2] border-b border-[#E5E2DC] pb-16 sm:pb-20">
      {/* Vela-style S-curve SVG notch transitioning from the sage band */}
      <div className="w-full bg-[#EEF4EC] relative overflow-hidden">
        <svg
          viewBox="0 0 1440 44"
          preserveAspectRatio="none"
          className="block w-full h-8 sm:h-11 text-[#FAF7F2]"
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

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16">
        <Reveal className="text-center max-w-3xl mx-auto mb-12">
          <span className="text-xs font-bold text-[#0F5C4C] block mb-2">
            The Indian reality
          </span>
          <h2 className="text-3xl sm:text-4xl font-black text-[#16181D] tracking-tight">
            Designed for India&apos;s Unpredictable Weekly Earnings
          </h2>
          <p className="mt-3 text-base text-[#4A524C]">
            When payouts vary weekly and platform incentives shift daily, a conventional monthly budget is useless. FLOVA is purpose-built for the reality of Indian gig work.
          </p>
        </Reveal>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
          {METRICS.map((m, idx) => (
            <MetricCard key={m.label} item={m} delayMs={idx * 80} />
          ))}
        </div>

        <Reveal delayMs={140} className="p-4 rounded-xl bg-white/80 border border-[#E5E2DC] text-center max-w-3xl mx-auto mb-10">
          <p className="text-xs text-[#4A524C] leading-relaxed">
            <strong className="text-[#16181D]">Research transparency:</strong> Metrics above cite published economic studies (NITI Aayog 2022, IDInsight 2024, Economic Survey 2025-26). App previews demonstrate illustrative profiles.
          </p>
        </Reveal>

        <Reveal delayMs={180} className="text-center">
          <span className="text-xs font-bold text-[#7A7468] block mb-4">
            Adaptive profiles supported
          </span>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {WORK_PROFILES.map((p) => (
              <div
                key={p.label}
                className="flova-card-motion px-4 py-2.5 rounded-xl bg-white border border-[#E5E2DC] shadow-xs hover:border-[#0F5C4C]/30 flex items-center gap-2 text-xs text-[#16181D]"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#0F5C4C] shrink-0" aria-hidden="true" />
                <span className="font-bold">{p.label}</span>
                <span className="text-[#7A7468] hidden sm:inline">({p.platforms})</span>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
};
