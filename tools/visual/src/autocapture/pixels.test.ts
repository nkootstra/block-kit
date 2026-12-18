import { describe, expect, it } from "bun:test";
import type { DriftReport, PixelChange } from "../drift";
import { type CheckPixels, pixelKey, pixelReport } from "./pixels";

const report: DriftReport = {
  unchanged: [],
  drifted: [
    { name: "a", captured: "2026-01-01", changes: ["1 of 2 nodes differ"] },
    { name: "b", captured: "2026-01-01", changes: ["1 of 2 nodes differ"] },
  ],
  payloadChanged: [],
  new: [],
  skipped: [],
  notCaptured: [],
};
const committed = new Map([
  ["a", "<a>"],
  ["b", "<b>"],
]);
const captured = new Map([
  ["a", "<a2>"],
  ["b", "<b2>"],
]);
const movedA: PixelChange = { name: "a", before: 0.5, after: 1, gained: [] };
const brokenB: PixelChange = {
  name: "b",
  before: 100,
  after: 100,
  gained: [],
  error: "not compared",
};

/** A pixel check that returns `changes` and counts how often it rendered. */
function stub(changes: PixelChange[]) {
  const calls: string[][] = [];
  const check: CheckPixels = async (drifted) => {
    calls.push(drifted);
    return changes;
  };
  return { check, calls };
}

describe("pixelReport", () => {
  it("renders the drifted references and keeps as drifted only what moves", async () => {
    const { check, calls } = stub([movedA]);
    const out = await pixelReport({
      report,
      committed,
      captured,
      key: "k",
      saved: undefined,
      check,
    });
    expect(calls).toEqual([["a", "b"]]);
    expect(out.report.drifted.map((d) => d.name)).toEqual(["a"]);
    expect(out.report.markupOnly).toEqual(["b"]);
    expect(out.reused).toBe(false);
    expect(out.save).toEqual({ key: "k", changes: [movedA] });
  });

  it("takes a saved check of the same references instead of rendering again", async () => {
    const { check, calls } = stub([]);
    const saved = { key: "k", changes: [movedA] };
    const out = await pixelReport({ report, committed, captured, key: "k", saved, check });
    expect(calls).toEqual([]);
    expect(out.reused).toBe(true);
    expect(out.report.drifted.map((d) => d.name)).toEqual(["a"]);
    expect(out.save).toBeUndefined();
  });

  it("renders again when what the saved check read has changed", async () => {
    const { check, calls } = stub([]);
    const saved = { key: "other", changes: [movedA] };
    const out = await pixelReport({ report, committed, captured, key: "k", saved, check });
    expect(calls).toHaveLength(1);
    expect(out.report.drifted).toEqual([]);
  });

  it("saves a check that couldn't compare a reference, with that reference's error", async () => {
    const { check } = stub([movedA, brokenB]);
    const out = await pixelReport({
      report,
      committed,
      captured,
      key: "k",
      saved: undefined,
      check,
    });
    expect(out.save).toEqual({ key: "k", changes: [movedA, brokenB] });
    expect(out.report.drifted.map((d) => d.name)).toEqual(["a", "b"]);
  });

  it("renders again only what a saved check couldn't compare, and keeps the rest", async () => {
    const fixedB: PixelChange = { name: "b", before: 0.5, after: 3, gained: [] };
    const { check, calls } = stub([fixedB]);
    const saved = { key: "k", changes: [movedA, brokenB] };
    const out = await pixelReport({ report, committed, captured, key: "k", saved, check });
    expect(calls).toEqual([["b"]]);
    expect(out.reused).toBe(true);
    expect(out.report.drifted.map((d) => d.pixels)).toEqual([movedA, fixedB]);
    expect(out.save).toEqual({ key: "k", changes: [movedA, fixedB] });
  });

  it("drops a not-compared reference that renders the second time without moving", async () => {
    const { check } = stub([]);
    const saved = { key: "k", changes: [movedA, brokenB] };
    const out = await pixelReport({ report, committed, captured, key: "k", saved, check });
    expect(out.report.drifted.map((d) => d.name)).toEqual(["a"]);
    expect(out.report.markupOnly).toEqual(["b"]);
  });
});

describe("pixelKey", () => {
  it("changes with the code that renders ours and with either side of a reference", () => {
    const key = pixelKey("head", ["a"], committed, captured);
    expect(pixelKey("head", ["a"], committed, captured)).toBe(key);
    expect(pixelKey("head+diff", ["a"], committed, captured)).not.toBe(key);
    expect(pixelKey("head", ["a"], new Map([["a", "<a3>"]]), captured)).not.toBe(key);
    expect(pixelKey("head", ["a"], committed, new Map([["a", "<a3>"]]))).not.toBe(key);
  });

  it("covers the @open a @pick reads its list from", () => {
    const sides = new Map([
      ["f@pick", "<p>"],
      ["f@open", "<o>"],
    ]);
    const key = pixelKey("head", ["f@pick"], sides, sides);
    const openChanged = new Map([...sides, ["f@open", "<o2>"]]);
    expect(pixelKey("head", ["f@pick"], sides, openChanged)).not.toBe(key);
  });
});
