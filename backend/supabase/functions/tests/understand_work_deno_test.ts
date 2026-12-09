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

import { modelOptions, pickModels } from "../understand-work/workResult.ts";

Deno.test("understand-work: picks models Groq actually offers", () => {
  const listed = ["whisper-large-v3", "openai/gpt-oss-20b", "meta-llama/llama-prompt-guard-2-22m", "qwen/qwen3.8-27b", "openai/gpt-oss-120b"];
  assertEquals(pickModels(listed), ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"]);
  assertEquals(pickModels(listed, "qwen/qwen3.8-27b")[0], "qwen/qwen3.8-27b");
  assertEquals(pickModels([]).length, 3);
  assertEquals(modelOptions("openai/gpt-oss-120b").reasoning_effort, "low");
});
