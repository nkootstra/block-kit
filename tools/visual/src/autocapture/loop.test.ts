import { describe, expect, it } from "bun:test";
import type { Item } from "./items";
import { captureLoop, stoppedOn } from "./loop";

const item = (name: string): Item => ({ name, payload: { blocks: [] } });
const DRIFT =
  "the Builder loaded a stylesheet that repeats rules it already had; reload the Builder and resume";

/**
 * A stand-in for capture.js and the page: it captures items in order and stops on an item while
 * `stops` has an error queued for it.
 */
function fake(names: string[], stops: Record<string, string[]>) {
  const recorded = new Set<string>();
  const calls: string[] = [];
  return {
    calls,
    recorded,
    options: {
      todo: names.map(item),
      capture: async (todo: Item[]) => {
        calls.push(`capture ${todo.map((i) => i.name).join(",")}`);
        for (const { name } of todo) {
          const error = stops[name]?.shift();
          if (error) return `Error: ${name}: ${error}`;
          recorded.add(name);
        }
        return undefined;
      },
      reload: async () => void calls.push("reload"),
      remaining: async (failed: Set<string>) =>
        names.filter((n) => !recorded.has(n) && !failed.has(n)).map(item),
      log: () => {},
    },
  };
}

describe("captureLoop", () => {
  it("reloads after stylesheet drift and resumes from the item that stopped", async () => {
    const run = fake(["a", "b", "c"], { b: [DRIFT] });
    const result = await captureLoop({
      ...run.options,
      retries: 3,
      unattended: false,
    });
    expect(result).toEqual({ failed: new Map() });
    expect(run.calls).toEqual(["capture a,b,c", "reload", "capture b,c"]);
    expect([...run.recorded]).toEqual(["a", "b", "c"]);
  });

  it("retries a slipped focus in place, without a reload", async () => {
    const run = fake(["a"], {
      a: ["the Builder page lost focus during the snapshot; resume"],
    });
    await captureLoop({ ...run.options, retries: 3, unattended: false });
    expect(run.calls).toEqual(["capture a", "capture a"]);
  });

  it("charges each stop to the item that stopped, not the first of the batch", async () => {
    // a is captured each time; b stops twice, within its 2 retries, so the run finishes.
    const run = fake(["a", "b", "c"], { b: [DRIFT, DRIFT] });
    const result = await captureLoop({
      ...run.options,
      retries: 2,
      unattended: false,
    });
    expect(result.failure).toBeUndefined();
    expect([...run.recorded]).toEqual(["a", "b", "c"]);
  });

  it("stops the run once an item has used up its retries", async () => {
    const run = fake(["a", "b"], { b: [DRIFT, DRIFT, DRIFT] });
    const result = await captureLoop({
      ...run.options,
      retries: 2,
      unattended: false,
    });
    expect(result.failure).toBe(`Error: b: ${DRIFT}`);
    expect(run.calls.filter((c) => c.startsWith("capture"))).toHaveLength(3);
  });

  for (const unattended of [false, true])
    it(`gives up at once on a payload the Builder rejects and goes on, unattended: ${unattended}`, async () => {
      const rejected = "the Builder rejected the payload: Invalid trigger url. (line 7)";
      const run = fake(["a", "b", "c"], { b: [rejected] });
      const result = await captureLoop({ ...run.options, retries: 3, unattended });
      expect(result).toEqual({ failed: new Map([["b", `Error: b: ${rejected}`]]) });
      expect(run.calls.filter((c) => c.startsWith("capture"))).toEqual([
        "capture a,b,c",
        "capture c",
      ]);
      expect([...run.recorded]).toEqual(["a", "c"]);
    });

  const REFUSED = "Slack's server didn't check the payload: ratelimited";
  const captures = (run: { calls: string[] }) =>
    run.calls.filter((c) => c.startsWith("capture")).length;

  it("tries an item again when Slack's server fails", async () => {
    const run = fake(["a", "b"], { a: [REFUSED, REFUSED] });
    const result = await captureLoop({ ...run.options, retries: 2, unattended: false });
    expect(result).toEqual({ failed: new Map() });
    expect([...run.recorded]).toEqual(["a", "b"]);
  });

  it("gives up on an item Slack's server keeps failing on and goes on", async () => {
    const run = fake(["a", "b"], { a: Array(3).fill(REFUSED) });
    const result = await captureLoop({ ...run.options, retries: 2, unattended: false });
    expect(result).toEqual({ failed: new Map([["a", `Error: a: ${REFUSED}`]]) });
    expect(captures(run)).toBe(4);
    expect([...run.recorded]).toEqual(["b"]);
  });

  const refuseAll = (names: string[]) =>
    fake(names, Object.fromEntries(names.map((n) => [n, Array(9).fill(REFUSED)])));

  it("stops when Slack's server fails on three fixtures in a row", async () => {
    const run = refuseAll(["a", "a@dark", "b", "c", "d"]);
    const result = await captureLoop({ ...run.options, retries: 1, unattended: false });
    expect(result.failure).toBe(
      `Error: c: ${REFUSED}\nSlack's server failed on 3 fixtures in a row`,
    );
    expect([...result.failed.keys()]).toEqual(["a", "a@dark", "b"]);
    expect(captures(run)).toBe(8);
  });

  it("goes on when Slack's server fails on three fixtures with a capture in between", async () => {
    const run = fake(["a", "b", "c", "d"], {
      a: [REFUSED],
      b: [REFUSED],
      d: [REFUSED],
    });
    const result = await captureLoop({ ...run.options, retries: 0, unattended: false });
    expect(result.failure).toBeUndefined();
    expect([...result.failed.keys()]).toEqual(["a", "b", "d"]);
  });

  it("goes on when the server answered about another payload in between", async () => {
    const run = fake(["a", "b", "c", "d"], {
      a: [REFUSED],
      b: [REFUSED],
      c: ["the Builder rejected the payload: Invalid trigger url. (line 7)"],
      d: [REFUSED],
    });
    const result = await captureLoop({ ...run.options, retries: 0, unattended: false });
    expect(result.failure).toBeUndefined();
    expect(result.failed.size).toBe(4);
  });

  it("unattended, goes on through a failing server, trying each item once after three", async () => {
    const run = refuseAll(["a", "b", "c", "d", "e"]);
    const result = await captureLoop({ ...run.options, retries: 3, unattended: true });
    expect(result.failure).toBeUndefined();
    expect(result.failed.size).toBe(5);
    expect(captures(run)).toBe(4 + 4 + 4 + 1 + 1);
  });

  it("stops at once on a fault a rerun won't fix", async () => {
    const run = fake(["a", "b"], {
      a: ["timed out waiting for the interaction"],
    });
    const result = await captureLoop({
      ...run.options,
      retries: 3,
      unattended: false,
    });
    expect(result.failure).toBe("Error: a: timed out waiting for the interaction");
    expect(run.calls).toEqual(["capture a,b"]);
  });

  it("unattended, gives up on the item and captures the rest", async () => {
    const run = fake(["a", "b", "c"], {
      b: ["timed out waiting for the interaction"],
    });
    const result = await captureLoop({
      ...run.options,
      retries: 3,
      unattended: true,
    });
    expect(result.failure).toBeUndefined();
    expect(result.failed).toEqual(
      new Map([["b", "Error: b: timed out waiting for the interaction"]]),
    );
    expect(run.calls).toEqual(["capture a,b,c", "reload", "capture c"]);
    expect([...run.recorded]).toEqual(["a", "c"]);
  });
});

describe("captureLoop at the end of a run", () => {
  it("doesn't reload the Builder when the last item was given up on and nothing is left", async () => {
    // The live full run hung here: it reloaded a Builder after the last give-up, with nothing to
    // resume, and never got to write its result.
    const run = fake(["a", "b"], { b: ["step 1 finds no arrow-2"] });
    const result = await captureLoop({
      ...run.options,
      retries: 3,
      unattended: true,
    });
    expect([...result.failed.keys()]).toEqual(["b"]);
    expect(run.calls).toEqual(["capture a,b"]);
  });

  it("still reloads before the next capture when something is left after a give-up", async () => {
    const run = fake(["a", "b", "c"], { a: ["step 1 finds no arrow-2"] });
    await captureLoop({ ...run.options, retries: 3, unattended: true });
    expect(run.calls).toEqual(["capture a,b,c", "reload", "capture b,c"]);
  });

  it("ends with a failure, not a hang, when the Builder can't be reloaded", async () => {
    const run = fake(["a", "b"], { a: [DRIFT] });
    const result = await captureLoop({
      ...run.options,
      reload: async () => {
        throw new Error("Block Kit Builder didn't open within 2 min");
      },
      retries: 3,
      unattended: true,
    });
    expect(result.failure).toBe(
      "reloading the Builder failed: Block Kit Builder didn't open within 2 min",
    );
  });

  it("reports a stall like any other stop: reload and resume", async () => {
    const run = fake(["a", "b"], {
      a: ["stalled: no progress for 5 min (recorded=0 seq=3)"],
    });
    const result = await captureLoop({
      ...run.options,
      retries: 3,
      unattended: false,
    });
    expect(result.failure).toBeUndefined();
    expect(run.calls).toEqual(["capture a,b", "reload", "capture a,b"]);
  });
});

describe("stoppedOn", () => {
  const todo = ["a", "a@dark", "b"].map(item);

  it("takes the item capture.js names, else the first still to capture", () => {
    expect(stoppedOn("Error: a@dark: the Builder kept showing the previous payload", todo)).toBe(
      "a@dark",
    );
    expect(stoppedOn("page.evaluate: Execution context was destroyed", todo)).toBe("a");
    expect(stoppedOn("anything", [])).toBeUndefined();
  });
});
