import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Tilt3D } from "./motion";
import { PhoneAppPreview, type PhoneScreenMode } from "./PhoneAppPreview";

interface HeroSlot {
  verb: string;
  screen: PhoneScreenMode;
  tabLabel: string;
}

const HERO_SLOTS: HeroSlot[] = [
  { verb: "Speak", screen: "voice", tabLabel: "Tell me your day" },
  { verb: "Protect", screen: "home", tabLabel: "Safe-to-Spend" },
  { verb: "Schedule", screen: "bills", tabLabel: "Bills by voice" },
  { verb: "Verify", screen: "checkin", tabLabel: "Cash check-in" },
];

export const FlovaHero: React.FC = () => {
  const navigate = useNavigate();
  const [slotIdx, setSlotIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  // Vela-style single clock cycling through verbs + matching real app phone screens
  useEffect(() => {
    if (paused) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => {
      setSlotIdx((i) => (i + 1) % HERO_SLOTS.length);
    }, 3400);
    return () => window.clearInterval(id);
  }, [paused]);

  const active = HERO_SLOTS[slotIdx];

  const scrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <section className="relative overflow-hidden min-h-[calc(100svh-64px)] flex items-center py-8 sm:py-12 bg-gradient-to-b from-[#F4F6F0] via-[#FAF7F2] to-[#FAF7F2]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
          {/* Left Column: Vela-inspired cycling verb headline + CTAs */}
          <div className="lg:col-span-7 text-center lg:text-left space-y-6 flova-hero-enter">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0F5C4C]/10 border border-[#0F5C4C]/20 text-[#0F5C4C] text-xs sm:text-sm font-semibold">
              <span>Built for India&apos;s 12M+ delivery partners &amp; irregular earners</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-black text-[#16181D] tracking-tight leading-[1.08]">
              <span key={active.verb} className="flova-verb-enter text-[#0F5C4C] mr-3">
                {active.verb}
              </span>
              <span>your money,</span>
              <br className="hidden sm:block" />
              <span>on your terms.</span>
            </h1>

            <p className="text-base sm:text-lg text-[#4A524C] max-w-2xl mx-auto lg:mx-0 font-normal leading-relaxed">
              Swiggy, Zomato, Uber, Ola, or freelance? Speak your day in your language, keep customer COD separate, and protect your rent and bike EMI with <strong>confirmed cash math</strong>.
            </p>

            {/* Quick screen switcher pills */}
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2 pt-1" role="tablist" aria-label="Preview FLOVA app screens">
              {HERO_SLOTS.map((s, idx) => {
                const selected = idx === slotIdx;
                return (
                  <button
                    key={s.screen}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setPaused(true);
                      setSlotIdx(idx);
                    }}
                    className={`flova-btn-motion px-3.5 py-1.5 rounded-full text-xs font-bold border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4C] ${
                      selected
                        ? "bg-[#0F5C4C] text-white border-[#0F5C4C] shadow-xs"
                        : "bg-white text-[#4A524C] border-[#E5E2DC] hover:border-[#0F5C4C]/40"
                    }`}
                  >
                    {s.tabLabel}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-4 pt-1">
              <button
                type="button"
                onClick={() => navigate("/signup")}
                className="flova-btn-motion w-full sm:w-auto px-8 py-3.5 rounded-xl bg-[#0F5C4C] hover:bg-[#0c4a3d] text-white font-bold text-base shadow-md hover:shadow-lg active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4C] focus-visible:ring-offset-2"
              >
                <span>Start your free runway</span>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => scrollTo("how-it-works")}
                className="flova-btn-motion w-full sm:w-auto px-6 py-3.5 rounded-xl bg-white hover:bg-[#F4F6F0] text-[#16181D] font-bold text-base border border-[#E5E2DC] shadow-xs active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4C] focus-visible:ring-offset-2"
              >
                See how it works
              </button>
            </div>

            <div className="pt-1 flex flex-wrap items-center justify-center lg:justify-start gap-6 text-xs text-[#5A635B] font-medium">
              <span className="inline-flex items-center gap-1.5">
                <svg className="w-4 h-4 text-[#0F5C4C]" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                No bank passwords or UPI PINs
              </span>
              <span className="inline-flex items-center gap-1.5">
                <svg className="w-4 h-4 text-[#0F5C4C]" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                Integer paise math, zero AI guesses
              </span>
              <span className="inline-flex items-center gap-1.5">
                <svg className="w-4 h-4 text-[#0F5C4C]" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                Android APK &amp; mobile PWA
              </span>
            </div>
          </div>

          {/* Right Column: Real Phone-Sized FLOVA App UI with 3D Tilt + Orbiting Ring */}
          <div
            className="lg:col-span-5 flex justify-center flova-hero-enter-delay-1 relative"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
          >
            <svg
              className="pointer-events-none absolute -top-8 -right-4 w-40 h-40 text-[#0F5C4C]/15 flova-orbit-slow"
              viewBox="0 0 160 160"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="80" cy="80" r="68" stroke="currentColor" strokeWidth="1.25" className="flova-flow-dash" />
              <circle cx="80" cy="12" r="4" fill="#0F5C4C" fillOpacity="0.35" />
            </svg>

            <Tilt3D maxDeg={7} className="relative flex justify-center">
              <div
                aria-hidden="true"
                className="flova-float-3d hidden sm:flex absolute -top-3 -right-3 z-20 w-11 h-11 rounded-2xl bg-[#0F5C4C] text-white font-black text-lg items-center justify-center shadow-[0_12px_24px_rgba(15,92,76,0.28)] border border-white/20"
              >
                ₹
              </div>
              <PhoneAppPreview mode={active.screen} />
            </Tilt3D>
          </div>
        </div>
      </div>
    </section>
  );
};
