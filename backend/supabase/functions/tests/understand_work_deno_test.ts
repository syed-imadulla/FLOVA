import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { cleanResult } from "../understand-work/workResult.ts";

Deno.test("understand-work: keeps a valid answer", () => {
  assertEquals(cleanResult({ category: "service", label: "Mehendi artist", cost_examples: "henna cones or travel" }), {
    category: "service", label: "Mehendi artist", cost_examples: "henna cones or travel",
  });
});

Deno.test("understand-work: unknown category becomes other; junk is cleaned", () => {
  const r = cleanResult({ category: "astronaut", label: "  <b>Tailor</b>\n", cost_examples: 42 });
  assertEquals(r.category, "other");
  assertEquals(r.label, "b Tailor /b");
  assertEquals(r.label?.includes("<"), false);
  assertEquals(r.cost_examples, null);
});

Deno.test("understand-work: missing or broken output is safe", () => {
  assertEquals(cleanResult(null), { category: "other", label: null, cost_examples: null });
  assertEquals(cleanResult({ category: "DRIVER", label: "x".repeat(99) }).category, "driver");
  assertEquals(cleanResult({ label: "x".repeat(99) }).label?.length, 40);
});
