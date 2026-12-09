import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const FRONTEND_ROOT = path.resolve(import.meta.dirname, "../../..");

describe("Phase 10.6: Release Validation & Reliability Guards", () => {
  it("wraps lazy-loaded routes in App.tsx with RouteErrorBoundary around Suspense", () => {
    const appSrc = fs.readFileSync(path.join(FRONTEND_ROOT, "src/App.tsx"), "utf8");
    assert.match(appSrc, /class RouteErrorBoundary extends Component/);
    assert.match(appSrc, /getDerivedStateFromError/);
    assert.match(appSrc, /<RouteErrorBoundary>\s*<Suspense fallback={<Splash \/>}>/);
    assert.match(appSrc, /window\.location\.reload\(\)/);
  });

  it("sw.js no longer caches the site: it clears old caches and unregisters", () => {
    const swSrc = fs.readFileSync(path.join(FRONTEND_ROOT, "public/sw.js"), "utf8");
    assert.match(swSrc, /caches\.delete/);
    assert.match(swSrc, /registration\.unregister\(\)/);
    assert.doesNotMatch(swSrc, /addEventListener\("fetch"/);
  });
});
