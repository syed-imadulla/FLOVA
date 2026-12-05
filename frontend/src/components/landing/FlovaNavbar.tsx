import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSession } from "../../auth/useSession";

const LINKS = [
  { id: "features", label: "Features" },
  { id: "how-it-works", label: "How it works" },
  { id: "reality", label: "Reality" },
  { id: "clarity", label: "Clarity" },
  { id: "stories", label: "Stories" },
  { id: "install", label: "Install app" },
];

export const FlovaNavbar: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [activeId, setActiveId] = useState<string>("");
  const navigate = useNavigate();
  const { session } = useSession();

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 12);
      if (y < 180) {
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

  const primary = session ? { label: "Open app", to: "/app" } : { label: "Get started", to: "/signup" };

  return (
    <header
      className={`sticky top-[var(--sat)] z-50 w-full transition-[background-color,box-shadow,border-color] duration-200 border-b ${
        scrolled || open
          ? "bg-white/95 backdrop-blur-md border-[#E5E2DC] shadow-[0_4px_20px_rgba(22,24,29,0.07)]"
          : "bg-[#FAF7F2]/95 backdrop-blur-sm border-transparent"
      }`}
    >
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link to="/" onClick={() => setOpen(false)} className="flex min-w-0 shrink-0 items-center gap-2.5" aria-label="FLOVA home">
          <img src="/favicon.svg" alt="FLOVA" className="h-9 w-9 shrink-0 rounded-xl object-contain shadow-xs" />
          <span className="flex flex-col leading-none">
            <span className="text-[19px] font-black tracking-tight text-[#16181D]">FLOVA</span>
            <span className="mt-0.5 hidden text-[10.5px] font-medium text-[#6B6F68] sm:block">Every rupee has a story</span>
          </span>
        </Link>

        {/* Clean PhonePe-style flat nav links with crisp active underline */}
        <nav aria-label="Sections" className="hidden items-center gap-1 lg:flex">
          {LINKS.map((l) => {
            const isActive = activeId === l.id;
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => scrollTo(l.id)}
                className={`relative whitespace-nowrap px-3.5 py-2 text-[13.5px] transition-colors cursor-pointer rounded-lg ${
                  isActive
                    ? "font-bold text-[#0F5C4C] bg-[#0F5C4C]/[0.07]"
                    : "font-semibold text-[#4A524C] hover:text-[#16181D] hover:bg-black/[0.03]"
                }`}
              >
                {l.label}
                <span
                  aria-hidden="true"
                  className={`absolute left-3.5 right-3.5 bottom-1 h-[2px] rounded-full bg-[#0F5C4C] transition-transform duration-300 ease-[cubic-bezier(0.22,0.8,0.24,1)] origin-center ${
                    isActive ? "scale-x-100" : "scale-x-0"
                  }`}
                />
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2.5">
          {!session ? (
            <Link to="/login" className="hidden rounded-xl px-3.5 py-2 text-sm font-semibold text-[#16181D] transition-colors hover:bg-black/[0.04] sm:inline-flex">
              Sign in
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => navigate(primary.to)}
            className="flova-btn-motion inline-flex h-10 items-center rounded-xl bg-[#0F5C4C] px-4 text-sm font-bold text-white shadow-sm hover:bg-[#0c4a3d] active:scale-[0.98] cursor-pointer"
          >
            {primary.label}
          </button>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#16181D] transition-colors hover:bg-black/[0.05] lg:hidden"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
      </div>

      {open ? (
        <div className="border-t border-[#E7E4DD] bg-white lg:hidden">
          <div className="mx-auto max-w-7xl space-y-1 px-4 py-3">
            {LINKS.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => scrollTo(l.id)}
                className="flex h-11 w-full items-center rounded-xl px-3 text-left text-[15px] font-semibold text-[#2B302C] hover:bg-[#0F5C4C]/[0.06]"
              >
                {l.label}
              </button>
            ))}
            {!session ? (
              <div className="pt-2">
                <Link to="/login" onClick={() => setOpen(false)} className="flex h-11 w-full items-center justify-center rounded-xl border border-[#E7E4DD] text-[15px] font-semibold text-[#16181D]">
                  Sign in
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </header>
  );
};
