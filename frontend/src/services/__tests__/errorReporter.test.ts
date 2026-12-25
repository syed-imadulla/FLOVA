import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport, scrub } from "../errorReporter";

test("scrub removes emails, amounts, long numbers, tokens and query strings", () => {
  const out = scrub(
    "Failed for ravi@example.com paying ₹1,500 to 9876543210 at https://x.supabase.co/rest/v1/tx?select=*&id=eq.5 token eyJabc.def.ghi",
    500
  );
  assert.ok(!out.includes("ravi@example.com"));
  assert.ok(!out.includes("1,500"));
  assert.ok(!out.includes("9876543210"));
  assert.ok(!out.includes("select=*"));
  assert.ok(!out.includes("eyJabc"));
  assert.ok(out.includes("https://x.supabase.co/rest/v1/tx"));
});

test("reports keep only the path, and cap message and stack length", () => {
  const e = new Error("x".repeat(900));
  const r = buildReport("render", e, "/people/123?tab=owed#top");
  assert.equal(r.route, "/people/123");
  assert.equal(r.message.length, 500);
  assert.ok((r.stack ?? "").length <= 4000);
  assert.equal(r.kind, "render");
});

test("non-Error values still make a report", () => {
  assert.equal(buildReport("unhandled", "network down", "/").message, "network down");
  assert.equal(buildReport("unhandled", { weird: true }, "/").message, "Unknown error");
});
