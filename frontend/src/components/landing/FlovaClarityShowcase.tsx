import React, { useRef, useState } from "react";
import { MaskReveal, Reveal, useSettledAtTop } from "./motion";

export const FlovaClarityShowcase: React.FC = () => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const settled = useSettledAtTop(wrapRef);
  const [activeTab, setActiveTab] = useState<"cod" | "commitments" | "alerts">("cod");

  const tabs: Array<{ id: "cod" | "commitments" | "alerts"; label: string }> = [
    { id: "cod", label: "1. The Cash-on-Delivery Trap" },
    { id: "commitments", label: "2. Protecting Rent & Bike EMI" },
    { id: "alerts", label: "3. Honest Shortfall Warnings" },
  ];

  return (
    <div ref={wrapRef} id="clarity" className="relative z-[14] lg:h-[235svh] lg:-mb-[100svh]">
      <section
        className={`lg:sticky lg:top-0 min-h-[100svh] flex items-center py-16 sm:py-20 bg-[#F4EFE6] shadow-[0_-20px_50px_rgba(22,24,29,0.08)] transition-[border-radius] duration-200 ${
          settled ? "rounded-t-none" : "rounded-t-2xl sm:rounded-t-3xl"
        }`}
      >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal className="text-center max-w-3xl mx-auto mb-8">
          <span className="text-xs font-bold text-[#0F5C4C] block mb-2">
            Designed for clarity
          </span>
          <MaskReveal
            lines={["Three Common Traps", "FLOVA Prevents"]}
            className="text-3xl sm:text-4xl font-black text-[#16181D] tracking-tight leading-tight"
          />
          <p className="mt-3 text-base text-[#4A524C]">
            See how FLOVA handles the subtle financial edge cases that trip up gig delivery partners and freelancers every week.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2 mt-8" role="tablist" aria-label="Financial traps prevented by FLOVA">
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flova-btn-motion px-4 py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4C] ${
                    selected
                      ? "bg-[#0F5C4C] text-white shadow-sm"
                      : "bg-white text-[#4A524C] border border-[#E5E2DC] hover:bg-[#F4F6F0]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </Reveal>

        <Reveal delayMs={80}>
          <div className="max-w-4xl mx-auto bg-white rounded-3xl p-6 sm:p-10 border border-[#E5E2DC] shadow-lg">
            <div key={activeTab} className="flova-panel-enter">
              {activeTab === "cod" && (
                <div className="space-y-6">
                  <div className="flex items-start justify-between flex-wrap gap-4">
                    <div>
                      <span className="text-xs font-bold text-amber-800 block mb-1">
                        ₹2,000 cash in pocket — ₹1,500 belongs to the platform
                      </span>
                      <h3 className="text-2xl font-black text-[#16181D]">
                        Never Spend Company COD by Mistake
                      </h3>
                    </div>
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-200">
                      Ringfenced protection
                    </span>
                  </div>

                  <p className="text-sm text-[#4A524C] leading-relaxed">
                    When you collect ₹500 for a food order and ₹1,000 for a grocery delivery, that cash sits in your wallet with your own earnings. Conventional apps treat all cash as yours. When the platform deducts COD from your payout on Friday, your balance suddenly crashes to zero.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                    <div className="p-4 rounded-2xl bg-red-50/70 border border-red-200">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-red-900 mb-1">
                        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                        <span>Other budget apps</span>
                      </div>
                      <div className="text-xl font-bold text-red-950 font-mono tabular-nums">Available: ₹2,000</div>
                      <p className="text-xs text-red-800 mt-2">
                        Lures you into thinking you can spend ₹2,000 today. Leads to harsh platform deductions on payout day.
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900 mb-1">
                        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                        <span>FLOVA Runway Engine</span>
                      </div>
                      <div className="text-xl font-black text-emerald-950 font-mono tabular-nums">Available: ₹500</div>
                      <p className="text-xs text-emerald-800 mt-2">
                        ₹1,500 is ringfenced as <strong>Not Yours</strong>. Your runway only spends the true ₹500.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "commitments" && (
                <div className="space-y-6">
                  <div className="flex items-start justify-between flex-wrap gap-4">
                    <div>
                      <span className="text-xs font-bold text-indigo-700 block mb-1">
                        ₹6,000 in the bank, with ₹2,800 bike EMI due in 4 days
                      </span>
                      <h3 className="text-2xl font-black text-[#16181D]">
                        Lock Rent &amp; EMIs Out of Daily Spend
                      </h3>
                    </div>
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-indigo-100 text-indigo-900 border border-indigo-200">
                      Buffer isolation
                    </span>
                  </div>

                  <p className="text-sm text-[#4A524C] leading-relaxed">
                    If you have ₹6,000 in your bank account today but a ₹2,800 bike EMI auto-debit hits in 4 days, you do not have ₹6,000 to spend. FLOVA locks your upcoming commitment amounts out of your daily spending pool.
                  </p>

                  <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#E5E2DC] space-y-3">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold text-[#4A524C]">Bank Balance</span>
                      <span className="font-mono tabular-nums font-bold text-[#16181D]">₹6,000</span>
                    </div>
                    <div className="flex items-center justify-between text-sm text-red-700">
                      <span className="font-semibold">− Protected Bike EMI (Due Thu)</span>
                      <span className="font-mono tabular-nums font-bold">−₹2,800</span>
                    </div>
                    <div className="flex items-center justify-between text-sm text-red-700">
                      <span className="font-semibold">− 4 Days Living Baseline (₹350/day)</span>
                      <span className="font-mono tabular-nums font-bold">−₹1,400</span>
                    </div>
                    <div className="pt-2 border-t border-[#E5E2DC] flex items-center justify-between text-base">
                      <strong className="text-emerald-900">True Safe Discretionary Cash</strong>
                      <strong className="font-mono tabular-nums font-black text-emerald-900">₹1,800</strong>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "alerts" && (
                <div className="space-y-6">
                  <div className="flex items-start justify-between flex-wrap gap-4">
                    <div>
                      <span className="text-xs font-bold text-rose-700 block mb-1">
                        Just getting started? No fake ₹0s or invented forecasts
                      </span>
                      <h3 className="text-2xl font-black text-[#16181D]">
                        Honest Alerts When Data Is Missing
                      </h3>
                    </div>
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-900 border border-rose-200">
                      Mathematical truth
                    </span>
                  </div>

                  <p className="text-sm text-[#4A524C] leading-relaxed">
                    If you just created an account and haven&apos;t logged daily petrol or food costs yet, FLOVA will never invent an imaginary 30-day runway or show a false zero. Instead, it honestly alerts: &quot;Not enough information yet — log 2 more daily expense entries to compute safe horizon.&quot;
                  </p>

                  <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-300">
                    <div className="flex items-center gap-2 mb-2">
                      <svg className="w-4 h-4 text-amber-900 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86l-7.5 13A1.5 1.5 0 004.09 19h15.82a1.5 1.5 0 001.3-2.14l-7.5-13a1.5 1.5 0 00-2.62 0z" />
                      </svg>
                      <span className="text-xs font-bold text-amber-950">
                        First Shortfall Notice (3 days ahead)
                      </span>
                    </div>
                    <p className="text-xs text-amber-900 leading-relaxed">
                      Projected cash hits zero on Thursday before Friday payout. <strong>Suggested adjustment:</strong> Complete 4 extra delivery orders on Wednesday or limit non-essential dining to keep ₹350 buffer intact.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Reveal>

        {/* Deterministic rules strip */}
        <Reveal delayMs={140} className="max-w-4xl mx-auto mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { title: "Integer Paise Math", desc: "Zero floating-point rounding drift across every rupee." },
            { title: "Custodial COD Ledger", desc: "Platform & customer cash isolated in Postgres RLS." },
            { title: "30-Day Runway Horizon", desc: "Early shortfall alerts 3–5 days before due dates." },
          ].map((rule) => (
            <div key={rule.title} className="rounded-2xl bg-white/75 border border-[#E5E2DC] px-4 py-3.5">
              <div className="text-xs font-black text-[#16181D]">{rule.title}</div>
              <div className="text-[11px] text-[#5A635B] mt-0.5 leading-relaxed">{rule.desc}</div>
            </div>
          ))}
        </Reveal>
      </div>
      </section>
    </div>
  );
};
