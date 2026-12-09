import React, { useRef } from "react";
import { MaskReveal, Reveal, useSettledAtTop } from "./motion";

export const FlovaUserStories: React.FC = () => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const settled = useSettledAtTop(wrapRef);
  const stories = [
    {
      name: "Ravi Kumar",
      city: "Bengaluru (Koramangala)",
      role: "Two-Wheeler Mechanic",
      platform: "Independent Garage",
      avatarBg: "bg-brand-700",
      initial: "R",
      quote:
        "Parts money from customers sits in the same pocket as my labour earnings. FLOVA keeps supplier and parts money separate so I never spend shop cash by mistake.",
      highlight: "Protected ₹2,500 in spare-parts cash",
    },
    {
      name: "Sunita Murthy",
      city: "Hyderabad (Hitec City)",
      role: "Ride & Auto Partner",
      platform: "Uber & Rapido",
      avatarBg: "bg-brand-700",
      initial: "S",
      quote:
        "My daily CNG and vehicle rental costs ₹650. FLOVA tells me on Tuesday afternoon whether my current cash will survive until Friday's payout. No more borrowing emergency hand loans with interest.",
      highlight: "Knows cash horizon 4 days ahead",
    },
    {
      name: "Arjun Patil",
      city: "Pune (Viman Nagar)",
      role: "Plumber & Field Technician",
      platform: "Urban Company & Local Calls",
      avatarBg: "bg-ink-soft",
      initial: "A",
      quote:
        "My tool EMI of ₹3,400 hits on the 10th. FLOVA deducts upcoming bills from my daily spending runway—when I see a yellow warning, I take two extra evening repair calls.",
      highlight: "Protected tool EMI with zero missed payments",
    },
  ];

  return (
    <div ref={wrapRef} id="stories" className="relative z-[15] lg:h-[235svh] lg:-mb-[100svh]">
      <section
        className={`lg:sticky lg:top-0 min-h-[100svh] flex items-center py-14 sm:py-16 lg:pt-20 lg:pb-6 bg-[#E3F1EC] shadow-[0_-20px_50px_rgba(31,26,20,0.08)] transition-[border-radius] duration-200 ${
          settled ? "rounded-t-none" : "rounded-t-2xl sm:rounded-t-3xl"
        }`}
      >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <Reveal className="text-center max-w-3xl mx-auto mb-5 lg:mb-6">
          <span className="inline-block px-3 py-1 rounded-full bg-white border border-[#EADFCB] text-[#3D352B] text-xs font-semibold mb-2">
            Illustrative personas derived from Indian gig research
          </span>
          <MaskReveal
            lines={["Built from Real Field Stories", "Across Indian Cities"]}
            className="text-2xl sm:text-3xl lg:text-[2rem] font-black text-[#1F1A14] tracking-tight leading-tight"
          />
          <p className="mt-2 text-sm sm:text-base text-[#3D352B]">
            Representative scenarios modeled on everyday Indian gig workers, from mechanics to plumbers, showing how FLOVA prevents cash traps.
          </p>
        </Reveal>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-6">
          {stories.map((s, idx) => (
            <Reveal key={s.name} delayMs={idx * 80} className="h-full">
              <div className="flova-card-motion h-full bg-white rounded-3xl p-5 lg:p-6 border border-[#EADFCB] shadow-xs hover:shadow-md hover:border-[#0B5D4F]/30 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-3 mb-3">
                    <div className={`w-10 h-10 rounded-full ${s.avatarBg} text-white flex items-center justify-center font-bold text-sm shadow-xs shrink-0`}>
                      {s.initial}
                    </div>
                    <div>
                      <h3 className="text-sm lg:text-base font-bold text-[#1F1A14] leading-snug">
                        {s.name}
                      </h3>
                      <div className="text-xs text-[#5E554A]">
                        {s.role} · {s.city}
                      </div>
                    </div>
                  </div>

                  <span className="inline-block px-2.5 py-0.5 rounded text-[11px] font-semibold bg-[#FBF6EC] text-[#3D352B] border border-[#EADFCB] mb-2.5">
                    {s.platform}
                  </span>

                  <p className="text-[13px] lg:text-sm text-[#3D352B] leading-relaxed">
                    &ldquo;{s.quote}&rdquo;
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-[#F5EEE0] flex items-center gap-2 text-xs font-bold text-[#0B5D4F]">
                  <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <span>{s.highlight}</span>
                </div>
              </div>
            </Reveal>
          ))}
        </div>

        {/* Adaptive trade coverage strip */}
        <Reveal delayMs={200} className="mt-4 lg:mt-5 grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { trade: "Mechanics & Garages", focus: "Spare-parts cash vs labour margin" },
            { trade: "Plumbers & Electricians", focus: "Tool EMIs & site-visit expenses" },
            { trade: "Tailors & Home Services", focus: "Customer advances & material costs" },
            { trade: "Freelancers & Vendors", focus: "Pending invoices & UPI stall cashflow" },
          ].map((item) => (
            <div key={item.trade} className="rounded-2xl bg-white/80 border border-[#CDE6DD] px-3.5 py-2.5">
              <div className="text-xs font-black text-[#1F1A14]">{item.trade}</div>
              <div className="text-[11px] text-[#5E554A] mt-0.5">{item.focus}</div>
            </div>
          ))}
        </Reveal>
      </div>
      </section>
    </div>
  );
};
