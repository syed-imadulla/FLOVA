import React from "react";
import { useNavigate } from "react-router-dom";
import { MaskReveal, Reveal } from "./motion";

export const FlovaBottomCTA: React.FC = () => {
  const navigate = useNavigate();

  return (
    <section className="relative z-[17] rounded-t-2xl sm:rounded-t-3xl min-h-[100svh] flex items-center py-20 sm:py-24 bg-[#0F5C4C] text-white overflow-hidden shadow-[0_-20px_50px_rgba(10,30,24,0.20)]">
      <Reveal className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10">
        <span className="inline-block px-3.5 py-1.5 rounded-full bg-white/10 text-emerald-200 text-xs font-bold mb-4 border border-white/15">
          Take control of your weekly cash
        </span>

        <MaskReveal
          lines={["Your Runway, Anywhere.", "Built for India's Hardworking Earners."]}
          className="text-3xl sm:text-5xl font-black tracking-tight text-white max-w-3xl mx-auto leading-tight"
        />

        <p className="mt-5 text-base sm:text-lg text-emerald-100 max-w-2xl mx-auto leading-relaxed">
          Say goodbye to mid-week panic and emergency borrowing. Know exactly where your cash stands before your next payout.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mt-8">
          <button
            type="button"
            onClick={() => navigate("/signup")}
            className="flova-btn-motion w-full sm:w-auto px-8 py-3.5 rounded-xl bg-white text-[#0F5C4C] hover:bg-emerald-50 font-black text-base shadow-xl active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F5C4C]"
          >
            Start your free runway
          </button>
          <button
            type="button"
            onClick={() => navigate("/login")}
            className="flova-btn-motion w-full sm:w-auto px-8 py-3.5 rounded-xl bg-transparent hover:bg-white/10 text-white font-bold text-base border border-white/30 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F5C4C]"
          >
            Sign in to account
          </button>
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-6 text-xs text-emerald-200 font-medium">
          <span className="inline-flex items-center gap-1.5">
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
            Postgres Row-Level Security isolation
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
            No banking credentials or OTPs
          </span>
          <a href="#install" className="underline underline-offset-4 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white rounded">
            Download for Android
          </a>
        </div>
      </Reveal>
    </section>
  );
};
