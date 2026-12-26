// Fonts are bundled with the app (no Google Fonts request): faster first screen, works offline, no visitor IPs shared.
import "@fontsource/baloo-2/latin-600.css";
import "@fontsource/baloo-2/latin-700.css";
import "@fontsource/baloo-2/latin-800.css";
import "@fontsource/baloo-2/devanagari-700.css";
import "@fontsource/hind/latin-400.css";
import "@fontsource/hind/latin-500.css";
import "@fontsource/hind/latin-600.css";
import "@fontsource/hind/devanagari-400.css";
import "@fontsource/hind/devanagari-600.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { initSocialLogin } from "./services/socialAuth";
import { IS_NATIVE_APP } from "./native/platform";
import { initFitViewport } from "./native/fitViewport";
import { installTapHaptics } from "./native/haptics";
import { installErrorReporting } from "./services/errorReporter";

// Android app: lay screens out at one design width and scale to the phone, so every phone looks alike.
if (IS_NATIVE_APP) initFitViewport();
// Android app: a light system tick on every tap (Profile → Touch feedback turns it off).
if (IS_NATIVE_APP) installTapHaptics();
// Private crash reports (signed-in people only; see services/errorReporter.ts).
installErrorReporting();

// FLOVA is no longer a web app: remove any service worker and cache left by an older visit.
if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
  void navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => void r.unregister())).catch(() => {});
  if (typeof caches !== "undefined") void caches.keys().then((keys) => keys.forEach((k) => void caches.delete(k))).catch(() => {});
}
// Google sign-in through the phone (the website signs in through Supabase's own page).
if (IS_NATIVE_APP) void initSocialLogin();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
