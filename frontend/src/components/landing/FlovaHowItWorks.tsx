import React, { useState } from "react";
import { Reveal, Tilt3D } from "./motion";

export const FlovaHowItWorks: React.FC = () => {
  const [activeStep, setActiveStep] = useState(0);

  const steps = [
    {
      step: "01",
      title: "Check In Actual Cash",
      tagline: "10-second morning reality check",
      description:
        "Enter what you actually have in your physical wallet and verified bank account. FLOVA anchors all calculations in verifiable, ground-truth cash—never assumptions.",
      details: ["Separates personal notes from customer COD", "Verifies starting baseline for the week", "Zero bank integration or account linking needed"],
      previewContent: {
        headline: "Morning Cash Check-in",
        statusBadge: "Step 01 Complete",
        metric1Label: "Cash in Wallet",
        metric1Val: "₹1,200",
        metric2Label: "Bank Balance",
        metric2Val: "₹3,050",
        summaryText: "Starting verified baseline: ₹4,250 confirmed personal cash.",
      },
    },
    {
      step: "02",
      title: "Tell Me Your Day & Set Bills by Voice",
      tagline: "1-tap voice, UPI share, or receipt scan",
      description:
        "Speak your whole day in one go (\"Earned 1200 from Swiggy, petrol 200, lunch 80\") or set up repeating bills (\"Rent 3000 every month on the 5th\") in Hindi, Kannada, Tamil, Telugu, Malayalam, or English.",
      details: [
        "Extended \"Tell me your day\" listening for evening summaries",
        "Voice bill setup pre-fills due dates & repeats for review",
        "Share UPI receipts directly from GPay, PhonePe, or Paytm",
      ],
      previewContent: {
        headline: "Tell Me Your Day (Voice)",
        statusBadge: "AI Suggests · You Confirm",
        metric1Label: "Swiggy Earnings",
        metric1Val: "+₹1,200",
        metric2Label: "Petrol & Lunch",
        metric2Val: "−₹280",
        summaryText: "2 items extracted for batch review. Nothing is saved until you tap Save.",
      },
    },
    {
      step: "03",
      title: "See Day-by-Day Runway",
      tagline: "Crystal-clear mathematical horizon",
      description:
        "Answer the only question that matters: 'Will my available cash last until payout day?' See daily projected closing balances, protected EMI dates, and shortfall warnings.",
      details: ["Honest shortfall alerts days in advance", "Shows 'Not enough info yet' if data is missing", "No AI guesswork—pure deterministic integer math"],
      previewContent: {
        headline: "7-Day Runway Horizon",
        statusBadge: "Runway: Safe Until Friday",
        metric1Label: "Safe Daily Burn",
        metric1Val: "₹450 / day",
        metric2Label: "Protected EMI",
        metric2Val: "₹1,400 (Thu)",
        summaryText: "Closing cash Friday morning: ₹1,120 before fresh weekly payout settles.",
      },
    },
  ];

  const currentPreview = steps[activeStep].previewContent;

  return (
    <section id="how-it-works" className="py-16 sm:py-24 bg-[#EEF4EC] border-b border-[#DDE7DA]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal className="text-center max-w-3xl mx-auto mb-16">
          <span className="text-xs font-bold text-[#0F5C4C] block mb-2">
            Simple 3-step routine
          </span>
          <h2 className="text-3xl sm:text-4xl font-black text-[#16181D] tracking-tight">
            How FLOVA Works Every Day
          </h2>
          <p className="mt-3 text-base text-[#4A524C]">
            No complex accounting spreadsheets. Just a clean, 30-second daily habit that prevents mid-week cash crises.
          </p>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          {/* Left Column: 3 Interactive Steps */}
          <Reveal className="lg:col-span-6 space-y-4">
            {steps.map((s, index) => {
              const isSelected = activeStep === index;
              return (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => setActiveStep(index)}
                  className={`flova-card-motion w-full text-left p-6 rounded-2xl border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4C] ${
                    isSelected
                      ? "bg-white border-[#0F5C4C] shadow-md"
                      : "bg-white/70 hover:bg-white border-[#DDE7DA] shadow-xs"
                  }`}
                >
                  <div className="flex items-start gap-4">
                    <span
                      className={`flova-btn-motion text-sm font-bold font-mono tabular-nums px-3 py-1.5 rounded-xl border ${
                        isSelected
                          ? "bg-[#0F5C4C] text-white border-[#0F5C4C]"
                          : "bg-[#F4F6F0] text-[#4A524C] border-[#DDE7DA]"
                      }`}
                    >
                      {s.step}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-lg font-bold text-[#16181D]">
                          {s.title}
                        </h3>
                        <span className="text-xs font-semibold text-[#0F5C4C]">
                          {s.tagline}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-[#4A524C] leading-relaxed">
                        {s.description}
                      </p>
                      {isSelected && (
                        <ul className="flova-panel-enter mt-3 space-y-1.5 pt-3 border-t border-[#F0ECE1]">
                          {s.details.map((d, i) => (
                            <li key={i} className="text-xs text-[#0F5C4C] flex items-center gap-2 font-medium">
                              <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                              </svg>
                              <span>{d}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </Reveal>

          {/* Right Column: Animated 3D Device Screen Preview */}
          <Reveal delayMs={120} className="lg:col-span-6 flex justify-center">
            <Tilt3D maxDeg={5} className="w-full max-w-md">
              <div className="w-full bg-white rounded-3xl p-6 sm:p-8 shadow-xl border border-[#DDE7DA] relative">
              {/* Step progress rail */}
              <div className="grid grid-cols-3 gap-2 mb-6" aria-hidden="true">
                {steps.map((s, idx) => (
                  <div
                    key={s.step}
                    className={`h-1 rounded-full transition-colors duration-300 ${
                      idx <= activeStep ? "bg-[#0F5C4C]" : "bg-[#E5E2DC]"
                    }`}
                  />
                ))}
              </div>

              <div key={activeStep} className="flova-panel-enter">
                <div className="flex items-center justify-between pb-4 mb-6 border-b border-[#F0ECE1]">
                  <div>
                    <span className="text-[11px] font-bold text-[#0F5C4C] block">
                      Step {steps[activeStep].step}
                    </span>
                    <h4 className="text-xl font-black text-[#16181D]">{currentPreview.headline}</h4>
                  </div>
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#E6F4EC] text-[#0F5C4C] border border-[#C6E4D2]">
                    {currentPreview.statusBadge}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-4 mb-6">
                  <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#E5E2DC]">
                    <div className="text-xs text-[#5A635B] font-medium mb-1">{currentPreview.metric1Label}</div>
                    <div className="text-2xl font-black text-[#16181D] font-mono tabular-nums">
                      {currentPreview.metric1Val}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#E5E2DC]">
                    <div className="text-xs text-[#5A635B] font-medium mb-1">{currentPreview.metric2Label}</div>
                    <div className="text-2xl font-black text-[#0F5C4C] font-mono tabular-nums">
                      {currentPreview.metric2Val}
                    </div>
                  </div>
                </div>

                <div className="flova-tilt-layer-1 p-4 rounded-2xl bg-[#0F5C4C] text-white">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-200 mb-1">
                    <span>Deterministic calculation</span>
                  </div>
                  <p className="text-sm font-medium leading-relaxed">
                    {currentPreview.summaryText}
                  </p>
                </div>
              </div>
              </div>
            </Tilt3D>
          </Reveal>
        </div>
      </div>
    </section>
  );
};
