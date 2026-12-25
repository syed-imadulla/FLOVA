import React, { useEffect, useRef, useState } from "react";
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
    specTopLeft: "Voice-First · 5 Languages",
    specSubLeft: "Speak your day in seconds",
  },
  {
    label: "Safe-to-Spend",
    screen: "home",
    specTopLeft: "Confirmed Cash Only",
    specSubLeft: "Customer money & pending payouts separated",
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
  {
    label: "Widgets",
    screen: "widgets",
    specTopLeft: "Home Screen Widgets",
    specSubLeft: "Tap Speak without opening the app",
  },
];

export const FlovaHero: React.FC = () => {
  const heroRef = useRef<HTMLElement | null>(null);
  const progress = useScrollProgress(heroRef);
  const [slotIdx, setSlotIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hidden, setHidden] = useState(() =>
    typeof document !== "undefined" ? document.visibilityState === "hidden" : false
  );
  const [timerResetKey, setTimerResetKey] = useState(0);
  const hasCycledRef = useRef(false);

  useEffect(() => {
    const onVisibilityChange = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  useEffect(() => {
    if (progress > 0.25 && paused) setPaused(false);
  }, [progress, paused]);

  useEffect(() => {
    if (paused || hidden) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let intervalId = 0;
    let firstId = 0;
    const advance = () => {
      hasCycledRef.current = true;
      setSlotIdx((i) => (i + 1) % HERO_SLOTS.length);
    };

    if (!hasCycledRef.current) {
      // First change after 3.5s on initial load, then cycle every 5s
      firstId = window.setTimeout(() => {
        advance();
        intervalId = window.setInterval(advance, 5000);
      }, 3500);
    } else {
      // Restart full 5s cycle after pill click, hover leave, or tab becoming visible
      intervalId = window.setInterval(advance, 5000);
    }
    return () => {
      if (firstId) window.clearTimeout(firstId);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [paused, hidden, timerResetKey]);

  const active = HERO_SLOTS[slotIdx];
  const wordmarkTransform = `translate3d(0, ${(progress * -36).toFixed(1)}px, 0) scale(${(1 + progress * 0.04).toFixed(3)})`;
  const phoneScrollTransform = `translate3d(0, ${(progress * -22).toFixed(1)}px, 0)`;

  return (
    <section
      ref={heroRef}
      className="lg:sticky lg:top-0 z-[10] relative overflow-hidden min-h-[100svh] flex flex-col justify-between pt-24 pb-8 px-5 sm:px-8 lg:px-12 bg-[#FBF6EC]"
    >
      {/* Balanced studio key-light gradient */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_60%_at_50%_44%,rgba(11,93,79,0.08)_0%,rgba(238,244,236,0.45)_46%,transparent_78%)]"
      />

      {/* Top Pinned Corner Specs (Desktop) */}
      <div className="relative z-20 mx-auto w-full max-w-7xl flex items-start justify-between gap-4">
        <div key={active.specTopLeft} className="flova-panel-enter">
          <div className="text-xs sm:text-sm font-bold text-[#1F1A14]">{active.specTopLeft}</div>
          <div className="text-[11px] sm:text-xs text-[#5E554A] mt-0.5">{active.specSubLeft}</div>
        </div>
        <div className="text-right">
          <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#1F1A14]">₹0 Passwords</div>
          <div className="text-[11px] sm:text-xs text-[#5E554A] mt-0.5">Exact calculations down to the last rupee</div>
        </div>
      </div>

      {/* Center Stage: Edge-to-Edge Bold Typeface + Dead-Center Floating Phone Overlapping It */}
      <div className="relative flex-1 min-h-[min(62svh,520px)] lg:min-h-0 flex flex-col lg:flex-row items-center justify-center my-2">
        {/* Value proposition: above the phone on small screens, beside it on desktop */}
        <div className="relative z-20 mt-4 lg:mt-0 max-w-md text-center lg:text-left lg:absolute lg:top-1/2 lg:-translate-y-1/2 lg:left-[max(0px,calc((100%-80rem)/2))] lg:max-w-[min(28vw,360px)]">
          <p className="text-2xl sm:text-3xl lg:text-4xl font-black tracking-tight leading-[1.08] text-[#1F1A14]">
            Every rupee has a story. FLOVA remembers.
          </p>
          <p className="mt-2.5 text-sm sm:text-base text-[#5E554A] leading-relaxed">
            Say your day in your own language. FLOVA keeps customer money apart and shows what you can really spend today.
          </p>
          <a
            href="#install"
            className="flova-btn-motion mt-4 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0B5D4F] text-white font-bold text-sm shadow-lg hover:bg-[#08483D] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] focus-visible:ring-offset-2"
          >
            Get the Android app
          </a>
        </div>

        {/* 1. Scale 1 bold typeface, edge-to-edge */}
        <h1
          aria-label="FLOVA — Every rupee has a story"
          style={{ transform: wordmarkTransform, opacity: Math.max(0.25, 1 - progress * 0.7) }}
          className="pointer-events-none select-none absolute lg:static inset-x-0 text-center font-black uppercase tracking-[-0.045em] leading-[0.84] text-[#1F1A14]/[0.09] text-[24vw] sm:text-[22vw] lg:text-[21vw] transition-opacity duration-150 will-change-transform"
        >
          FLOVA
        </h1>

        {/* 2. Float the product dead center, overlapping the headline for real depth */}
        <div
          style={{ transform: phoneScrollTransform }}
          className="relative h-[516px] sm:h-[606px] lg:h-auto lg:absolute lg:inset-0 flex flex-col items-center justify-center z-10 will-change-transform pointer-events-none"
        >
          <div
            className="flova-hero-float relative pointer-events-auto origin-center scale-[0.68] sm:scale-[0.80] lg:scale-100"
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
            className="mt-3 w-44 h-4 rounded-full bg-[#1F1A14]/20 blur-md"
          />
        </div>
      </div>

      {/* Bottom: Corner Specs + One Frosted Glass Dock (Zero Clutter) */}
      <div className="relative z-20 mx-auto w-full max-w-7xl flex flex-col lg:grid lg:grid-cols-[1fr_auto_1fr] items-center gap-4">
        <div className="hidden lg:block justify-self-start text-left">
          <div className="text-sm font-bold text-[#1F1A14]">Adaptive Gig Profiles</div>
          <div className="text-xs text-[#5E554A] mt-0.5">Mechanics, plumbers, tailors, drivers &amp; freelancers</div>
        </div>

        {/* 5. One frosted glass dock (mathematically dead-center on desktop) */}
        <div
          role="tablist"
          aria-label="Preview FLOVA app screens"
          className="justify-self-center flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-[#EADFCB] bg-white/80 backdrop-blur-xl p-1.5 shadow-[0_12px_36px_rgba(31,26,20,0.10)]"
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
                  hasCycledRef.current = true;
                  setSlotIdx(idx);
                  setPaused(false);
                  setTimerResetKey((k) => k + 1);
                }}
                className={`flova-btn-motion rounded-full px-3 sm:px-3.5 py-2 text-[11.5px] sm:text-xs font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] ${
                  selected
                    ? "bg-[#1F1A14] text-white"
                    : "text-[#3D352B] hover:text-[#1F1A14] hover:bg-black/[0.04]"
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>

        <div className="hidden lg:block justify-self-end text-right">
          <div className="text-sm font-bold font-mono tabular-nums text-[#1F1A14]">v2.10.0 · India</div>
          <div className="text-xs text-[#5E554A] mt-0.5">Android app · free APK</div>
        </div>
      </div>
    </section>
  );
};
