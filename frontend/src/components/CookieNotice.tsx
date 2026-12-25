// Website only: a one-time notice that FLOVA uses no tracking cookies. There is nothing to accept or
// reject (only strictly necessary storage is used), so it offers "OK" and a link to the policy.
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";

const KEY = "flova.cookieNotice";

function seen(): boolean {
  try {
    return localStorage.getItem(KEY) === "ok";
  } catch {
    return false;
  }
}

export function CookieNotice() {
  const [open, setOpen] = useState(() => !seen());
  const { pathname } = useLocation();
  if (!open || pathname === "/cookies") return null;

  function dismiss() {
    try {
      localStorage.setItem(KEY, "ok");
    } catch {
      // Private mode: the notice simply shows again next visit.
    }
    setOpen(false);
  }

  return (
    <div
      role="region"
      aria-label="Cookie notice"
      className="fixed z-[60] bottom-4 left-4 right-4 sm:right-auto sm:max-w-[380px] rounded-2xl bg-white border border-[#EADFCB] shadow-[0_12px_40px_rgba(31,26,20,0.16)] p-4 font-body text-[#1F1A14]"
    >
      <p className="text-[14px] leading-[1.5]">
        <b>No tracking here.</b> FLOVA uses no advertising or analytics cookies, only what keeps you signed in.{" "}
        <Link to="/cookies" className="font-semibold text-[#0B5D4F] underline underline-offset-2">
          Cookie Policy
        </Link>
      </p>
      <button
        type="button"
        onClick={dismiss}
        className="mt-3 w-full min-h-[44px] rounded-xl bg-[#0B5D4F] text-white text-[14px] font-bold hover:bg-[#08483D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] focus-visible:ring-offset-2"
      >
        OK
      </button>
    </div>
  );
}
