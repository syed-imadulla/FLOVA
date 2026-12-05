import React, { useRef } from "react";
import { MaskReveal, useScrollProgress } from "./motion";

const PILLARS = [
  {
    id: "confirmed-cash",
    badge: "01",
    tag: "Confirmed Cash",
    title: "Spend Only What Is Actually Settled",
    description:
      "Weekly platform bonuses and promised incentives aren't cash in your hand yet. FLOVA calculates your daily runway strictly from verified wallet cash and settled bank balances.",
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
    tag: "COD Ringfencing",
    title: "Keep Customer COD Out of Your Fuel Budget",
    description:
      "When delivery cash sits in the same pocket as your own earnings, it is easy to spend money that belongs to the platform. FLOVA isolates COD collections automatically so payout day never catches you short.",
    detail: "Segregated as custodial funds in memory and Postgres.",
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
    tag: "Payout Separation",
    title: "Track Expected Payouts Without Double-Counting",
    description:
      "Pending Wednesday or Friday settlements stay visible on your timeline without inflating today's spendable balance—until the rupee actually lands in your account.",
    detail: "Partial settlements update automatically with zero drift.",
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
    tag: "Early Warnings",
    title: "Spot Rent & Bike EMI Shortfalls Days Ahead",
    description:
      "Instead of discovering an empty account on due morning, FLOVA projects your daily closing balance 30 days out and alerts you 3 to 5 days early so you can add a surge shift.",
    detail: "Deterministic integer paise math—never AI guesswork.",
    accent: "bg-rose-50 border-rose-200 text-rose-900",
    icon: (
      <svg className="w-6 h-6 text-rose-700" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
      </svg>
    ),
  },
];

export const FlovaPillars: React.FC = () => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const progress = useScrollProgress(sectionRef);
  const activeIdx = Math.min(PILLARS.length - 1, Math.floor(progress * PILLARS.length));

  return (
    <section
      ref={sectionRef}
      id="features"
      className="relative z-10 -mt-6 rounded-t-[2rem] sm:rounded-t-[2.75rem] bg-[#0F5C4C] text-white pt-20 pb-24 sm:pt-24 sm:pb-28 shadow-[0_-18px_48px_rgba(10,30,24,0.14)]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Left column: sticky section header + live 01-04 scroll rail */}
          <div className="lg:col-span-5 lg:sticky lg:top-28 space-y-5">
            <span className="text-xs font-bold text-emerald-200 block">
              The FLOVA difference
            </span>
            <MaskReveal
              lines={["Financial Guardrails", "Built for the Real World"]}
              className="text-3xl sm:text-4xl font-black text-white tracking-tight leading-tight"
            />
            <p className="text-sm sm:text-base text-emerald-100/90 leading-relaxed">
              Monthly salary apps break when every week looks different. FLOVA builds four guardrails around irregular cash flow—so customer COD, pending payouts, and upcoming EMIs never get mixed up.
            </p>
            <div className="hidden lg:flex items-center gap-2 pt-2" aria-hidden="true">
              {PILLARS.map((p, idx) => (
                <div key={p.id} className="flex items-center gap-2">
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-bold transition-all duration-300 ${
                      idx === activeIdx
                        ? "bg-white text-[#0F5C4C] shadow-sm scale-105"
                        : idx < activeIdx
                        ? "bg-emerald-300/25 text-emerald-100"
                        : "bg-white/10 text-emerald-200/60"
                    }`}
                  >
                    {p.badge}
                  </span>
                  {idx < PILLARS.length - 1 ? (
                    <span className={`h-[1.5px] w-4 transition-colors duration-300 ${idx < activeIdx ? "bg-emerald-200" : "bg-white/20"}`} />
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          {/* Right column: PhonePe-style sticky stacking cards */}
          <div className="lg:col-span-7 space-y-8 pb-6">
            {PILLARS.map((p, idx) => (
              <div
                key={p.id}
                style={{ top: `${96 + idx * 24}px` }}
                className="sticky bg-[#FAF7F2] text-[#16181D] rounded-3xl p-6 sm:p-7 border border-[#E5E2DC] shadow-[0_18px_48px_rgba(10,30,24,0.28)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 mb-3.5 border-b border-[#E5E2DC]">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-black font-mono tabular-nums px-2.5 py-1 rounded-lg bg-[#0F5C4C] text-white">
                      {p.badge}
                    </span>
                    <h3 className="text-lg sm:text-xl font-black text-[#16181D]">{p.title}</h3>
                  </div>
                  <span className={`text-xs font-bold px-3 py-1 rounded-full border ${p.accent}`}>
                    {p.tag}
                  </span>
                </div>

                <div className="flex items-start justify-between gap-5">
                  <div className="space-y-2">
                    <p className="text-sm sm:text-[15px] text-[#374151] leading-relaxed">
                      {p.description}
                    </p>
                    <p className="text-xs font-semibold text-[#0F5C4C]">
                      {p.detail}
                    </p>
                  </div>
                  <div className="w-12 h-12 rounded-2xl bg-white border border-[#E5E2DC] shadow-xs flex items-center justify-center shrink-0">
                    {p.icon}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
