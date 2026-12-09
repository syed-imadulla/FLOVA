import React, { useEffect, useRef, useState } from "react";
import { MaskReveal, Reveal, useScrollProgress, useSettledAtTop } from "./motion";

export const FlovaClarityShowcase: React.FC = () => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const progress = useScrollProgress(wrapRef);
  const settled = useSettledAtTop(wrapRef);
  const [manualTab, setManualTab] = useState<"cod" | "commitments" | "alerts" | null>(null);

  // Switch across all 3 trap cards within the first 140svh before the next section rises at 140svh
  const tabProgress = Math.min(1, progress * (240 / 140));
  const scrollTab: "cod" | "commitments" | "alerts" =
    tabProgress < 0.33 ? "cod" : tabProgress < 0.67 ? "commitments" : "alerts";
  const activeTab = manualTab ?? scrollTab;

  useEffect(() => {
    setManualTab(null);
  }, [scrollTab]);

  const tabs: Array<{ id: "cod" | "commitments" | "alerts"; label: string }> = [
    { id: "cod", label: "1. The Customer-Money Trap" },
    { id: "commitments", label: "2. Protecting Rent & Bike EMI" },
    { id: "alerts", label: "3. Honest Shortfall Warnings" },
  ];

  return (
    <div ref={wrapRef} id="clarity" className="relative z-[14] lg:h-[340svh] lg:-mb-[100svh]">
      <section
        className={`lg:sticky lg:top-0 min-h-[100svh] flex items-center py-14 sm:py-16 lg:pt-20 lg:pb-6 bg-[#F5EEE0] shadow-[0_-20px_50px_rgba(31,26,20,0.08)] transition-[border-radius] duration-200 ${
          settled ? "rounded-t-none" : "rounded-t-2xl sm:rounded-t-3xl"
        }`}
      >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <Reveal className="text-center max-w-3xl mx-auto mb-4 lg:mb-5">
          <span className="text-xs font-bold text-[#0B5D4F] block mb-1">
            Designed for clarity
          </span>
          <MaskReveal
            lines={["Three Common Traps", "FLOVA Prevents"]}
            className="text-2xl sm:text-3xl lg:text-[2rem] font-black text-[#1F1A14] tracking-tight leading-tight"
          />
          <p className="mt-2 text-sm sm:text-base text-[#3D352B]">
            See how FLOVA handles the subtle financial edge cases that trip up mechanics, plumbers, tailors, drivers and freelancers every week.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2 mt-4 lg:mt-5" role="tablist" aria-label="Financial traps prevented by FLOVA">
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setManualTab(tab.id)}
                  className={`flova-btn-motion px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] ${
                    selected
                      ? "bg-[#0B5D4F] text-white shadow-sm"
                      : "bg-white text-[#3D352B] border border-[#EADFCB] hover:bg-[#F5EEE0]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </Reveal>

        <Reveal delayMs={80}>
          <div className="max-w-4xl mx-auto bg-white rounded-3xl p-5 sm:p-6 lg:p-7 border border-[#EADFCB] shadow-lg">
            <div key={activeTab} className="flova-panel-enter">
              {activeTab === "cod" && (
                <div className="space-y-3.5 lg:space-y-4">
                  <div className="flex items-start justify-between flex-wrap gap-3">
                    <div>
                      <span className="text-xs font-bold text-haldi-800 block mb-0.5">
                        ₹2,000 cash in pocket — ₹1,500 is a customer&apos;s money
                      </span>
                      <h3 className="text-xl lg:text-2xl font-black text-[#1F1A14]">
                        Never Spend a Customer&apos;s Money by Mistake
                      </h3>
                    </div>
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-haldi-100 text-haldi-900 border border-haldi-200">
                      Ringfenced protection
                    </span>
                  </div>

                  <p className="text-sm text-[#3D352B] leading-relaxed">
                    When a customer pays ₹1,500 upfront for parts or material, or you collect cash you must hand over later, it sits in your wallet with your own earnings. Conventional apps treat all cash as yours. When the parts bill or the handover comes due, your balance suddenly crashes to zero.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                    <div className="p-3.5 lg:p-4 rounded-2xl bg-red-50/70 border border-red-200">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-red-900 mb-1">
                        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                        <span>Other budget apps</span>
                      </div>
                      <div className="text-xl font-bold text-red-950 font-mono tabular-nums">Available: ₹2,000</div>
                      <p className="text-xs text-red-800 mt-2">
                        Lures you into thinking you can spend ₹2,000 today. Leads to a shortfall when that money has to be paid out.
                      </p>
                    </div>

                    <div className="p-3.5 lg:p-4 rounded-2xl bg-brand-50/70 border border-brand-200">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-brand-900 mb-1">
                        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                        <span>FLOVA Runway Engine</span>
                      </div>
                      <div className="text-xl font-black text-brand-950 font-mono tabular-nums">Available: ₹500</div>
                      <p className="text-xs text-brand-800 mt-2">
                        ₹1,500 is ringfenced as <strong>Not Yours</strong>. Your runway only spends the true ₹500.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "commitments" && (
                <div className="space-y-3.5 lg:space-y-4">
                  <div className="flex items-start justify-between flex-wrap gap-3">
                    <div>
                      <span className="text-xs font-bold text-indigo-700 block mb-0.5">
                        ₹6,000 in the bank, with ₹2,800 bike EMI due in 4 days
                      </span>
                      <h3 className="text-xl lg:text-2xl font-black text-[#1F1A14]">
                        Lock Rent &amp; EMIs Out of Daily Spend
                      </h3>
                    </div>
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-indigo-100 text-indigo-900 border border-indigo-200">
                      Buffer isolation
                    </span>
                  </div>

                  <p className="text-sm text-[#3D352B] leading-relaxed">
                    If you have ₹6,000 in your bank account today but a ₹2,800 bike EMI auto-debit hits in 4 days, you do not have ₹6,000 to spend. FLOVA locks your upcoming commitment amounts out of your daily spending pool.
                  </p>

                  <div className="p-3.5 lg:p-4 rounded-2xl bg-[#FBF6EC] border border-[#EADFCB] space-y-2 lg:space-y-2.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold text-[#3D352B]">Bank Balance</span>
                      <span className="font-mono tabular-nums font-bold text-[#1F1A14]">₹6,000</span>
                    </div>
                    <div className="flex items-center justify-between text-sm text-red-700">
                      <span className="font-semibold">− Protected Bike EMI (Due Thu)</span>
                      <span className="font-mono tabular-nums font-bold">−₹2,800</span>
                    </div>
                    <div className="flex items-center justify-between text-sm text-red-700">
                      <span className="font-semibold">− 4 Days Living Baseline (₹350/day)</span>
                      <span className="font-mono tabular-nums font-bold">−₹1,400</span>
                    </div>
                    <div className="pt-2 border-t border-[#EADFCB] flex items-center justify-between text-base">
                      <strong className="text-brand-900">True Safe Discretionary Cash</strong>
                      <strong className="font-mono tabular-nums font-black text-brand-900">₹1,800</strong>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "alerts" && (
                <div className="space-y-3.5 lg:space-y-4">
                  <div className="flex items-start justify-between flex-wrap gap-3">
                    <div>
                      <span className="text-xs font-bold text-rose-700 block mb-0.5">
                        Just getting started? No fake ₹0s or invented forecasts
                      </span>
                      <h3 className="text-xl lg:text-2xl font-black text-[#1F1A14]">
                        Honest Alerts When Data Is Missing
                      </h3>
                    </div>
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-900 border border-rose-200">
                      Mathematical truth
                    </span>
                  </div>

                  <p className="text-sm text-[#3D352B] leading-relaxed">
                    If you just created an account and haven&apos;t logged daily petrol or food costs yet, FLOVA will never invent an imaginary 30-day runway or show a false zero. Instead, it honestly alerts: &quot;Not enough information yet — log 2 more daily expense entries to compute safe horizon.&quot;
                  </p>

                  <div className="p-3.5 lg:p-4 rounded-2xl bg-haldi-50/80 border border-haldi-300">
                    <div className="flex items-center gap-2 mb-2">
                      <svg className="w-4 h-4 text-haldi-900 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86l-7.5 13A1.5 1.5 0 004.09 19h15.82a1.5 1.5 0 001.3-2.14l-7.5-13a1.5 1.5 0 00-2.62 0z" />
                      </svg>
                      <span className="text-xs font-bold text-haldi-950">
                        First Shortfall Notice (3 days ahead)
                      </span>
                    </div>
                    <p className="text-xs text-haldi-900 leading-relaxed">
                      Projected cash hits zero on Thursday before Friday payout. <strong>Suggested adjustment:</strong> Take two extra jobs on Wednesday or limit non-essential spending to keep ₹350 buffer intact.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Reveal>
      </div>
      </section>
    </div>
  );
};
