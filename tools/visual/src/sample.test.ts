import { describe, expect, it } from "bun:test";
import { sample } from "./sample";

const names = Array.from({ length: 2000 }, (_, i) => `catalog/block-${i}@state-${i % 7}`);

describe("sample", () => {
  it("keeps everything without a spec", () => {
    expect(sample(names, undefined)).toEqual(names);
  });

  it("keeps about the fraction asked for", () => {
    const kept = sample(names, "1/4").length;
    expect(kept).toBeGreaterThan(450);
    expect(kept).toBeLessThan(550);
  });

  // CI's hinting-on baseline covers the sample; a pull request that adds references mustn't move
  // the others in or out of it, or most of them would have no baseline entry.
  it("keeps or drops each name by itself, so adding or removing names moves no other", () => {
    const before = new Set(sample(names, "1/4"));
    const added = sample(
      ["aaa/first", ...names.slice(0, 1000), "mmm/middle", ...names.slice(1000)],
      "1/4",
    );
    expect(added.filter((name) => !name.endsWith("first") && !name.endsWith("middle"))).toEqual([
      ...before,
    ]);
    const removed = sample(names.slice(1), "1/4");
    expect(removed).toEqual([...before].filter((name) => name !== names[0]));
  });

  it("refuses a fraction that isn't 1/<count>", () => {
    for (const spec of ["0/4", "2/4", "1/0", "1", "a/b"]) {
      expect(() => sample(names, spec)).toThrow("--sample");
    }
  });
});
