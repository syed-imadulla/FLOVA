import React from "react";
import { Reveal } from "./motion";

export const FlovaUserStories: React.FC = () => {
  const stories = [
    {
      name: "Ravi Kumar",
      city: "Bengaluru (Koramangala)",
      role: "Delivery Partner",
      platform: "Swiggy & Zomato",
      avatarBg: "bg-emerald-700",
      initial: "R",
      quote:
        "For the first time, I never accidentally spend restaurant COD money on bike petrol. FLOVA keeps company collections ringfenced in a separate box so my Friday payout isn't wiped out by deductions.",
      highlight: "Saved ₹2,500 from accidental COD spending",
    },
    {
      name: "Sunita Murthy",
      city: "Hyderabad (Hitec City)",
      role: "Ride & Auto Partner",
      platform: "Uber & Rapido",
      avatarBg: "bg-teal-700",
      initial: "S",
      quote:
        "My daily CNG and vehicle rental costs ₹650. FLOVA tells me on Tuesday afternoon whether my current cash will survive until Friday's payout. No more borrowing emergency hand loans with interest.",
      highlight: "Knows cash horizon 4 days ahead",
    },
    {
      name: "Arjun Patil",
      city: "Pune (Viman Nagar)",
      role: "Quick Commerce Rider",
      platform: "Zepto & Blinkit",
      avatarBg: "bg-slate-700",
      initial: "A",
      quote:
        "I have a monthly bike EMI of ₹3,400. FLOVA deducts upcoming bills from my daily spending runway. When I see a yellow warning, I put in a 3-hour evening surge shift to maintain my buffer.",
      highlight: "Protected bike EMI with zero missed mandates",
    },
  ];

  return (
    <section id="stories" className="min-h-[100svh] flex items-center py-16 sm:py-20 bg-[#EEF4EC] border-b border-[#DDE7DA]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal className="text-center max-w-3xl mx-auto mb-14">
          <span className="inline-block px-3 py-1 rounded-full bg-white border border-[#E5E2DC] text-[#4A524C] text-xs font-semibold mb-3">
            Illustrative personas derived from Indian gig research
          </span>
          <h2 className="text-3xl sm:text-4xl font-black text-[#16181D] tracking-tight">
            Built from Real Field Stories Across Indian Cities
          </h2>
          <p className="mt-3 text-base text-[#4A524C]">
            Representative scenarios modeled from Indian gig delivery worker research, demonstrating how FLOVA prevents cash traps.
          </p>
        </Reveal>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {stories.map((s, idx) => (
            <Reveal key={s.name} delayMs={idx * 80} className="h-full">
              <div className="flova-card-motion h-full bg-white rounded-3xl p-7 border border-[#E5E2DC] shadow-xs hover:shadow-md hover:border-[#0F5C4C]/30 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-3 mb-5">
                    <div className={`w-11 h-11 rounded-full ${s.avatarBg} text-white flex items-center justify-center font-bold text-base shadow-xs shrink-0`}>
                      {s.initial}
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-[#16181D] leading-snug">
                        {s.name}
                      </h3>
                      <div className="text-xs text-[#5A635B]">
                        {s.role} · {s.city}
                      </div>
                    </div>
                  </div>

                  <span className="inline-block px-2.5 py-0.5 rounded text-[11px] font-semibold bg-[#FAF7F2] text-[#4A524C] border border-[#E5E2DC] mb-4">
                    {s.platform}
                  </span>

                  <p className="text-sm text-[#333B37] leading-relaxed">
                    &ldquo;{s.quote}&rdquo;
                  </p>
                </div>

                <div className="mt-6 pt-4 border-t border-[#F0ECE1] flex items-center gap-2 text-xs font-bold text-[#0F5C4C]">
                  <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <span>{s.highlight}</span>
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
};
