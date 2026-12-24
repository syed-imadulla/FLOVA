// =====================================================================
// Home screen widget taps: the link must survive a cold start, where the
// sign-in redirect to Home would otherwise win.
// =====================================================================
// @ts-ignore
import test from "node:test";
// @ts-ignore
import assert from "node:assert/strict";
import { peekPendingDeepLink, setPendingDeepLink, settlePendingDeepLink } from "../../native/pendingDeepLink";

test("a widget link waits for the sign-in redirect, then clears on arrival", () => {
  setPendingDeepLink("/voice?autoRecord=true", 1_000);
  assert.equal(peekPendingDeepLink(2_000), "/voice?autoRecord=true");
  assert.equal(peekPendingDeepLink(3_000), "/voice?autoRecord=true", "reading twice keeps it");
  settlePendingDeepLink("/app");
  assert.equal(peekPendingDeepLink(3_000), "/voice?autoRecord=true", "another screen does not clear it");
  settlePendingDeepLink("/voice");
  assert.equal(peekPendingDeepLink(3_000), null);
});

test("an old link is ignored", () => {
  setPendingDeepLink("/add", 0);
  assert.equal(peekPendingDeepLink(25_000), null);
});
