// Persistent authenticated layout. Mounted once by the router: screens swap inside <Outlet/>
// while the bottom navbar stays mounted, so there is no flicker or layout jump between screens.
import { useEffect } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { cx } from "../ui/kit";
import { useKeyboardOpen } from "../native/keyboard";
import { IconActivity, IconChart, IconHome, IconMic, IconMore } from "../ui/icons";

const MORE_PATHS = ["/more", "/money", "/people", "/groups", "/wish", "/payouts", "/commitments", "/invoices", "/profile", "/import"];

export function AppLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // The review / add page rises from the bottom as a sheet instead of replacing the whole screen.
  const isSheet = pathname === "/add";
  const closeSheet = () => {
    const idx = typeof window !== "undefined" ? (window.history.state?.idx ?? 0) : 0;
    if (idx > 0) navigate(-1);
    else navigate("/app", { replace: true });
  };

  // Each screen starts at the top (no inherited scroll position from the previous screen).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  // Adapt the top status-bar area and icon contrast to each screen's top surface colour.
  useEffect(() => {
    const isPeacockTop = pathname === "/app" || pathname === "/app/";
    const bg = isPeacockTop ? "#0B5D4F" : "#FBF6EC";
    document.documentElement.style.setProperty("--status-bar-bg", bg);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
    (window as { FlovaSystemUI?: { setStatusBar?: (hex: string, lightIcons: boolean) => void } })
      .FlovaSystemUI?.setStatusBar?.(bg, isPeacockTop);

    return () => {
      document.documentElement.style.setProperty("--status-bar-bg", "#FBF6EC");
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#FBF6EC");
      (window as { FlovaSystemUI?: { setStatusBar?: (hex: string, lightIcons: boolean) => void } })
        .FlovaSystemUI?.setStatusBar?.("#FBF6EC", false);
    };
  }, [pathname]);

  const insightsActive = pathname.startsWith("/insights");
  const moreActive = MORE_PATHS.some((p) => pathname.startsWith(p));
  // Hide the bottom bar while the on-screen keyboard is open so it does not sit on top of it.
  const keyboardOpen = useKeyboardOpen();

  return (
    <div className="flova-app min-h-dvh bg-[#F1E8D6] text-ink antialiased">
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-canvas md:max-w-6xl md:flex-row md:shadow-[0_0_0_1px_#E1E4DE,0_10px_40px_rgba(0,0,0,0.06)]">
        {/* Tablet & desktop sidebar navigation */}
        <aside className="hidden md:flex md:w-60 lg:w-64 shrink-0 flex-col border-r border-line bg-white p-4 gap-5 sticky top-0 h-dvh">
          <div className="flex items-center gap-2.5 px-2 pt-1">
            <img src="/favicon.svg" alt="FLOVA" className="w-9 h-9 rounded-xl object-contain" />
            <div>
              <span className="block text-base font-black leading-tight text-brand-800">FLOVA</span>
              <span className="block text-[11px] text-ink-muted">Money &amp; runway</span>
            </div>
          </div>

          <NavLink
            to="/voice"
            aria-label="Add by voice"
            className={({ isActive }) =>
              cx(
                "min-h-[44px] rounded-xl px-3.5 flex items-center gap-2.5 text-sm font-semibold text-white shadow-xs transition-colors",
                isActive ? "bg-brand-800" : "bg-brand-700 hover:bg-brand-800"
              )
            }
          >
            <IconMic size={18} />
            <span>Add by voice</span>
          </NavLink>

          <nav aria-label="Main" className="flex flex-col gap-1">
            <SidebarTab to="/app" label="Home" icon={<IconHome />} />
            <SidebarTab to="/activity" label="Activity" icon={<IconActivity />} />
            <SidebarTab to="/insights" label="Insights" icon={<IconChart />} forceActive={insightsActive} />
            <SidebarTab to="/more" label="More" icon={<IconMore />} forceActive={moreActive} />
          </nav>
        </aside>

        {isSheet ? (
          <div className="fixed inset-0 z-50 flex flex-col justify-end">
            <button
              type="button"
              aria-label="Close"
              onClick={closeSheet}
              className="absolute inset-0 bg-[#063A31]/60 animate-fadeIn cursor-default"
            />
            <div
              role="dialog"
              aria-modal="true"
              className="flova-sheet relative mx-auto w-full max-w-[480px] h-[80dvh] bg-canvas rounded-t-[32px] shadow-[0_-12px_40px_rgba(0,0,0,0.25)] animate-sheetUp overflow-y-auto overscroll-contain pb-[calc(16px+var(--sab))]"
            >
              <div className="sticky top-0 z-40 flex justify-center pt-3 pb-1 bg-canvas rounded-t-[32px]" aria-hidden="true">
                <span className="w-12 h-1.5 rounded-full bg-line" />
              </div>
              <Outlet />
            </div>
          </div>
        ) : (
          <main className={cx("flex-1 min-w-0", keyboardOpen ? "pb-4" : "pb-[calc(124px+var(--sab))] md:pb-6")}>
            <Outlet />
          </main>
        )}

        {/* Mobile bottom navigation */}
        <nav
          aria-label="Main"
          hidden={keyboardOpen || isSheet}
          className="md:hidden fixed left-1/2 -translate-x-1/2 bottom-[calc(14px+var(--sab))] z-40 w-[calc(100%-28px)] max-w-[452px] h-[70px] rounded-full bg-white shadow-pill grid grid-cols-5 items-center"
        >
          <Tab to="/app" label="Home" icon={<IconHome size={26} />} />
          <Tab to="/activity" label="Activity" icon={<IconActivity size={26} />} />
          <div className="flex justify-center">
            <NavLink
              to="/voice"
              aria-label="Speak to FLOVA"
              className={({ isActive }) =>
                cx(
                  "-mt-[34px] flex h-[76px] w-[76px] items-center justify-center rounded-full border-[6px] border-canvas text-white shadow-fab transition-transform active:scale-95",
                  isActive ? "bg-brand-800" : "bg-brand-700"
                )
              }
            >
              <IconMic size={32} />
            </NavLink>
          </div>
          <Tab to="/insights" label="Insights" icon={<IconChart size={26} />} forceActive={insightsActive} />
          <Tab to="/more" label="More" icon={<IconMore size={26} />} forceActive={moreActive} />
        </nav>
      </div>
    </div>
  );
}

function SidebarTab({ to, label, icon, forceActive }: { to: string; label: string; icon: React.ReactNode; forceActive?: boolean }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cx(
          "min-h-[44px] rounded-xl px-3 flex items-center gap-3 text-[14px] font-semibold transition-colors",
          isActive || forceActive
            ? "bg-brand-50 text-brand-700"
            : "text-ink-soft hover:bg-[#F5EEE0] hover:text-ink"
        )
      }
    >
      {icon}
      <span>{label}</span>
    </NavLink>
  );
}

function Tab({ to, label, icon, forceActive }: { to: string; label: string; icon: React.ReactNode; forceActive?: boolean }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cx(
          "flex h-full flex-col items-center justify-center gap-0.5 text-[12px] transition-colors",
          isActive || forceActive ? "text-brand-700 font-semibold" : "text-ink-muted hover:text-ink"
        )
      }
    >
      {icon}
      <span>{label}</span>
    </NavLink>
  );
}
