import { describe, expect, it } from "bun:test";
import { compareOptions } from "./compareOptions";

describe("compareOptions", () => {
  it("draws with hinting off and uses the platform's baselines by default", () => {
    const options = compareOptions([], "linux", "/f");
    expect(options.hinting).toBe(false);
    expect(options.launch.args).toContain("--font-render-hinting=none");
    expect(options.baselines).toEqual({
      visual: "/f/visual-baseline.linux.json",
      text: "/f/text-baseline.linux.json",
    });
  });

  it("draws with hinting on and uses the hinted baselines with --hinting", () => {
    const options = compareOptions(["--hinting", "catalog/"], "linux", "/f");
    expect(options.hinting).toBe(true);
    expect(options.launch.args?.filter((arg) => arg.includes("font-render-hinting"))).toEqual([]);
    expect(options.baselines).toEqual({
      visual: "/f/visual-baseline.linux-hinted.json",
      text: "/f/text-baseline.linux-hinted.json",
    });
  });

  it("picks the sample, then the slice of it", () => {
    const names = Array.from({ length: 400 }, (_, i) => `n${i}`);
    const all = compareOptions(["--sample=1/4"], "linux", "/f").select(names);
    const first = compareOptions(["--sample=1/4", "--shard=1/2"], "linux", "/f").select(names);
    const second = compareOptions(["--sample=1/4", "--shard=2/2"], "linux", "/f").select(names);
    expect(all.length).toBeLessThan(names.length);
    expect([...first, ...second].toSorted()).toEqual(all.toSorted());
    expect(compareOptions([], "linux", "/f").select(names)).toEqual(names);
  });

  it("compares one reference at a time unless --workers says otherwise", () => {
    expect(compareOptions([], "linux", "/f").workers).toBe(1);
    expect(compareOptions(["--workers=4"], "linux", "/f").workers).toBe(4);
  });

  it.each(["0", "1.5", "-2"])("refuses --workers=%s", (count) => {
    expect(() => compareOptions([`--workers=${count}`], "linux", "/f")).toThrow(
      `--workers takes a whole number of 1 or more, not "${count}"`,
    );
  });

  it("gives each reference two minutes, or what --timeout says in seconds", () => {
    expect(compareOptions([], "linux", "/f").timeout).toBe(120_000);
    expect(compareOptions(["--timeout=5"], "linux", "/f").timeout).toBe(5_000);
  });
});
