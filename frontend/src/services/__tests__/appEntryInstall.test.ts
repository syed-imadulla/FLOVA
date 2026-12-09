// =====================================================================
// App entry and install: the website is only a landing page with the APK
// download (no web app, no login); the Android app starts at login.
// =====================================================================
// @ts-ignore
import fs from "node:fs";
// @ts-ignore
import path from "node:path";
// @ts-ignore
import { fileURLToPath } from "node:url";

declare const process: any;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf-8");

let passed = 0, failed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✔ ${name}`); } catch (e) { failed++; console.error(`  ✖ ${name}: ${(e as Error).message}`); }
}
function assert(cond: boolean, msg: string) { if (!cond) throw new Error(msg); }

test("landing page is website-only; the Android app starts at login", () => {
  const app = read("src/App.tsx");
  assert(/path="\/"\s+element=\{IS_NATIVE_APP \? <Navigate to=\{APP_START_PATH\} replace \/> : <FlovaLandingPage \/>\}/.test(app), "/ must redirect in the native app");
  assert(read("src/native/platform.ts").includes('APP_START_PATH = "/login"'), "app start must be /login");
  for (const p of ["src/pages/auth/LoginPage.tsx", "src/pages/auth/SignupPage.tsx"]) {
    assert(/\{!IS_NATIVE_APP && \([\s\S]*Return to FLOVA Home/.test(read(p)), `${p}: home link must be hidden in the app`);
  }
});

test("no installable web app: no manifest, and sw.js only removes itself", () => {
  assert(!fs.existsSync(path.join(root, "public/manifest.webmanifest")), "manifest.webmanifest must be gone");
  assert(!read("index.html").includes('rel="manifest"'), "index.html must not link a manifest");
  const sw = read("public/sw.js");
  assert(sw.includes("registration.unregister()") && sw.includes("caches.delete"), "sw.js must clear caches and unregister");
  assert(!/addEventListener\("fetch"/.test(sw), "sw.js must not serve pages");
  assert(!read("src/main.tsx").includes("register(\"/sw.js\")"), "no service worker registration");
  assert(!fs.existsSync(path.join(root, "src/pwa")), "src/pwa removed");
});

test("website offers only the APK download, no login or sign-up", () => {
  for (const f of ["FlovaNavbar", "FlovaBottomCTA", "FlovaHero", "FlovaFooter", "FlovaInstallApp"]) {
    const src = read(`src/components/landing/${f}.tsx`);
    assert(!/["'](\/login|\/signup|\/app)["']/.test(src), `${f} must not link to login, sign-up or the app`);
    assert(!/PWA/.test(src), `${f} must not mention PWA`);
  }
  assert(read("src/components/landing/FlovaNavbar.tsx").includes('href="/download/flova-latest.apk"'), "navbar downloads the APK");
  assert(read("src/components/landing/FlovaInstallApp.tsx").includes("All versions"), "older APKs linked");
  const app = read("src/App.tsx");
  assert(app.includes("{IS_NATIVE_APP && (<>") && app.includes("<WebsiteFallback />"), "app routes exist only in the Android app");
  assert(/path="\/reset-password"/.test(app.split("{IS_NATIVE_APP && (<>")[0]), "reset-password stays on the website");
});

console.log(`Results: ${passed} passed, ${failed} failed, ${passed + failed} total`);
if (failed > 0) process.exit(1);
