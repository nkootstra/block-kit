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
    const result = await captureLoop({ ...run.options, retries: 3, unattended: false });
    expect(result).toEqual({ failed: new Map() });
    expect(run.calls).toEqual(["capture a,b,c", "reload", "capture b,c"]);
    expect([...run.recorded]).toEqual(["a", "b", "c"]);
  });

  it("retries a slipped focus in place, without a reload", async () => {
    const run = fake(["a"], { a: ["the Builder page lost focus during the snapshot; resume"] });
    await captureLoop({ ...run.options, retries: 3, unattended: false });
    expect(run.calls).toEqual(["capture a", "capture a"]);
  });

  it("charges each stop to the item that stopped, not the first of the batch", async () => {
    // a is captured each time; b stops twice, within its 2 retries, so the run finishes.
    const run = fake(["a", "b", "c"], { b: [DRIFT, DRIFT] });
    const result = await captureLoop({ ...run.options, retries: 2, unattended: false });
    expect(result.failure).toBeUndefined();
    expect([...run.recorded]).toEqual(["a", "b", "c"]);
  });

  it("stops the run once an item has used up its retries", async () => {
    const run = fake(["a", "b"], { b: [DRIFT, DRIFT, DRIFT] });
    const result = await captureLoop({ ...run.options, retries: 2, unattended: false });
    expect(result.failure).toBe(`Error: b: ${DRIFT}`);
    expect(run.calls.filter((c) => c.startsWith("capture"))).toHaveLength(3);
  });

  it("stops at once on a fault a rerun won't fix", async () => {
    const run = fake(["a", "b"], { a: ["timed out waiting for the interaction"] });
    const result = await captureLoop({ ...run.options, retries: 3, unattended: false });
    expect(result.failure).toBe("Error: a: timed out waiting for the interaction");
    expect(run.calls).toEqual(["capture a,b"]);
  });

  it("unattended, gives up on the item and captures the rest", async () => {
    const run = fake(["a", "b", "c"], { b: ["timed out waiting for the interaction"] });
    const result = await captureLoop({ ...run.options, retries: 3, unattended: true });
    expect(result.failure).toBeUndefined();
    expect(result.failed).toEqual(
      new Map([["b", "Error: b: timed out waiting for the interaction"]]),
    );
    expect(run.calls).toEqual(["capture a,b,c", "reload", "capture c"]);
    expect([...run.recorded]).toEqual(["a", "c"]);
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
