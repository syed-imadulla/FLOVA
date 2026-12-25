import React, { useEffect, useRef, useState } from "react";
import { MaskReveal, Tilt3D, useScrollProgress, useSettledAtTop } from "./motion";
import { PhoneAppPreview, type PhoneScreenMode } from "./PhoneAppPreview";

const STEPS: Array<{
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
    tagline: "10-second check-in",
    description:
      "Enter what you have in your wallet and bank account. FLOVA bases every calculation on real money, not guesswork.",
    details: [
      "Separates your money from customer money",
      "Verifies starting baseline for the week",
      "Zero bank integration or account linking needed",
    ],
  },
  {
    step: "02",
    screen: "voice",
    title: "Log Daily Expenses and Bills by Voice",
    tagline: "Voice, UPI share, or scan",
    description:
      "Speak your whole day in one go (\"Earned 1500 from a repair job, parts 400, lunch 80\") or set up repeating bills (\"Rent 3000 every month on the 5th\") in English, Hindi, Kannada, Tamil or Telugu.",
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
    tagline: "Daily cash forecast",
    description:
      "Answer the only question that matters: 'Will my available cash last until payout day?' See daily projected closing balances, protected EMI dates, and shortfall warnings.",
    details: [
      "Honest shortfall alerts days in advance",
      "Shows 'Not enough info yet' if data is missing",
      "No AI guesswork—pure deterministic integer math",
    ],
  },
];

export const FlovaHowItWorks: React.FC = () => {
  const containerRef = useRef<HTMLElement | null>(null);
  const progress = useScrollProgress(containerRef);
  const settled = useSettledAtTop(containerRef);
  const [manualStep, setManualStep] = useState<number | null>(null);

  // Map steps across the first 140svh (before #reality starts rising at 140svh of the 240svh net scroll)
  const stepProgress = Math.min(1, progress * (240 / 140));
  const scrollStep = stepProgress < 0.33 ? 0 : stepProgress < 0.67 ? 1 : 2;
  const activeStep = manualStep ?? scrollStep;

  // Release manual override when user scrolls significantly
  useEffect(() => {
    setManualStep(null);
  }, [scrollStep]);

  return (
    <section
      ref={containerRef}
      id="how-it-works"
      className={`relative z-[12] bg-[#E3F1EC] min-h-[100svh] lg:h-[340svh] lg:-mb-[100svh] shadow-[0_-20px_50px_rgba(31,26,20,0.14)] transition-[border-radius] duration-200 ${
        settled ? "rounded-t-none" : "rounded-t-2xl sm:rounded-t-3xl"
      }`}
    >
      <div className="lg:sticky lg:top-0 lg:h-[100svh] flex items-center py-14 lg:pt-20 lg:pb-8">
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-8 lg:mb-6">
            <span className="text-xs font-bold text-[#0B5D4F] block mb-1.5">
              Simple 3-step routine
            </span>
            <MaskReveal
              lines={["How FLOVA Works Every Day"]}
              className="text-3xl sm:text-4xl font-black text-[#1F1A14] tracking-tight"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* Left Column: 3 Interactive Steps */}
            <div className="lg:col-span-6 space-y-3">
              <div className="grid grid-cols-3 gap-2 mb-2" aria-hidden="true">
                {STEPS.map((s, idx) => (
                  <div
                    key={s.step}
                    className={`h-1 rounded-full transition-colors duration-300 ${
                      idx <= activeStep ? "bg-[#0B5D4F]" : "bg-[#CDE6DD]"
                    }`}
                  />
                ))}
              </div>

              {STEPS.map((s, index) => {
                const isSelected = activeStep === index;
                return (
                  <button
                    key={s.step}
                    type="button"
                    onClick={() => setManualStep(index)}
                    className={`flova-card-motion w-full text-left p-5 rounded-2xl border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] ${
                      isSelected
                        ? "bg-white border-[#0B5D4F] shadow-md"
                        : "bg-white/70 hover:bg-white border-[#CDE6DD] shadow-xs"
                    }`}
                  >
                    <div className="flex items-start gap-3.5">
                      <span
                        className={`flova-btn-motion text-xs font-bold font-mono tabular-nums px-2.5 py-1 rounded-lg border shrink-0 ${
                          isSelected
                            ? "bg-[#0B5D4F] text-white border-[#0B5D4F]"
                            : "bg-[#F5EEE0] text-[#3D352B] border-[#CDE6DD]"
                        }`}
                      >
                        {s.step}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-base sm:text-lg font-bold text-[#1F1A14]">
                            {s.title}
                          </h3>
                          <span className="text-xs font-semibold text-[#0B5D4F]">
                            {s.tagline}
                          </span>
                        </div>
                        <p className="mt-1 text-xs sm:text-sm text-[#3D352B] leading-relaxed">
                          {s.description}
                        </p>
                        {/* Always rendered so the space is reserved: every step has the
                            same three one-line details, so the column keeps one total
                            height and only animates which card is open. */}
                        <div
                          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                            isSelected ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                          }`}
                          aria-hidden={!isSelected}
                        >
                          <ul className="overflow-hidden min-h-0">
                            <li className="mt-2.5 border-t border-[#F5EEE0]" aria-hidden="true" />
                            {s.details.map((d, i) => (
                              <li key={i} className={`${i === 0 ? "mt-2.5" : "mt-1"} text-xs text-[#0B5D4F] flex items-center gap-2 font-medium`}>
                                <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                </svg>
                                <span className="truncate">{d}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Column: Fixed-size Real Phone Screen flipping on scroll/click */}
            <div className="lg:col-span-6 flex justify-center">
              <Tilt3D maxDeg={6} className="flex justify-center">
                <PhoneAppPreview mode={STEPS[activeStep].screen} />
              </Tilt3D>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
