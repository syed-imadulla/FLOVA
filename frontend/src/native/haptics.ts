// Touch feedback for the Android app. Native patterns come from the system (MainActivity.haptic), so
// they feel like the rest of the phone and follow its "Touch feedback" setting. People can also turn
// FLOVA's feedback off in Profile. The website never vibrates.
import { IS_NATIVE_APP } from "./platform";

export type HapticKind = "tap" | "select" | "toggleOn" | "toggleOff" | "success" | "error" | "start" | "end" | "heavy" | "press";

const PREF_KEY = "flova.haptics";
const MIN_GAP_MS = 35;
let lastAt = 0;

type Bridge = { haptic?: (kind: string) => void };

export function hapticsEnabled(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setHapticsEnabled(on: boolean): void {
  try {
    if (on) localStorage.removeItem(PREF_KEY);
    else localStorage.setItem(PREF_KEY, "off");
  } catch {
    // Storage blocked: the default (on) stays.
  }
}

/** Plays one feedback pattern. Safe to call anywhere: does nothing on the website or when turned off. */
export function haptic(kind: HapticKind = "tap"): void {
  if (!IS_NATIVE_APP || !hapticsEnabled()) return;
  const now = Date.now();
  // A tap and a result often land together (e.g. "Yes, save" → saved); the result wins.
  if (now - lastAt < MIN_GAP_MS && kind === "tap") return;
  lastAt = now;
  const bridge = (window as { FlovaSystemUI?: Bridge }).FlovaSystemUI;
  try {
    if (bridge?.haptic) bridge.haptic(kind);
  } catch {
    // Feedback is a nicety; never let it break a tap.
  }
}

/** What a tapped element should feel like, or null for no feedback. */
export function hapticForElement(el: Element | null): HapticKind | null {
  const target = el?.closest?.('button, a[href], [role="tab"], [role="switch"], [role="button"], [role="menuitem"], label, summary');
  if (!target) return null;
  if (target.closest('[data-haptic="none"]')) return null;
  if ((target as HTMLButtonElement).disabled || target.getAttribute("aria-disabled") === "true") return null;
  const explicit = target.getAttribute("data-haptic");
  if (explicit) return explicit as HapticKind;
  const role = target.getAttribute("role");
  if (role === "switch") return target.getAttribute("aria-checked") === "true" ? "toggleOff" : "toggleOn";
  if (role === "tab") return "select";
  return "tap";
}

let installed = false;

/** One listener for the whole app: every button, tab and link gets a light tick when tapped. */
export function installTapHaptics(): void {
  if (!IS_NATIVE_APP || installed || typeof document === "undefined") return;
  installed = true;
  document.addEventListener(
    "click",
    (e) => {
      const kind = hapticForElement(e.target as Element | null);
      if (kind) haptic(kind);
    },
    { capture: true, passive: true }
  );
}
