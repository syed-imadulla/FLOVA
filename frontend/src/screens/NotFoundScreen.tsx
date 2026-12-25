import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useSession } from "../auth/useSession";
import { IS_NATIVE_APP } from "../native/platform";
import { Button } from "../ui/kit";

export function NotFoundScreen() {
  const navigate = useNavigate();
  const { session } = useSession();
  const home = session || IS_NATIVE_APP ? "/app" : "/";

  // The website answers every path with the app shell, so tell search engines this one is not a page.
  useEffect(() => {
    const prevTitle = document.title;
    document.title = "Page not found · FLOVA";
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.appendChild(meta);
    return () => {
      document.title = prevTitle;
      meta.remove();
    };
  }, []);

  return (
    <div className="flova-app min-h-[calc(100dvh-var(--sat))] bg-canvas text-ink font-body flex items-center justify-center px-5 pb-[var(--sab)]">
      <div className="w-full max-w-[400px] text-center">
        <div className="mx-auto w-[88px] h-[88px] rounded-full bg-haldi-100 flex items-center justify-center font-display text-[40px] font-extrabold text-haldi-800" aria-hidden="true">
          ₹?
        </div>
        <h1 className="mt-5 font-display text-[28px] font-extrabold leading-tight">This page took a wrong turn</h1>
        <p className="mt-2 text-[16px] leading-[1.5] text-ink-muted">
          The link may be old or mistyped. Your money records are safe.
        </p>
        <Button onClick={() => navigate(home, { replace: true })} className="mt-6 w-full">
          {session ? "Back to my money" : "Go to the home page"}
        </Button>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mt-2 w-full min-h-[44px] text-[15px] font-semibold text-brand-700"
        >
          Go back
        </button>
      </div>
    </div>
  );
}
