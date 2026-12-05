import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Tilt3D } from "./motion";

type HeroScenarioId = "day" | "cod" | "bill";

interface HeroScenario {
  id: HeroScenarioId;
  tab: string;
  badge: string;
  quote: string;
  headline: string;
  subline: string;
  rows: Array<{ label: string; meta: string; amount: string; tone: "emerald" | "amber" | "slate" }>;
  footer: string;
}

const SCENARIOS: HeroScenario[] = [
  {
    id: "day",
    tab: "Tell me your day",
    badge: "Voice batch review",
    quote: "“Earned 1200 from Swiggy, petrol 200, lunch 80”",
    headline: "5 Days Safe",
    subline: "Spoken in 6 seconds · 3 items staged for your confirmation",
    rows: [
      { label: "Swiggy earnings", meta: "Confirmed income · Today", amount: "+₹1,200", tone: "emerald" },
      { label: "Petrol (Work)", meta: "Work expense · Fuel", amount: "−₹200", tone: "slate" },
      { label: "Lunch", meta: "Living expense · Food", amount: "−₹80", tone: "slate" },
    ],
    footer: "Nothing saves until you tap Confirm on /add",
  },
  {
    id: "cod",
    tab: "COD ringfence",
    badge: "Custodial cash isolated",
    quote: "“Collected 1,500 COD, 2,750 is mine in wallet”",
    headline: "₹2,750 Spendable",
    subline: "Customer COD never inflates your daily runway",
    rows: [
      { label: "Confirmed personal cash", meta: "Wallet & bank · Yours", amount: "₹2,750", tone: "emerald" },
      { label: "Customer COD collected", meta: "Not yours · Owed to platform", amount: "₹1,500", tone: "amber" },
      { label: "Friday payout (expected)", meta: "Excluded until settled", amount: "₹3,400", tone: "slate" },
    ],
    footer: "Zero accidental spending of company cash",
  },
  {
    id: "bill",
    tab: "Bills by voice",
    badge: "Pre-filled for review",
    quote: "“Rent 3000 every month on the 5th”",
    headline: "Rent Protected",
    subline: "Upcoming commitment deducted from safe-to-spend",
    rows: [
      { label: "Room rent", meta: "Repeats every month · 5th", amount: "₹3,000", tone: "emerald" },
      { label: "Bike EMI", meta: "Debt · Due 10th", amount: "₹2,800", tone: "amber" },
      { label: "Safe daily burn", meta: "After bills & buffer", amount: "₹450 / day", tone: "slate" },
    ],
    footer: "Check details and tap Save when ready",
  },
];

export const FlovaHero: React.FC = () => {
  const navigate = useNavigate();
  const [active, setActive] = useState<HeroScenarioId>("day");
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => {
      setActive((cur) => {
        const idx = SCENARIOS.findIndex((s) => s.id === cur);
        return SCENARIOS[(idx + 1) % SCENARIOS.length].id;
      });
    }, 5200);
    return () => window.clearInterval(id);
  }, [paused]);

  const scenario = SCENARIOS.find((s) => s.id === active) ?? SCENARIOS[0];

  const scrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <section className="relative overflow-hidden pt-12 pb-20 sm:pt-16 sm:pb-24 bg-gradient-to-b from-[#F4F6F0] via-[#FAF7F2] to-[#FAF7F2]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
          {/* Left Column: Value Proposition & Primary Actions */}
          <div className="lg:col-span-7 text-center lg:text-left space-y-6 flova-hero-enter">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0F5C4C]/10 border border-[#0F5C4C]/20 text-[#0F5C4C] text-xs sm:text-sm font-semibold">
              <span>Built for India&apos;s 12M+ delivery partners &amp; irregular earners</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-black text-[#16181D] tracking-tight leading-[1.1]">
              Every Rupee Has a Story.{" "}
              <span className="text-[#0F5C4C]">Know What&apos;s Safe to Spend.</span>
            </h1>

            <p className="text-base sm:text-lg text-[#4A524C] max-w-2xl mx-auto lg:mx-0 font-normal leading-relaxed">
              Swiggy, Zomato, Uber, Ola, or freelance? Speak your day in your language, keep customer COD separate, and protect your rent and bike EMI with <strong>confirmed cash math</strong>.
            </p>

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

            <div className="pt-2 flex flex-wrap items-center justify-center lg:justify-start gap-6 text-xs text-[#5A635B] font-medium">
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

          {/* Right Column: Interactive 3D-Tilted Live Product Simulator */}
          <div
            className="lg:col-span-5 flex justify-center flova-hero-enter-delay-1 relative"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
          >
            {/* Subtle 2D SVG orbiting ring + flow line behind the 3D card */}
            <svg
              className="pointer-events-none absolute -top-8 -right-6 w-40 h-40 text-[#0F5C4C]/15 flova-orbit-slow"
              viewBox="0 0 160 160"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="80" cy="80" r="68" stroke="currentColor" strokeWidth="1.25" className="flova-flow-dash" />
              <circle cx="80" cy="12" r="4" fill="#0F5C4C" fillOpacity="0.35" />
            </svg>

            <Tilt3D maxDeg={7} className="w-full max-w-md relative">
              {/* Floating 3D ₹ emblem */}
              <div
                aria-hidden="true"
                className="flova-float-3d hidden sm:flex absolute -top-4 -right-3 z-20 w-11 h-11 rounded-2xl bg-[#0F5C4C] text-white font-black text-lg items-center justify-center shadow-[0_12px_24px_rgba(15,92,76,0.28)] border border-white/20"
              >
                ₹
              </div>

              <div className="w-full bg-white rounded-3xl p-5 sm:p-6 shadow-[0_22px_54px_rgba(22,24,29,0.10)] border border-[#E5E2DC]">
                {/* Interactive Scenario Switcher */}
                <div className="flex items-center gap-1 p-1 rounded-xl bg-[#FAF7F2] border border-[#E5E2DC] mb-4" role="tablist" aria-label="FLOVA live scenarios">
                  {SCENARIOS.map((s) => {
                    const selected = s.id === active;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => {
                          setPaused(true);
                          setActive(s.id);
                        }}
                        className={`flova-btn-motion flex-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4C] ${
                          selected
                            ? "bg-[#0F5C4C] text-white shadow-xs"
                            : "text-[#4A524C] hover:text-[#16181D]"
                        }`}
                      >
                        {s.tab}
                      </button>
                    );
                  })}
                </div>

                <div key={scenario.id} className="flova-panel-enter">
                  {/* Spoken / Input Strip */}
                  <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-[#FAF7F2] border border-[#E5E2DC] mb-4">
                    <div className="flex items-center gap-[2.5px] h-4 shrink-0" aria-hidden="true">
                      {[0, 1, 2, 3, 4].map((bar) => (
                        <span
                          key={bar}
                          className="w-[2.5px] h-full rounded-full bg-[#0F5C4C] flova-voice-bar"
                          style={{ animationDelay: `${bar * 120}ms` }}
                        />
                      ))}
                    </div>
                    <p className="text-xs font-medium text-[#16181D] truncate">{scenario.quote}</p>
                  </div>

                  {/* Headline Metric Card (elevated 3D layer) */}
                  <div className="flova-tilt-layer-2 p-4 rounded-2xl bg-[#0F5C4C]/10 border border-[#0F5C4C]/20 mb-4">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] font-bold text-[#0F5C4C]">FLOVA Runway Engine</span>
                      <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#0F5C4C] text-white">
                        {scenario.badge}
                      </span>
                    </div>
                    <div className="text-2xl font-black text-[#0F5C4C] font-mono tabular-nums">
                      {scenario.headline}
                    </div>
                    <p className="text-[11.5px] text-[#4A524C] mt-1">{scenario.subline}</p>
                  </div>

                  {/* Segregated Rows (mid 3D layer) */}
                  <div className="flova-tilt-layer-1 space-y-2.5">
                    {scenario.rows.map((row) => {
                      const toneClasses =
                        row.tone === "emerald"
                          ? "border-emerald-200 bg-emerald-50/50 text-emerald-950"
                          : row.tone === "amber"
                            ? "border-amber-200 bg-amber-50/60 text-amber-950"
                            : "border-[#E5E2DC] bg-[#FAF7F2]/60 text-[#16181D]";
                      return (
                        <div
                          key={row.label}
                          className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 ${toneClasses}`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold truncate">{row.label}</div>
                            <div className="text-[11px] opacity-75 truncate">{row.meta}</div>
                          </div>
                          <span className="text-sm font-black font-mono tabular-nums shrink-0">
                            {row.amount}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <p className="mt-3.5 text-center text-[11px] font-medium text-[#5D6B66]">
                    {scenario.footer}
                  </p>
                </div>
              </div>
            </Tilt3D>
          </div>
        </div>
      </div>
    </section>
  );
};
