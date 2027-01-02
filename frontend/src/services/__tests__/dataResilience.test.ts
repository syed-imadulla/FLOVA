import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { retryRead, sharedInFlight } from "../data";

describe("data loads on a weak network", () => {
  it("retries a network failure, then succeeds", async () => {
    let calls = 0;
    const v = await retryRead(async () => {
      calls++;
      if (calls < 3) throw new Error("TypeError: Failed to fetch");
      return "ok";
    }, [1, 1]);
    assert.equal(v, "ok");
    assert.equal(calls, 3);
  });

  it("does not retry a real error (permission, bad data)", async () => {
    let calls = 0;
    await assert.rejects(retryRead(async () => { calls++; throw new Error("Load profile: permission denied"); }, [1, 1]));
    assert.equal(calls, 1);
  });

  it("gives up after the last wait", async () => {
    let calls = 0;
    await assert.rejects(retryRead(async () => { calls++; throw new Error("network error"); }, [1, 1]));
    assert.equal(calls, 3);
  });

  it("two screens loading together share one request; the next load runs fresh", async () => {
    let calls = 0;
    const load = sharedInFlight(async () => { calls++; await new Promise((r) => setTimeout(r, 5)); return calls; });
    const [a, b] = await Promise.all([load(), load()]);
    assert.equal(a, 1);
    assert.equal(b, 1);
    assert.equal(await load(), 2);
  });
});
