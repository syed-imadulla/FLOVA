import React from "react";
import { MaskReveal, Reveal } from "./motion";

const PILLARS = [
  {
    id: "confirmed-cash",
    badge: "01",
    tag: "True Liquidity",
    title: "Confirmed Cash Only",
    description:
      "Only verified pocket cash and settled bank balances count toward your runway. FLOVA never inflates your budget with unearned promises.",
    detail: "Wallet + bank check-ins stay grounded in real rupees.",
    accent: "bg-emerald-50 border-emerald-200 text-[#0F5C4C]",
    icon: (
      <svg className="w-6 h-6 text-[#0F5C4C]" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
      </svg>
    ),
  },
  {
    id: "cod-ringfence",
    badge: "02",
    tag: "Custodial Isolation",
    title: "COD & Platform Ringfencing",
    description:
      "Cash collected from delivery customers belongs to the platform or vendor. FLOVA isolates COD money so you never spend company cash by mistake.",
    detail: "Marked not_mine in both memory and Postgres.",
    accent: "bg-amber-50 border-amber-200 text-amber-900",
    icon: (
      <svg className="w-6 h-6 text-amber-800" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
      </svg>
    ),
  },
  {
    id: "pending-payouts",
    badge: "03",
    tag: "Zero Double-Counting",
    title: "Pending vs. Settled Payouts",
    description:
      "Scheduled, estimated, or unearned weekly payouts stay separated until the moment they actually settle into your bank account.",
    detail: "Expected inflows never fake today's spendable balance.",
    accent: "bg-indigo-50 border-indigo-200 text-indigo-900",
    icon: (
      <svg className="w-6 h-6 text-indigo-700" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
      </svg>
    ),
  },
  {
    id: "shortfall-alerts",
    badge: "04",
    tag: "Deterministic Runway",
    title: "Early Shortfall Warnings",
    description:
      "Mathematical alerts 3 to 5 days before your bike EMI, room rent, or phone recharge is due, giving you time to plan shifts or adjust spending.",
    detail: "Integer paise math across 30 days—never AI guesses.",
    accent: "bg-rose-50 border-rose-200 text-rose-900",
    icon: (
      <svg className="w-6 h-6 text-rose-700" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
      </svg>
    ),
  },
];

export const FlovaPillars: React.FC = () => {
  return (
    <section id="features" className="bg-[#0F5C4C] text-white py-20 sm:py-28">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal className="text-center max-w-3xl mx-auto mb-16">
          <span className="text-xs font-bold text-emerald-200 block mb-2">
            The FLOVA difference
          </span>
          <MaskReveal
            lines={["Financial Guardrails", "Built for the Real World"]}
            className="text-3xl sm:text-5xl font-black text-white tracking-tight leading-tight"
          />
          <p className="mt-4 text-base text-emerald-100/90">
            Scroll through the four guardrails that keep irregular weekly income safe.
          </p>
        </Reveal>

        {/* PhonePe-style sticky stacking cards */}
        <div className="space-y-8 pb-10">
          {PILLARS.map((p, idx) => (
            <div
              key={p.id}
              style={{ top: `${88 + idx * 28}px` }}
              className="sticky bg-[#FAF7F2] text-[#16181D] rounded-3xl p-6 sm:p-8 border border-[#E5E2DC] shadow-[0_18px_48px_rgba(10,30,24,0.28)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[#E5E2DC]">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-black font-mono tabular-nums px-2.5 py-1 rounded-lg bg-[#0F5C4C] text-white">
                    {p.badge}
                  </span>
                  <h3 className="text-xl sm:text-2xl font-black text-[#16181D]">{p.title}</h3>
                </div>
                <span className={`text-xs font-bold px-3 py-1 rounded-full border ${p.accent}`}>
                  {p.tag}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                <div className="md:col-span-9 space-y-2">
                  <p className="text-base sm:text-lg text-[#374151] leading-relaxed">
                    {p.description}
                  </p>
                  <p className="text-xs font-semibold text-[#0F5C4C]">
                    {p.detail}
                  </p>
                </div>
                <div className="md:col-span-3 flex md:justify-end">
                  <div className="w-16 h-16 rounded-2xl bg-white border border-[#E5E2DC] shadow-xs flex items-center justify-center">
                    {p.icon}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
