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
  const [scrollPct, setScrollPct] = useState(0);
  const navigate = useNavigate();
  const { session } = useSession();

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 16);
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      setScrollPct(Math.min(100, Math.max(0, (y / maxScroll) * 100)));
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

  const primary = session ? { label: "Open app", to: "/app" } : { label: "Get started", to: "/signup" };

  const pillSurface =
    scrolled || open
      ? "bg-white/90 border-[#E5E2DC] shadow-[0_10px_32px_rgba(22,24,29,0.10)]"
      : "bg-white/75 border-[#E5E2DC]/80 shadow-[0_6px_24px_rgba(22,24,29,0.06)]";

  return (
    <header className="fixed top-[calc(var(--sat)+12px)] left-0 right-0 z-50 px-4 sm:px-6 lg:px-8 pointer-events-none">
      <div className="mx-auto max-w-7xl">
        <div className="flex items-center justify-between gap-3">
          {/* Left: Standalone FLOVA Logo */}
          <Link
            to="/"
            onClick={() => setOpen(false)}
            aria-label="FLOVA home"
            className={`pointer-events-auto inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 backdrop-blur-xl transition-[background-color,box-shadow,border-color] duration-300 shrink-0 ${pillSurface}`}
          >
            <img src="/favicon.svg" alt="FLOVA" className="h-7 w-7 rounded-full object-contain" />
            <span className="text-[15px] font-black tracking-tight text-[#16181D]">FLOVA</span>
          </Link>

          {/* Center: Main Navigation Capsule */}
          <nav
            aria-label="Sections"
            className={`pointer-events-auto relative hidden lg:flex items-center gap-0.5 rounded-full border px-2 py-1.5 backdrop-blur-xl transition-[background-color,box-shadow,border-color] duration-300 overflow-hidden ${pillSurface}`}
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
                      ? "bg-[#0F5C4C] text-white font-bold shadow-xs"
                      : "text-[#4A524C] font-semibold hover:text-[#16181D] hover:bg-black/[0.04]"
                  }`}
                >
                  {l.label}
                </button>
              );
            })}
            {/* Continuous scroll-progress hairline connecting the entire page */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0 left-3 right-3 h-[2px] rounded-full bg-[#0F5C4C]/12 overflow-hidden"
            >
              <span
                className="block h-full bg-[#0F5C4C] transition-[width] duration-150 ease-out"
                style={{ width: `${scrollPct.toFixed(1)}%` }}
              />
            </span>
          </nav>

          {/* Right: Separate Sign-in & CTA Capsule */}
          <div
            className={`pointer-events-auto flex items-center gap-1.5 rounded-full border p-1.5 backdrop-blur-xl transition-[background-color,box-shadow,border-color] duration-300 shrink-0 ${pillSurface}`}
          >
            {!session ? (
              <Link
                to="/login"
                className="hidden sm:inline-flex rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold text-[#16181D] transition-colors hover:bg-black/[0.04]"
              >
                Sign in
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => navigate(primary.to)}
              className="flova-btn-motion inline-flex h-8 items-center rounded-full bg-[#0F5C4C] px-4 text-[12.5px] font-bold text-white shadow-xs hover:bg-[#0c4a3d] active:scale-[0.98] cursor-pointer"
            >
              {primary.label}
            </button>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#16181D] transition-colors hover:bg-black/[0.05] lg:hidden"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
          </div>
        </div>

        {/* Mobile dropdown capsule */}
        {open ? (
          <div className="pointer-events-auto mt-2 w-full rounded-2xl border border-[#E5E2DC] bg-white/95 backdrop-blur-xl p-2 shadow-xl lg:hidden">
            <div className="space-y-0.5">
              {LINKS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => scrollTo(l.id)}
                  className="flex h-10 w-full items-center rounded-xl px-3 text-left text-sm font-semibold text-[#2B302C] hover:bg-[#0F5C4C]/[0.06]"
                >
                  {l.label}
                </button>
              ))}
              {!session ? (
                <Link
                  to="/login"
                  onClick={() => setOpen(false)}
                  className="mt-1 flex h-10 w-full items-center justify-center rounded-xl border border-[#E7E4DD] text-sm font-semibold text-[#16181D]"
                >
                  Sign in
                </Link>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </header>
  );
};
