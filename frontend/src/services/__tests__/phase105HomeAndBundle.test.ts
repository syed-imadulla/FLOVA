import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

describe("Phase 10.5: Home Refinement & Route Code-Splitting", () => {
  it("1. HomeScreen removes duplicated bill/overdue summary from stability card while preserving unique intelligence", () => {
    const homeSrc = fs.readFileSync(path.resolve("src/screens/HomeScreen.tsx"), "utf8");

    // Redundant bill/overdue summary removed from Payouts & debt overview card
    assert.doesNotMatch(homeSrc, />Upcoming bills</);
    assert.doesNotMatch(homeSrc, /Overdue obligations:/);

    // Unique intelligence preserved
    // Phase 22 redesign: Home is the hero carousel, four tiles and one FLOVA tip. Detail cards moved out.
    assert.match(homeSrc, /BigTile/);
    assert.match(homeSrc, /model\.advisorBriefing/);
  });

  it("2. App.tsx lazy-loads routes with Suspense (Home preloaded when signed in, Login eager) and preserving auth guards", () => {
    const appSrc = fs.readFileSync(path.resolve("src/App.tsx"), "utf8");

    assert.match(appSrc, /import \{.*lazy, Suspense.*\} from "react"/);
    assert.match(appSrc, /<Suspense fallback=\{<Splash \/>\}>/);
    // Home is lazy for website visitors but starts loading at once in the app or when signed in.
    assert.match(appSrc, /const HomeScreen = lazy\(/);
    assert.match(appSrc, /if \(IS_NATIVE_APP \|\| hasSavedSignIn\(\)\) void loadHome\(\);/);
    assert.match(appSrc, /import \{ LoginPage \} from "\.\/pages\/auth\/LoginPage"/);

    // Secondary heavy routes are lazy-loaded
    for (const screen of [
      "FlovaLandingPage",
      "InsightsScreen",
      "VoiceScreen",
      "GroupsScreen",
      "MoneyScreen",
      "ImportStatementScreen",
      "CommitmentsScreen",
      "WishScreen",
    ]) {
      assert.match(appSrc, new RegExp(`const ${screen} = lazy\\(`));
    }

    // Protected route wrappers and legacy redirects remain intact
    assert.match(appSrc, /<RequireAuth>/);
    assert.match(appSrc, /<RequireOnboarded>/);
    assert.match(appSrc, /<RedirectIfAuthed>/);
    assert.match(appSrc, /path="\/app"/);
    assert.match(appSrc, /path="\/bills"/);
  });
});
