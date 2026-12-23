import { describe, expect, it } from "bun:test";
import type { Result } from "./baseline";
import { compareAll } from "./workers";

const result = (name: string, error?: string): Result => ({
  name,
  reference: { width: 1, height: 1 },
  actual: { width: 1, height: 1 },
  mismatch: 0,
  ratio: 0,
  ...(error && { error }),
});

/** Runs `names` with stand-in browsers, numbered as they open, that `compare` draws in. */
async function run(
  names: string[],
  workers: number,
  compare: (name: string, browser: number) => Promise<Result> = async (name) => result(name),
) {
  let opened = 0;
  const closed: number[] = [];
  const results = await compareAll({
    names,
    workers,
    timeout: 100,
    open: async () => ++opened,
    close: async (browser: number) => closed.push(browser),
    compare,
    broken: (name, error) => result(name, error.message),
  });
  return { rows: results.map((r) => (r.error ? `${r.name}: ${r.error}` : r.name)), opened, closed };
}

describe("compareAll", () => {
  it("gives the results in the order of the names, whichever finishes first", async () => {
    const delay: Record<string, number> = { a: 30, b: 1, c: 15, d: 1 };
    const { rows } = await run(["a", "b", "c", "d"], 4, async (name) => {
      await Bun.sleep(delay[name]!);
      return result(name);
    });
    expect(rows).toEqual(["a", "b", "c", "d"]);
  });

  it("compares as many at a time as there are workers, each in its own browser", async () => {
    const busy = new Set<number>();
    let most = 0;
    const { opened, closed } = await run(["a", "b", "c", "d", "e"], 2, async (name, browser) => {
      expect(busy.has(browser)).toBe(false);
      busy.add(browser);
      most = Math.max(most, busy.size);
      await Bun.sleep(5);
      busy.delete(browser);
      return result(name);
    });
    expect(most).toBe(2);
    expect(opened).toBe(2);
    expect(closed.toSorted()).toEqual([1, 2]);
  });

  it("opens no more browsers than there are names", async () => {
    expect((await run(["a"], 4)).opened).toBe(1);
    expect((await run([], 4)).opened).toBe(0);
  });

  it("fails the name whose browser broke, and goes on in a new one", async () => {
    const { rows, opened, closed } = await run(["a", "b", "c"], 1, async (name, browser) => {
      if (name === "a") throw new Error("crashed");
      // The first browser is gone: anything still drawn in it would fail too.
      if (browser === 1) throw new Error("drawn in the broken browser");
      return result(name);
    });
    expect(rows).toEqual(["a: crashed", "b", "c"]);
    expect(opened).toBe(2);
    expect(closed).toEqual([1, 2]);
  });

  it("fails a name that never finishes, while the others go on", async () => {
    const { rows } = await run(["a", "b", "c", "d"], 2, (name) =>
      name === "b" ? new Promise(() => {}) : Promise.resolve(result(name)),
    );
    expect(rows).toEqual(["a", "b: Not finished after 0.1 seconds", "c", "d"]);
  });

  it("fails the run when a browser can't start", async () => {
    const error = await compareAll({
      names: ["a"],
      workers: 1,
      timeout: 100,
      open: () => Promise.reject(new Error("no browser")),
      close: async () => {},
      compare: async (name) => result(name),
      broken: (name) => result(name, "broken"),
    }).catch((err: Error) => err.message);
    expect(error).toBe("no browser");
  });
});
