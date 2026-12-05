import React, { useState } from "react";
import { MaskReveal, Reveal, Tilt3D } from "./motion";
import { PhoneAppPreview, type PhoneScreenMode } from "./PhoneAppPreview";

export const FlovaHowItWorks: React.FC = () => {
  const [activeStep, setActiveStep] = useState(0);

  const steps: Array<{
    step: string;
    screen: PhoneScreenMode;
    title: string;
    tagline: string;
    description: string;
    details: string[];
  }> = [
    {
      step: "01",
      screen: "checkin",
      title: "Check In Actual Cash",
      tagline: "10-second reality check",
      description:
        "Enter what you actually have in your physical wallet and verified bank account. FLOVA anchors all calculations in verifiable, ground-truth cash—never assumptions.",
      details: ["Separates personal notes from customer COD", "Verifies starting baseline for the week", "Zero bank integration or account linking needed"],
    },
    {
      step: "02",
      screen: "voice",
      title: "Tell Me Your Day & Set Bills by Voice",
      tagline: "Voice, UPI share, or scan",
      description:
        "Speak your whole day in one go (\"Earned 1200 from Swiggy, petrol 200, lunch 80\") or set up repeating bills (\"Rent 3000 every month on the 5th\") in Hindi, Kannada, Tamil, Telugu, Malayalam, or English.",
      details: [
        "Extended \"Tell me your day\" listening for evening summaries",
        "Voice bill setup pre-fills due dates & repeats for review",
        "Share UPI receipts directly from GPay, PhonePe, or Paytm",
      ],
    },
    {
      step: "03",
      screen: "home",
      title: "See Day-by-Day Runway",
      tagline: "Deterministic horizon",
      description:
        "Answer the only question that matters: 'Will my available cash last until payout day?' See daily projected closing balances, protected EMI dates, and shortfall warnings.",
      details: ["Honest shortfall alerts days in advance", "Shows 'Not enough info yet' if data is missing", "No AI guesswork—pure deterministic integer math"],
    },
  ];

  return (
    <section id="how-it-works" className="py-16 sm:py-24 bg-[#EEF4EC]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal className="text-center max-w-3xl mx-auto mb-14">
          <span className="text-xs font-bold text-[#0F5C4C] block mb-2">
            Simple 3-step routine
          </span>
          <MaskReveal
            lines={["How FLOVA Works Every Day"]}
            className="text-3xl sm:text-4xl font-black text-[#16181D] tracking-tight"
          />
          <p className="mt-3 text-base text-[#4A524C]">
            No complex accounting spreadsheets. Just a clean, 30-second daily habit that prevents mid-week cash crises.
          </p>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          {/* Left Column: 3 Interactive Steps */}
          <Reveal className="lg:col-span-6 space-y-4">
            <div className="grid grid-cols-3 gap-2 mb-2" aria-hidden="true">
              {steps.map((s, idx) => (
                <div
                  key={s.step}
                  className={`h-1 rounded-full transition-colors duration-300 ${
                    idx <= activeStep ? "bg-[#0F5C4C]" : "bg-[#D5E2D2]"
                  }`}
                />
              ))}
            </div>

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
                      : "bg-white/75 hover:bg-white border-[#DDE7DA] shadow-xs"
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

          {/* Right Column: Real Phone-Sized App Screen with Stride 3D Flip */}
          <Reveal delayMs={120} className="lg:col-span-6 flex justify-center">
            <Tilt3D maxDeg={6} className="flex justify-center">
              <PhoneAppPreview mode={steps[activeStep].screen} />
            </Tilt3D>
          </Reveal>
        </div>
      </div>
    </section>
  );
};
