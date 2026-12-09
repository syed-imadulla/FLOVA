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
import { registerServiceWorker } from "./pwa/registerServiceWorker";
import { initInstallPrompt } from "./pwa/installPrompt";
import { initSocialLogin } from "./services/socialAuth";
import { IS_NATIVE_APP } from "./native/platform";
import { initFitViewport } from "./native/fitViewport";

// Android app: lay screens out at one design width and scale to the phone, so every phone looks alike.
if (IS_NATIVE_APP) initFitViewport();

registerServiceWorker();
initInstallPrompt();
void initSocialLogin();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
