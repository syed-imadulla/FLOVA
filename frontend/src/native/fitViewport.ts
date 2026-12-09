// Same look on every phone (Android app only). Screens are designed at about 390 px wide; a narrower or
// narrower phone lays the page out at that width and scales it down to fit, so text, cards and the bottom
// bar keep the same proportions instead of wrapping and overflowing. The scale never goes below 86 %, so
// text stays readable; wider phones keep their own width. Viewport units, safe areas and fixed bars all
// follow the scale because the browser does it (meta viewport), not CSS zoom.

export const DESIGN_WIDTH = 390;
const MIN_SCALE = 0.86;
const MAX_SCALE = 1; // wider phones keep their own width (more room), never scaled up

/** Layout width (CSS px) and scale for a phone that is `deviceWidth` px wide. */
export function fitScale(deviceWidth: number): { layoutWidth: number; scale: number } {
  if (!Number.isFinite(deviceWidth) || deviceWidth <= 0) return { layoutWidth: DESIGN_WIDTH, scale: 1 };
  // Tablets and landscape keep their own width: the app has a wider layout for them.
  if (deviceWidth > 600) return { layoutWidth: Math.round(deviceWidth), scale: 1 };
  // Close enough to the design width: leave it exactly as the phone draws it.
  if (Math.abs(deviceWidth - DESIGN_WIDTH) <= 8) return { layoutWidth: Math.round(deviceWidth), scale: 1 };
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, deviceWidth / DESIGN_WIDTH));
  const layoutWidth = Math.round(deviceWidth / scale);
  return { layoutWidth, scale: Math.round((deviceWidth / layoutWidth) * 1000) / 1000 };
}

function deviceWidth(): number {
  // screen.width is the phone's own width (it does not change with the meta viewport).
  const w = typeof screen !== "undefined" ? Math.min(screen.width, screen.height) : 0;
  return w || window.innerWidth;
}

let applied = "";

export function applyFitViewport(): void {
  if (typeof document === "undefined") return;
  const portrait = typeof screen === "undefined" || screen.height >= screen.width;
  const { layoutWidth, scale } = portrait ? fitScale(deviceWidth()) : { layoutWidth: 0, scale: 1 };
  const content =
    scale === 1 || !layoutWidth
      ? "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover"
      : `width=${layoutWidth}, initial-scale=${scale}, minimum-scale=${scale}, maximum-scale=${scale}, user-scalable=no, viewport-fit=cover`;
  if (content === applied) return;
  applied = content;
  let meta = document.querySelector('meta[name="viewport"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "viewport");
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", content);
  // The native safe-area values arrive in phone pixels; when scaled, use the browser's own (already
  // scaled) env() values for the status bar and gesture bar instead.
  const root = document.documentElement.style;
  if (scale === 1) {
    root.removeProperty("--sat");
    root.removeProperty("--sab");
  } else {
    root.setProperty("--sat", "env(safe-area-inset-top, 0px)");
    root.setProperty("--sab", "env(safe-area-inset-bottom, 0px)");
  }
}

/** Fit now and again when the phone rotates. */
export function initFitViewport(): void {
  applyFitViewport();
  window.addEventListener("orientationchange", () => setTimeout(applyFitViewport, 200));
}
