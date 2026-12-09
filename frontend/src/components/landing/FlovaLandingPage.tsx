import React, { useRef } from "react";
import { FlovaNavbar } from "./FlovaNavbar";
import { FlovaHero } from "./FlovaHero";
import { FlovaPillars } from "./FlovaPillars";
import { FlovaHowItWorks } from "./FlovaHowItWorks";
import { FlovaIndiaContext } from "./FlovaIndiaContext";
import { FlovaClarityShowcase } from "./FlovaClarityShowcase";
import { FlovaUserStories } from "./FlovaUserStories";
import { FlovaBottomCTA } from "./FlovaBottomCTA";
import { FlovaInstallApp } from "./FlovaInstallApp";
import { FlovaFooter } from "./FlovaFooter";
import { useSettledAtTop } from "./motion";

export const FlovaLandingPage: React.FC = () => {
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const bottomSettled = useSettledAtTop(bottomRef);

  return (
    <div className="flova-landing min-h-screen bg-[#FBF6EC] text-[#1F1A14] font-sans selection:bg-[#0B5D4F] selection:text-white">
      {/* 1. Top Navigation Bar */}
      <FlovaNavbar />

      <main>
        {/* 2. Hero Section: Soft warm-ivory / sage-tinted canvas with Indian irregular-income context */}
        <FlovaHero />

        {/* 3. 4-Column Core Pillars Strip */}
        <FlovaPillars />

        {/* 4. "How It Works" Band on Soft Sage/Mint Surface */}
        <FlovaHowItWorks />

        {/* 5. Indian Context & Trust / Scale Strip */}
        <FlovaIndiaContext />

        {/* 6. "Designed for Clarity" Multi-Screen Showcase */}
        <FlovaClarityShowcase />

        {/* 7. User Stories / Testimonials Band */}
        <FlovaUserStories />

        {/* 8. Install the app (PWA install / Google Play) */}
        <FlovaInstallApp />
      </main>

      {/* 9. Bottom CTA + Footer together fill one full 100svh screen at any viewport height */}
      <div
        ref={bottomRef}
        className={`relative z-[17] min-h-[100svh] flex flex-col justify-between bg-[#0B5D4F] shadow-[0_-20px_50px_rgba(31,26,20,0.20)] overflow-hidden transition-[border-radius] duration-200 ${
          bottomSettled ? "rounded-t-none" : "rounded-t-2xl sm:rounded-t-3xl"
        }`}
      >
        <FlovaBottomCTA />
        <FlovaFooter />
      </div>
    </div>
  );
};
