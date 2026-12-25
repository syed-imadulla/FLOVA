import { test } from "node:test";
import assert from "node:assert/strict";
import { UndoableDeletes } from "../../app/undoDelete";

type Item = { id: string };
const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("undo inside the window keeps the entry and never deletes", async () => {
  let deleted = 0;
  let hidden = new Set<string>();
  const d = new UndoableDeletes<Item>((h) => (hidden = h), () => {}, 30);
  d.schedule({ id: "a" }, async () => void deleted++);
  assert.deepEqual([...hidden], ["a"]);
  assert.equal(d.undo("a"), true);
  await tick(50);
  assert.equal(deleted, 0);
  assert.equal(hidden.size, 0);
});

test("the delete runs once the window ends", async () => {
  let deleted = 0;
  const d = new UndoableDeletes<Item>(() => {}, () => {}, 20);
  d.schedule({ id: "a" }, async () => void deleted++);
  await tick(40);
  assert.equal(deleted, 1);
  assert.equal(d.undo("a"), false);
});

test("flush deletes at once (app sent to background) and only once", async () => {
  let deleted = 0;
  const d = new UndoableDeletes<Item>(() => {}, () => {}, 1000);
  d.schedule({ id: "a" }, async () => void deleted++);
  d.schedule({ id: "b" }, async () => void deleted++);
  await d.flush();
  await d.flush();
  assert.equal(deleted, 2);
});

test("a failed delete brings the entry back and reports the error", async () => {
  let hidden = new Set<string>();
  let failed: string | null = null;
  const d = new UndoableDeletes<Item>((h) => (hidden = h), (it) => (failed = it.id), 10);
  d.schedule({ id: "a" }, async () => {
    throw new Error("offline");
  });
  await tick(30);
  assert.equal(failed, "a");
  assert.equal(hidden.size, 0);
});
