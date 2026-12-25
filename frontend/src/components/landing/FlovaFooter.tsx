import React from "react";
import { Link } from "react-router-dom";
import { Reveal } from "./motion";
import { CONTACT_EMAIL, CONTACT_URL } from "../../legal/contact";
import { MANUAL_URL } from "./FlovaInstallApp";

const EXPLORE_LINKS = [
  { href: "#features", label: "Guardrails" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#reality", label: "Indian reality" },
  { href: "#clarity", label: "Cash traps" },
  { href: "#install", label: "Download" },
];

const DOWNLOAD_LINKS = [
  { href: "/download/flova-latest.apk", label: "Latest APK" },
  { href: "https://github.com/syed-imadulla/FLOVA/releases", label: "All versions" },
  { href: MANUAL_URL, label: "User manual (PDF)" },
  { href: "#install", label: "How to install" },
];

const SECURITY_ITEMS = [
  "No bank login or password",
  "No UPI PIN or OTP requested",
  "Customer advances & parts cash isolated",
  "Postgres Row-Level Security",
];

export const FlovaFooter: React.FC = () => {
  return (
    <footer className="relative z-[18] rounded-t-2xl sm:rounded-t-3xl bg-[#1F1A14] text-zinc-300 pt-10 pb-8 shadow-[0_-20px_50px_rgba(0,0,0,0.28)]">
      <Reveal className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-6 pb-6 border-b border-white/10">
          {/* Brand Info */}
          <div className="lg:col-span-5 space-y-2.5">
            <div className="flex items-center gap-3">
              <img src="/favicon.svg" alt="FLOVA" className="w-9 h-9 rounded-xl object-contain bg-white/5 p-1" />
              <div>
                <span className="text-xl font-black text-white tracking-tight block leading-none">FLOVA</span>
                <span className="text-[11px] font-mono text-brand-300/80">v2.10.0 · Every rupee has a story</span>
              </div>
            </div>
            <p className="text-xs sm:text-sm text-zinc-400 max-w-sm leading-relaxed">
              Deterministic financial runway planner engineered for mechanics, plumbers, electricians, tailors, local vendors, freelancers and drivers across India.
            </p>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] text-zinc-300">
              <span className="h-2 w-2 rounded-full bg-brand-400" aria-hidden="true" />
              <span>Integer paise math · Zero banking credentials</span>
            </div>
          </div>

          {/* Explore */}
          <div className="lg:col-span-2">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider mb-2.5">
              Explore
            </h4>
            <ul className="space-y-1.5 text-xs">
              {EXPLORE_LINKS.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className="text-zinc-400 hover:text-white transition-colors">
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Download */}
          <div className="lg:col-span-2">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider mb-2.5">
              Android app
            </h4>
            <ul className="space-y-1.5 text-xs">
              {DOWNLOAD_LINKS.map((item) => {
                const isExternal = item.href.startsWith("http");
                return (
                  <li key={item.href}>
                    <a
                      href={item.href}
                      {...(isExternal ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                      className="text-zinc-400 hover:text-white transition-colors"
                    >
                      {item.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Security Standards */}
          <div className="lg:col-span-3">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider mb-2.5">
              Security Standards
            </h4>
            <ul className="space-y-1.5 text-xs text-zinc-400">
              {SECURITY_ITEMS.map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <svg className="w-3.5 h-3.5 text-brand-400 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-4 flex flex-col sm:flex-row items-center justify-between text-xs text-zinc-500 gap-3">
          <p>© {new Date().getFullYear()} FLOVA. Engineered for India&apos;s irregular-income workforce.</p>
          <nav aria-label="Legal" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <Link to="/privacy" className="text-zinc-300 hover:text-white underline-offset-2 hover:underline">Privacy Policy</Link>
            <Link to="/terms" className="text-zinc-300 hover:text-white underline-offset-2 hover:underline">Terms of Use</Link>
            <Link to="/cookies" className="text-zinc-300 hover:text-white underline-offset-2 hover:underline">Cookie Policy</Link>
            <Link to="/delete-account" className="text-zinc-300 hover:text-white underline-offset-2 hover:underline">Delete account</Link>
            <a href={CONTACT_EMAIL ? `mailto:${CONTACT_EMAIL}` : CONTACT_URL} target="_blank" rel="noreferrer" className="text-zinc-300 hover:text-white underline-offset-2 hover:underline">Contact</a>
          </nav>
          <p className="text-[11px] text-zinc-500 text-center sm:text-right">
            Projections are computed using deterministic integer paise math from user-confirmed entries.
          </p>
        </div>
      </Reveal>
    </footer>
  );
};
