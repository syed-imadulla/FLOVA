import test from "node:test";
import assert from "node:assert/strict";
import { parseSlowWeekCommand } from "../../stability/slowWeekCommand";

test("slow-week command: keep phrases in English and Hinglish", () => {
  assert.deepEqual(parseSlowWeekCommand("Keep 1000 for slow week"), { action: "keep", amountRupees: 1000 });
  assert.deepEqual(parseSlowWeekCommand("slow week ke liye 500 rakh do"), { action: "keep", amountRupees: 500 });
  assert.deepEqual(parseSlowWeekCommand("buffer mein 1,500 daal do"), { action: "keep", amountRupees: 1500 });
  assert.deepEqual(parseSlowWeekCommand("save 250.50 in slow-week money"), { action: "keep", amountRupees: 250.5 });
  assert.deepEqual(parseSlowWeekCommand("धीमे हफ्ते के लिए 800 रख दो"), { action: "keep", amountRupees: 800 });
});

test("slow-week command: use phrases are not mistaken for the status question", () => {
  assert.deepEqual(parseSlowWeekCommand("Use 500 from slow week money"), { action: "use", amountRupees: 500 });
  assert.deepEqual(parseSlowWeekCommand("slow week se 700 nikal lo"), { action: "use", amountRupees: 700 });
  assert.deepEqual(parseSlowWeekCommand("take 300 from buffer"), { action: "use", amountRupees: 300 });
});

test("slow-week command: questions, plain spends and out-of-range amounts are ignored", () => {
  assert.equal(parseSlowWeekCommand("Am I ready for a slow week?"), null);
  assert.equal(parseSlowWeekCommand("can I keep 500 for slow week"), null);
  assert.equal(parseSlowWeekCommand("how much is in my buffer"), null);
  assert.equal(parseSlowWeekCommand("spent 200 on lunch"), null);
  assert.equal(parseSlowWeekCommand("keep 0 for slow week"), null);
  assert.equal(parseSlowWeekCommand("keep 2000000 for slow week"), null);
  assert.equal(parseSlowWeekCommand(""), null);
});
