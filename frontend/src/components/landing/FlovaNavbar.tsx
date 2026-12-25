import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";

const LINKS = [
  { id: "features", label: "Features" },
  { id: "how-it-works", label: "How it works" },
  { id: "reality", label: "Why FLOVA" },
  { id: "clarity", label: "Clarity" },
  { id: "stories", label: "Stories" },
  { id: "install", label: "Download" },
];

export const FlovaNavbar: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [activeId, setActiveId] = useState<string>("");

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 16);
      if (y < 220) {
        setActiveId("");
        return;
      }
      const threshold = window.innerHeight * 0.4;
      let current = "";
      for (const l of LINKS) {
        const el = document.getElementById(l.id);
        if (el && el.getBoundingClientRect().top <= threshold) {
          current = l.id;
        }
      }
      setActiveId(current);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const scrollTo = (id: string) => {
    setOpen(false);
    setActiveId(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };


  const pillSurface =
    scrolled || open
      ? "bg-white/90 border-[#EADFCB] shadow-[0_10px_32px_rgba(31,26,20,0.10)]"
      : "bg-white/75 border-[#EADFCB]/80 shadow-[0_6px_24px_rgba(31,26,20,0.06)]";

  return (
    <header className="fixed top-[calc(var(--sat)+12px)] left-0 right-0 z-50 px-4 sm:px-6 lg:px-8 pointer-events-none">
      <div className="mx-auto max-w-7xl">
        <div className="flex items-center justify-between gap-3 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center">
          {/* Left: Standalone FLOVA Logo */}
          <Link
            to="/"
            onClick={() => {
              setOpen(false);
              setActiveId("");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            aria-label="FLOVA home"
            className={`pointer-events-auto justify-self-start inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 backdrop-blur-xl transition-[background-color,box-shadow,border-color] duration-300 shrink-0 ${pillSurface}`}
          >
            <img src="/favicon.svg" alt="FLOVA" className="h-7 w-7 rounded-full object-contain" />
            <span className="text-[15px] font-black tracking-tight text-[#1F1A14]">FLOVA</span>
          </Link>

          {/* Center: Main Navigation Capsule */}
          <nav
            aria-label="Sections"
            className={`pointer-events-auto hidden lg:flex items-center gap-0.5 rounded-full border px-2 py-1.5 backdrop-blur-xl transition-[background-color,box-shadow,border-color] duration-300 ${pillSurface}`}
          >
            {LINKS.map((l) => {
              const isActive = activeId === l.id;
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => scrollTo(l.id)}
                  className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12.5px] transition-all duration-200 cursor-pointer ${
                    isActive
                      ? "bg-[#0B5D4F] text-white font-bold shadow-xs"
                      : "text-[#3D352B] font-semibold hover:text-[#1F1A14] hover:bg-black/[0.04]"
                  }`}
                >
                  {l.label}
                </button>
              );
            })}
          </nav>

          {/* Right: download capsule */}
          <div
            className={`pointer-events-auto justify-self-end flex items-center gap-1.5 rounded-full border p-1.5 backdrop-blur-xl transition-[background-color,box-shadow,border-color] duration-300 shrink-0 ${pillSurface}`}
          >
            <a
              href="/download/flova-latest.apk"
              download="flova-latest.apk"
              className="flova-btn-motion inline-flex h-8 items-center gap-1.5 rounded-full bg-[#0B5D4F] px-4 text-[12.5px] font-bold text-white shadow-xs hover:bg-[#08483D] active:scale-[0.98]"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              Download APK
            </a>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#1F1A14] transition-colors hover:bg-black/[0.05] lg:hidden"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
          </div>
        </div>

        {/* Mobile dropdown capsule */}
        {open ? (
          <div className="pointer-events-auto mt-2 w-full rounded-2xl border border-[#EADFCB] bg-white/95 backdrop-blur-xl p-2 shadow-xl lg:hidden">
            <div className="space-y-0.5">
              {LINKS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => scrollTo(l.id)}
                  className="flex h-10 w-full items-center rounded-xl px-3 text-left text-sm font-semibold text-[#1F1A14] hover:bg-[#0B5D4F]/[0.06]"
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </header>
  );
};
