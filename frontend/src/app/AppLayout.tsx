// Persistent authenticated layout. Mounted once by the router: screens swap inside <Outlet/>
// while the bottom navbar stays mounted, so there is no flicker or layout jump between screens.
import { useEffect } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { cx } from "../ui/kit";
import { useKeyboardOpen } from "../native/keyboard";
import { IconActivity, IconChart, IconHome, IconMic, IconMore } from "../ui/icons";

const MORE_PATHS = ["/more", "/money", "/people", "/groups", "/wish", "/payouts", "/commitments", "/invoices", "/profile", "/import"];

export function AppLayout() {
  const { pathname } = useLocation();

  // Each screen starts at the top (no inherited scroll position from the previous screen).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const insightsActive = pathname.startsWith("/insights");
  const moreActive = MORE_PATHS.some((p) => pathname.startsWith(p));
  // Hide the bottom bar while the on-screen keyboard is open so it does not sit on top of it.
  const keyboardOpen = useKeyboardOpen();

  return (
    <div className="flova-app min-h-dvh bg-[#E9ECE6] text-ink antialiased">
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

        <main className={cx("flex-1 min-w-0", keyboardOpen ? "pb-4" : "pb-[calc(112px+var(--sab))] md:pb-6")}>
          <Outlet />
        </main>

        {/* Mobile bottom navigation */}
        <nav
          aria-label="Main"
          hidden={keyboardOpen}
          className="md:hidden fixed bottom-0 left-1/2 z-40 w-full max-w-[480px] -translate-x-1/2 border-t border-line bg-white/95 backdrop-blur shadow-nav pb-[var(--sab)]"
        >
          <div className="grid h-[68px] grid-cols-5 items-end px-1">
            <Tab to="/app" label="Home" icon={<IconHome />} />
            <Tab to="/activity" label="Activity" icon={<IconActivity />} />
            <div className="flex justify-center">
              <NavLink
                to="/voice"
                aria-label="Add by voice"
                className={({ isActive }) =>
                  cx(
                    "-mt-6 mb-3 flex h-[60px] w-[60px] items-center justify-center rounded-full text-white shadow-fab ring-4 ring-white transition-transform active:scale-95",
                    isActive ? "bg-brand-800" : "bg-brand-700"
                  )
                }
              >
                <IconMic size={26} />
              </NavLink>
            </div>
            <Tab to="/insights" label="Insights" icon={<IconChart />} forceActive={insightsActive} />
            <Tab to="/more" label="More" icon={<IconMore />} forceActive={moreActive} />
          </div>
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
            : "text-ink-soft hover:bg-[#F3F4F1] hover:text-ink"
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
          "flex h-full flex-col items-center justify-center gap-1 pb-1 text-[11px] font-semibold transition-colors",
          isActive || forceActive ? "text-brand-700" : "text-ink-muted hover:text-ink"
        )
      }
    >
      {({ isActive }) => (
        <>
          <span className={cx("flex h-7 w-12 items-center justify-center rounded-full", (isActive || forceActive) && "bg-brand-50")}>{icon}</span>
          <span>{label}</span>
        </>
      )}
    </NavLink>
  );
}
