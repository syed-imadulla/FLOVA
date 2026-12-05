import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Tilt3D, useScrollProgress } from "./motion";
import { PhoneAppPreview, type PhoneScreenMode } from "./PhoneAppPreview";

interface HeroSlot {
  label: string;
  screen: PhoneScreenMode;
  specTopLeft: string;
  specSubLeft: string;
}

const HERO_SLOTS: HeroSlot[] = [
  {
    label: "Tell me your day",
    screen: "voice",
    specTopLeft: "Voice-First · 10+ Languages",
    specSubLeft: "Speak your day in seconds",
  },
  {
    label: "Safe-to-Spend",
    screen: "home",
    specTopLeft: "Confirmed Cash Only",
    specSubLeft: "COD & pending payouts separated",
  },
  {
    label: "Bills by voice",
    screen: "bills",
    specTopLeft: "Repeating Bills & EMIs",
    specSubLeft: "Pre-filled by voice, saved by you",
  },
  {
    label: "Cash check-in",
    screen: "checkin",
    specTopLeft: "Wallet + Bank Baseline",
    specSubLeft: "Integer paise, zero bank login",
  },
];

export const FlovaHero: React.FC = () => {
  const navigate = useNavigate();
  const heroRef = useRef<HTMLElement | null>(null);
  const progress = useScrollProgress(heroRef);
  const [slotIdx, setSlotIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (progress > 0.25 && paused) setPaused(false);
  }, [progress, paused]);

  useEffect(() => {
    if (paused) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let intervalId = 0;
    // Advance the first screen briskly on initial load, then cycle every 2.0s
    const firstId = window.setTimeout(() => {
      setSlotIdx((i) => (i + 1) % HERO_SLOTS.length);
      intervalId = window.setInterval(() => {
        setSlotIdx((i) => (i + 1) % HERO_SLOTS.length);
      }, 2000);
    }, 900);
    return () => {
      window.clearTimeout(firstId);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [paused]);

  const active = HERO_SLOTS[slotIdx];
  const wordmarkTransform = `translate3d(0, ${(progress * -36).toFixed(1)}px, 0) scale(${(1 + progress * 0.04).toFixed(3)})`;
  const phoneScrollTransform = `translate3d(0, ${(progress * -22).toFixed(1)}px, 0)`;

  return (
    <section
      ref={heroRef}
      className="lg:sticky lg:top-0 z-[10] relative overflow-hidden min-h-[100svh] flex flex-col justify-between pt-24 pb-8 px-5 sm:px-8 lg:px-12 bg-[#FAF7F2]"
    >
      {/* Balanced studio key-light gradient */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_60%_at_50%_44%,rgba(15,92,76,0.08)_0%,rgba(238,244,236,0.45)_46%,transparent_78%)]"
      />

      {/* Top Pinned Corner Specs (Desktop) */}
      <div className="relative z-20 mx-auto w-full max-w-7xl flex items-start justify-between gap-4">
        <div key={active.specTopLeft} className="flova-panel-enter">
          <div className="text-xs sm:text-sm font-bold text-[#16181D]">{active.specTopLeft}</div>
          <div className="text-[11px] sm:text-xs text-[#5A635B] mt-0.5">{active.specSubLeft}</div>
        </div>
        <div className="text-right">
          <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#16181D]">₹0 Passwords</div>
          <div className="text-[11px] sm:text-xs text-[#5A635B] mt-0.5">Deterministic paise math</div>
        </div>
      </div>

      {/* Center Stage: Edge-to-Edge Bold Typeface + Dead-Center Floating Phone Overlapping It */}
      <div className="relative flex-1 flex items-center justify-center my-2">
        {/* 1. Scale 1 bold typeface, edge-to-edge */}
        <h1
          aria-label="FLOVA — Every rupee has a story"
          style={{ transform: wordmarkTransform, opacity: Math.max(0.25, 1 - progress * 0.7) }}
          className="pointer-events-none select-none w-full text-center font-black uppercase tracking-[-0.045em] leading-[0.84] text-[#16181D]/[0.09] text-[24vw] sm:text-[22vw] lg:text-[21vw] transition-opacity duration-150 will-change-transform"
        >
          FLOVA
        </h1>

        {/* 2. Float the product dead center, overlapping the headline for real depth */}
        <div
          style={{ transform: phoneScrollTransform }}
          className="absolute inset-0 flex flex-col items-center justify-center z-10 will-change-transform pointer-events-none"
        >
          <div
            className="flova-hero-float relative pointer-events-auto"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
          >
            <Tilt3D maxDeg={7} className="relative">
              <PhoneAppPreview mode={active.screen} compact />
              {/* 6. Subtle metallic light sweep */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[2.2rem] overflow-hidden"
              >
                <div className="flova-sheen-sweep absolute -inset-y-10 left-0 w-24 bg-gradient-to-r from-transparent via-white/35 to-transparent" />
              </div>
            </Tilt3D>
          </div>
          {/* 3. Grounded shadow directly beneath the floating phone */}
          <div
            aria-hidden="true"
            className="mt-3 w-44 h-4 rounded-full bg-[#16181D]/20 blur-md"
          />
        </div>
      </div>

      {/* Bottom: Corner Specs + One Frosted Glass Dock (Zero Clutter) */}
      <div className="relative z-20 mx-auto w-full max-w-7xl flex flex-col lg:grid lg:grid-cols-[1fr_auto_1fr] items-center gap-4">
        <div className="hidden lg:block justify-self-start text-left">
          <div className="text-sm font-bold text-[#16181D]">Adaptive Gig Profiles</div>
          <div className="text-xs text-[#5A635B] mt-0.5">Mechanics, plumbers, drivers, freelancers &amp; delivery</div>
        </div>

        {/* 5. One frosted glass dock (mathematically dead-center on desktop) */}
        <div
          role="tablist"
          aria-label="Preview FLOVA app screens"
          className="justify-self-center flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-[#E5E2DC] bg-white/80 backdrop-blur-xl p-1.5 shadow-[0_12px_36px_rgba(22,24,29,0.10)]"
        >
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
                className={`flova-btn-motion rounded-full px-3 sm:px-3.5 py-2 text-[11.5px] sm:text-xs font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4C] ${
                  selected
                    ? "bg-[#16181D] text-white"
                    : "text-[#4A524C] hover:text-[#16181D] hover:bg-black/[0.04]"
                }`}
              >
                {s.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => navigate("/signup")}
            className="flova-btn-motion rounded-full bg-[#0F5C4C] hover:bg-[#0c4a3d] text-white px-4 sm:px-5 py-2 text-[11.5px] sm:text-xs font-bold shadow-xs active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4C]"
          >
            Start free runway →
          </button>
        </div>

        <div className="hidden lg:block justify-self-end text-right">
          <div className="text-sm font-bold font-mono tabular-nums text-[#16181D]">v2.0.0 · India</div>
          <div className="text-xs text-[#5A635B] mt-0.5">Android APK &amp; mobile PWA</div>
        </div>
      </div>
    </section>
  );
};
