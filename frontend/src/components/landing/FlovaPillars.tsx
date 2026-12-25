import React, { useRef } from "react";
import { MaskReveal, useScrollProgress, useSettledAtTop } from "./motion";

const PILLARS = [
  {
    id: "confirmed-cash",
    badge: "01",
    tag: "Confirmed Cash",
    title: "Spend Only What Is Actually Settled",
    description:
      "Weekly platform bonuses and promised incentives aren't cash in your hand yet. FLOVA calculates your daily runway strictly from verified wallet cash and settled bank balances.",
    detail: "Wallet + bank check-ins stay grounded in real rupees.",
    accent: "bg-brand-50 border-brand-200 text-[#0B5D4F]",
    icon: (
      <svg className="w-6 h-6 text-[#0B5D4F]" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
      </svg>
    ),
  },
  {
    id: "cod-ringfence",
    badge: "02",
    tag: "Customer Money Ringfencing",
    title: "Keep Customer Money Out of Your Daily Budget",
    description:
      "When a customer's advance, parts money or cash you collect for a company sits in the same pocket as your own earnings, it is easy to spend money that isn't yours. FLOVA keeps it separate so the day you pay it back never catches you short.",
    detail: "Always kept separate, protected, and ready when you need to pay it back.",
    accent: "bg-haldi-50 border-haldi-200 text-haldi-900",
    icon: (
      <svg className="w-6 h-6 text-haldi-800" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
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
  {
    id: "slow-week-money",
    badge: "05",
    tag: "Good Week, Lean Week",
    title: "Save in Good Weeks, Stop Borrowing in Lean Ones",
    description:
      "FLOVA learns your normal week from your own earnings. After a good week it suggests keeping part of the extra as slow-week money and paying back some udhaar; in a short week it offers that money first, so the borrow-repay loop breaks.",
    detail: "Learned from your real swings—nothing moves without your tap.",
    accent: "bg-brand-50 border-brand-200 text-[#0B5D4F]",
    icon: (
      <svg className="w-6 h-6 text-[#0B5D4F]" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 17l6-6 4 4 8-8M14 7h7v7" />
      </svg>
    ),
  },
];

export const FlovaPillars: React.FC = () => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const progress = useScrollProgress(sectionRef);
  const settled = useSettledAtTop(sectionRef);
  // Complete all card transitions within the first 140svh of the 240svh net scroll
  const deckProgress = Math.min(1, progress * (240 / 140));

  return (
    <section
      ref={sectionRef}
      id="features"
      className={`relative z-[11] bg-[#0B5D4F] text-white min-h-[100svh] lg:h-[340svh] lg:-mb-[100svh] shadow-[0_-20px_50px_rgba(31,26,20,0.18)] transition-[border-radius] duration-200 ${
        settled ? "rounded-t-none" : "rounded-t-2xl sm:rounded-t-3xl"
      }`}
    >
      <div className="lg:sticky lg:top-0 lg:h-[100svh] flex flex-col justify-center py-16 lg:pt-20 lg:pb-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
          {/* Top: Always-visible header inside pinned stage */}
          <div className="text-center max-w-3xl mx-auto mb-8 lg:mb-10">
            <span className="text-xs font-bold text-brand-100 block mb-1.5">
              The FLOVA difference
            </span>
            <MaskReveal
              lines={["Financial Guardrails Built for the Real World"]}
              className="text-2xl sm:text-4xl font-black text-white tracking-tight leading-tight"
            />
            <p className="mt-2.5 text-xs sm:text-sm text-brand-100/90 max-w-2xl mx-auto leading-relaxed">
              Monthly salary apps break when every week looks different. FLOVA builds five guardrails around irregular cash flow—so customer money, pending payouts, upcoming EMIs and lean weeks never catch you out.
            </p>
          </div>

          {/* Desktop: Two-pile card deck — Top Pile (overlapped) + Bottom Pile (waiting stack 02, 03, 04) */}
          <div className="hidden lg:block relative max-w-3xl mx-auto h-[465px]">
            {(() => {
              const seg = (s: number, e: number) => Math.min(1, Math.max(0, (deckProgress - s) / (e - s)));
              // One move per card after the first, with a resting plateau between moves so each card
              // can be read (for 4 cards: 0..0.22, 0.36..0.58, 0.72..0.94).
              const moves = PILLARS.length - 1;
              const period = 0.94 / (moves - 1 + 0.611);
              const move = period * 0.611;
              let stage = 0;
              for (let i = 0; i < moves; i += 1) stage += seg(i * period, i * period + move);
              return PILLARS.map((p, idx) => {
                const t = idx === 0 ? 1 : Math.min(1, Math.max(0, stage - (idx - 1)));
                const bottomDepth = idx === 0 ? 0 : Math.max(0, idx - 1 - stage);
                const topY = idx * 10;
                const bottomY = 232 + bottomDepth * 10;
                const yOffset = idx === 0 ? 0 : bottomY * (1 - t) + topY * t;
                const topDepth = Math.max(0, Math.min(PILLARS.length - 1, stage) - idx);
                const scale = t === 1 ? 1 - topDepth * 0.012 : 1 - bottomDepth * 0.015 * (1 - t);
                const zIndex = idx === 0 ? 20 : stage > idx - 1 ? 20 + idx : 10 - idx;
                return (
                  <div
                    key={p.id}
                    style={{
                      transform: `translate3d(0, ${yOffset.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`,
                      zIndex,
                    }}
                    className="absolute inset-x-0 top-0 bg-[#FBF6EC] text-[#1F1A14] rounded-3xl p-7 border border-[#EADFCB] shadow-[0_18px_48px_rgba(31,26,20,0.30)] will-change-transform"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 mb-3.5 border-b border-[#EADFCB]">
                      <div className="flex items-center gap-2.5">
                        <span className="text-xs font-black font-mono tabular-nums px-2.5 py-1 rounded-lg bg-[#0B5D4F] text-white">
                          {p.badge}
                        </span>
                        <h3 className="text-xl font-black text-[#1F1A14]">{p.title}</h3>
                      </div>
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${p.accent}`}>
                        {p.tag}
                      </span>
                    </div>

                    <div className="flex items-start justify-between gap-5">
                      <div className="space-y-2">
                        <p className="text-sm text-[#3D352B] leading-relaxed">
                          {p.description}
                        </p>
                        <p className="text-xs font-semibold text-[#0B5D4F]">
                          {p.detail}
                        </p>
                      </div>
                      <div className="w-12 h-12 rounded-2xl bg-white border border-[#EADFCB] shadow-xs flex items-center justify-center shrink-0">
                        {p.icon}
                      </div>
                    </div>
                  </div>
                );
              });
            })()}
          </div>

          {/* Mobile/tablet: Clean vertical card list */}
          <div className="lg:hidden space-y-4">
            {PILLARS.map((p) => (
              <div
                key={p.id}
                className="bg-[#FBF6EC] text-[#1F1A14] rounded-2xl p-5 border border-[#EADFCB] shadow-md"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-[#EADFCB]">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black font-mono px-2 py-0.5 rounded-md bg-[#0B5D4F] text-white">
                      {p.badge}
                    </span>
                    <h3 className="text-base font-black text-[#1F1A14]">{p.title}</h3>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${p.accent}`}>
                    {p.tag}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#3D352B] leading-relaxed">{p.description}</p>
                <p className="mt-2 text-xs font-semibold text-[#0B5D4F]">{p.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
