// The phone's status bar (time, battery, network) takes the colour of whatever is just below it on screen,
// with light or dark icons to match. The colour is read from the page itself — after each navigation,
// while scrolling and when the page changes — so a green header gives a green bar and a cream page a
// cream bar, on every screen, without a per-screen list.
import { useEffect } from "react";
import { useLocation } from "react-router-dom";

export const DEFAULT_STATUS_BAR = "#FBF6EC";

type RGBA = { r: number; g: number; b: number; a: number };

/** "rgb(11, 93, 79)", "rgba(0,0,0,0.5)", "#0B5D4F", "#fff" → channels; null for anything else. */
export function parseCssColor(value: string): RGBA | null {
  const v = value.trim().toLowerCase();
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }
  const h = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (h) {
    const s = h[1].length === 3 ? h[1].split("").map((c) => c + c).join("") : h[1];
    return { r: parseInt(s.slice(0, 2), 16), g: parseInt(s.slice(2, 4), 16), b: parseInt(s.slice(4, 6), 16), a: 1 };
  }
  return null;
}

export function toHex(c: RGBA): string {
  const x = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
  return `#${x(c.r)}${x(c.g)}${x(c.b)}`.toUpperCase();
}

/** True when white icons read better than dark ones on this colour. */
export function isDarkColor(hex: string): boolean {
  const c = parseCssColor(hex);
  if (!c) return false;
  const lin = (n: number) => {
    const s = n / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  return L < 0.4;
}

/** The first solid colour in a CSS gradient: "linear-gradient(rgb(15, 92, 76), …)" → that colour. */
export function firstGradientColor(image: string): RGBA | null {
  if (!/gradient/i.test(image)) return null;
  const found = image.match(/rgba?\([^)]*\)|#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) ?? [];
  for (const f of found) {
    const c = parseCssColor(f);
    if (c && c.a >= 0.6) return c;
  }
  return null;
}

/**
 * The visible surface colour from a stack of layers (top layer first): the first layer that is mostly
 * opaque. Light see-through layers (a white 10% pill) are skipped.
 */
export function surfaceColor(layers: Array<{ backgroundColor: string; backgroundImage: string }>): string | null {
  for (const l of layers) {
    const c = parseCssColor(l.backgroundColor);
    if (c && c.a >= 0.6) return toHex(c);
    const g = l.backgroundImage && l.backgroundImage !== "none" ? firstGradientColor(l.backgroundImage) : null;
    if (g) return toHex(g);
  }
  return null;
}

type SystemUI = { setStatusBar?: (hex: string, lightIcons: boolean) => void };

let lastApplied = "";

function applyStatusBar(hex: string) {
  if (hex === lastApplied) return;
  lastApplied = hex;
  document.documentElement.style.setProperty("--status-bar-bg", hex);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", hex);
  (window as { FlovaSystemUI?: SystemUI }).FlovaSystemUI?.setStatusBar?.(hex, isDarkColor(hex));
}

const PROBE_CLASS = "flova-sb-probe";

/** Reads the colour just below the status bar. Layers that ignore taps (decorative bands) count too. */
function sampleTopColor(): string {
  const root = document.documentElement;
  // The body is padded by the status-bar height (--sat may be an env() expression, so read the result).
  const sat = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
  const y = Math.max(1, Math.round(sat + 3));
  const x = Math.min(8, Math.max(1, window.innerWidth - 1));
  // elementsFromPoint skips "pointer-events: none" layers; the probe class switches that off for one read.
  root.classList.add(PROBE_CLASS);
  let els: Element[] = [];
  try {
    els = document.elementsFromPoint(x, y);
  } finally {
    root.classList.remove(PROBE_CLASS);
  }
  const layers = els
    .filter((e) => e !== root)
    .map((e) => {
      const s = getComputedStyle(e);
      return { backgroundColor: s.backgroundColor, backgroundImage: s.backgroundImage, opacity: parseFloat(s.opacity) };
    })
    .filter((l) => l.opacity > 0.5);
  return surfaceColor(layers) ?? DEFAULT_STATUS_BAR;
}

/** Keeps the status bar in step with the screen. Mount once, inside the router. */
export function useAdaptiveStatusBar() {
  const { pathname } = useLocation();

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!document.getElementById(PROBE_CLASS)) {
      const st = document.createElement("style");
      st.id = PROBE_CLASS;
      st.textContent = `.${PROBE_CLASS} *, .${PROBE_CLASS} { pointer-events: auto !important; }`;
      document.head.appendChild(st);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    // At most one read per 120 ms, plus one after the last change, so scrolling and animations stay smooth.
    let frame = 0;
    let trailing = 0;
    let lastRun = 0;
    const run = () => {
      frame = 0;
      lastRun = Date.now();
      try {
        applyStatusBar(sampleTopColor());
      } catch {
        /* never break the page over a status bar */
      }
    };
    const update = () => {
      if (trailing) clearTimeout(trailing);
      trailing = window.setTimeout(() => {
        trailing = 0;
        if (!frame) frame = requestAnimationFrame(run);
      }, 140);
      if (!frame && Date.now() - lastRun >= 120) frame = requestAnimationFrame(run);
    };
    // Screens load in stages (lazy code, then data): read again as they settle.
    const timers = [0, 120, 400, 1000, 2000].map((ms) => window.setTimeout(update, ms));
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const mo = new MutationObserver(update);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
    return () => {
      timers.forEach((t) => clearTimeout(t));
      if (frame) cancelAnimationFrame(frame);
      if (trailing) clearTimeout(trailing);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      mo.disconnect();
    };
  }, [pathname]);
}

/** Mount-once component form of useAdaptiveStatusBar. */
export function AdaptiveStatusBar() {
  useAdaptiveStatusBar();
  return null;
}
