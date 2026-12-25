// Private crash reports for the FLOVA app. When something breaks, a short report (what failed, a
// trimmed stack, the screen path and the app version) is saved to the person's own app_errors rows
// in FLOVA's database. No third-party tracker; amounts, emails, long numbers and query strings are
// stripped first. Only signed-in people report (the website's visitors never do), at most a few
// distinct reports per session; the database also caps each person at 30 an hour.
import { supabase } from "../lib/supabase";
import { IS_NATIVE_APP } from "../native/platform";

export type ErrorKind = "error" | "unhandled" | "render" | "native";

const MAX_PER_SESSION = 8;
const seen = new Set<string>();

/** Removes anything that could be personal: emails, phone/account-like numbers, rupee amounts, URLs' query strings. */
export function scrub(text: string, max: number): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "<email>")
    .replace(/(₹|rs\.?|inr)\s*[\d,]+(\.\d+)?/gi, "<amount>")
    .replace(/\b\d[\d ,-]{5,}\d\b/g, "<number>")
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s)]*/g, "$1")
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "<token>")
    .slice(0, max);
}

export function buildReport(kind: ErrorKind, error: unknown, route: string) {
  const e = error instanceof Error ? error : new Error(typeof error === "string" ? error : "Unknown error");
  const message = scrub(e.message || e.name || "Unknown error", 500) || "Unknown error";
  return {
    kind,
    message,
    stack: e.stack ? scrub(e.stack, 4000) : null,
    route: route.split(/[?#]/)[0].slice(0, 200),
    app_version: (import.meta.env?.VITE_APP_VERSION as string | undefined)?.slice(0, 20) ?? null,
    platform: IS_NATIVE_APP ? "android" : "web",
    user_agent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 300) : null,
  };
}

/** Saves one crash report. Never throws: reporting must not cause a second failure. */
export async function reportError(kind: ErrorKind, error: unknown): Promise<void> {
  try {
    const route = typeof location !== "undefined" ? location.pathname : "";
    const report = buildReport(kind, error, route);
    const key = `${report.kind}|${report.message}|${report.route}`;
    if (seen.has(key) || seen.size >= MAX_PER_SESSION) return;
    seen.add(key);
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    await supabase.from("app_errors").insert(report);
  } catch {
    // Offline or signed out: drop the report.
  }
}

let installed = false;

/** Catches errors no screen handled (thrown in event handlers, timers or rejected promises). */
export function installErrorReporting(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (ev) => {
    // Failed images/scripts fire "error" without an Error object; those are not crashes.
    if (ev.error) void reportError("error", ev.error);
  });
  window.addEventListener("unhandledrejection", (ev) => {
    void reportError("unhandled", ev.reason);
  });
}
