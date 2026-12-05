import React from "react";
import { Link } from "react-router-dom";
import { Reveal } from "./motion";

const EXPLORE_LINKS = [
  { href: "#features", label: "Guardrails" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#reality", label: "Indian reality" },
  { href: "#clarity", label: "Cash traps" },
  { href: "#install", label: "Android & PWA" },
];

const APP_LINKS = [
  { to: "/app", label: "Runway Dashboard" },
  { to: "/voice", label: "Add by Voice" },
  { to: "/commitments", label: "Commitments & Rent" },
  { to: "/payouts", label: "Weekly Payouts" },
];

const SECURITY_ITEMS = [
  "No bank login or password",
  "No UPI PIN or OTP requested",
  "Customer COD & parts cash isolated",
  "Postgres Row-Level Security",
];

export const FlovaFooter: React.FC = () => {
  return (
    <footer className="relative z-[18] -mt-6 rounded-t-[2rem] sm:rounded-t-[2.75rem] bg-[#16181D] text-zinc-300 pt-16 pb-12 shadow-[0_-24px_60px_rgba(0,0,0,0.28)]">
      <Reveal className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10 pb-12 border-b border-white/10">
          {/* Brand Info */}
          <div className="lg:col-span-5 space-y-4">
            <div className="flex items-center gap-3">
              <img src="/favicon.svg" alt="FLOVA" className="w-9 h-9 rounded-xl object-contain bg-white/5 p-1" />
              <div>
                <span className="text-xl font-black text-white tracking-tight block leading-none">FLOVA</span>
                <span className="text-[11px] font-mono text-emerald-300/80">v2.0.0 · Every rupee has a story</span>
              </div>
            </div>
            <p className="text-xs sm:text-sm text-zinc-400 max-w-sm leading-relaxed">
              Deterministic financial runway planner engineered for mechanics, plumbers, cab &amp; auto drivers, freelancers, local vendors, and delivery workers across India.
            </p>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] text-zinc-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
              <span>Integer paise math · Zero banking credentials</span>
            </div>
          </div>

          {/* Explore */}
          <div className="lg:col-span-2">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider mb-4">
              Explore
            </h4>
            <ul className="space-y-2.5 text-xs">
              {EXPLORE_LINKS.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className="text-zinc-400 hover:text-white transition-colors">
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Application */}
          <div className="lg:col-span-2">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider mb-4">
              Application
            </h4>
            <ul className="space-y-2.5 text-xs">
              {APP_LINKS.map((item) => (
                <li key={item.to}>
                  <Link to={item.to} className="text-zinc-400 hover:text-white transition-colors">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Security Standards */}
          <div className="lg:col-span-3">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider mb-4">
              Security Standards
            </h4>
            <ul className="space-y-2.5 text-xs text-zinc-400">
              {SECURITY_ITEMS.map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <svg className="w-3.5 h-3.5 text-emerald-400 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between text-xs text-zinc-500 gap-4">
          <p>© {new Date().getFullYear()} FLOVA. Engineered for India&apos;s irregular-income workforce.</p>
          <p className="text-[11px] text-zinc-500 text-center sm:text-right">
            Projections are computed using deterministic integer paise math from user-confirmed entries.
          </p>
        </div>
      </Reveal>
    </footer>
  );
};
