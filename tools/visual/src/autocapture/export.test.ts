import { describe, expect, it } from "bun:test";
import { exportFileName, readInChunks } from "./export";

describe("exportFileName", () => {
  const stamp = "2026-12-16T14-27-56-528Z";
  it("names a finished run, a stopped one and an export of the stored session apart", () => {
    expect(exportFileName(stamp, "finished")).toBe(`block-kit-refs-${stamp}.json`);
    expect(exportFileName(stamp, "partial")).toBe(`block-kit-refs-${stamp}-partial.json`);
    expect(exportFileName(stamp, "export")).toBe(`block-kit-refs-${stamp}-export.json`);
  });
});

describe("readInChunks", () => {
  it("joins slices read from the page into the whole string, however it divides", async () => {
    const whole = "x".repeat(25) + "é" + "y".repeat(10);
    const reads: [number, number][] = [];
    const read = async (from: number, to: number) => {
      reads.push([from, to]);
      return whole.slice(from, to);
    };
    expect(await readInChunks(whole.length, 10, read)).toBe(whole);
    expect(reads).toEqual([
      [0, 10],
      [10, 20],
      [20, 30],
      [30, 36],
    ]);
  });

  it("reads nothing from an empty string", async () => {
    expect(await readInChunks(0, 10, async () => "never")).toBe("");
  });
});
