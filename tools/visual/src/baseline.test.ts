import { describe, expect, it } from "bun:test";
import {
  baselineFiles,
  type Baselines,
  changesAgainst,
  changesMarkdown,
  mergeReports,
  type Result,
  scoresPixels,
  updateBaselines,
} from "./baseline";
import { shard } from "./shard";

const result = (name: string, percent: number, findings: string[] = []): Result => ({
  name,
  reference: { width: 100, height: 100 },
  actual: { width: 100, height: 100 },
  mismatch: percent * 100,
  ratio: percent / 100,
  text: { matched: 0, differences: [], motion: [], missing: [], extra: [], findings },
});
/** What compare.ts reports for a reference it couldn't compare. */
const failed = (name: string): Result => ({
  name,
  reference: { width: 0, height: 0 },
  error: "render failed",
});

const before: Baselines = {
  visual: { a: 1, b: 2, c: 3, removed: 4 },
  text: { a: ["x|a|0"], b: ["y|b|0", "z|b|0"], c: [], removed: ["w|r|0"] },
};
const tolerance = 0.5;

describe("updateBaselines", () => {
  // a improved, b regressed and lost a finding, c failed, new is new, removed is gone.
  const results = [
    result("a", 0.2),
    result("b", 5, ["y|b|0", "q|b|0"]),
    failed("c"),
    result("new", 7, ["n|new|0"]),
  ];

  it("rewrites both baselines from a full run, dropping removed and failed fixtures", () => {
    expect(updateBaselines(before, results, { full: true, lowerOnly: false, tolerance })).toEqual({
      visual: { a: 0.2, b: 5, new: 7 },
      text: { a: [], b: ["y|b|0", "q|b|0"], new: ["n|new|0"] },
    });
  });

  it("only adds new fixtures and lowers improved ones with lowerOnly", () => {
    expect(updateBaselines(before, results, { full: true, lowerOnly: true, tolerance })).toEqual({
      visual: { a: 0.2, b: 2, c: 3, new: 7, removed: 4 },
      text: { a: [], b: ["y|b|0"], c: [], new: ["n|new|0"], removed: ["w|r|0"] },
    });
  });

  it("ignores an improvement within the tolerance", () => {
    const next = updateBaselines(before, [result("a", 0.6)], {
      full: true,
      lowerOnly: true,
      tolerance,
    });
    expect(next.visual.a).toBe(1);
  });

  it("only updates the fixtures a partial run ran", () => {
    expect(
      updateBaselines(before, [result("b", 5, ["q|b|0"])], {
        full: false,
        lowerOnly: false,
        tolerance,
      }),
    ).toEqual({
      visual: { a: 1, b: 5, c: 3, removed: 4 },
      text: { a: ["x|a|0"], b: ["q|b|0"], c: [], removed: ["w|r|0"] },
    });
  });

  it("records only the text findings of a submitted modal, whose errors Slack's preview never shows", () => {
    const submitted = "m@submit-errors+dark";
    const next = updateBaselines(
      { visual: { [submitted]: 5.67 }, text: {} },
      [result(submitted, 5.67, ["extra|Please complete this required field.|0"])],
      { full: false, lowerOnly: false, tolerance },
    );
    expect(next).toEqual({
      visual: {},
      text: { [submitted]: ["extra|Please complete this required field.|0"] },
    });
  });
});

describe("scoresPixels", () => {
  it("scores every reference but a submitted modal's", () => {
    expect(
      ["m", "m@open", "m@submit-errors", "m@submit-errors+mobile+dark"].map(scoresPixels),
    ).toEqual([true, true, false, false]);
  });
});

describe("mergeReports", () => {
  const references = ["a", "b", "c", "d", "e"];
  const slices = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      shard(references, `${i + 1}/${count}`).map((name) => result(name, 1)),
    );

  it("joins the slices of a sharded run into one full run's results", () => {
    expect(mergeReports(slices(3), references).map((r) => r.name)).toEqual(references);
  });

  it("counts a fixture that failed to render as covered", () => {
    const [first, ...rest] = slices(2);
    const broken = first!.map((r) => failed(r.name));
    expect(mergeReports([broken, ...rest], references)).toHaveLength(references.length);
  });

  it("fails when a slice is missing", () => {
    expect(() => mergeReports(slices(3).slice(1), references)).toThrow("no result for 2: a, d");
  });

  it("fails on results for a fixture without a reference", () => {
    expect(() => mergeReports([...slices(2), [result("gone", 1)]], references)).toThrow(
      "results without a reference: gone",
    );
  });

  it("fails when two slices ran the same fixture", () => {
    const [first] = slices(2);
    expect(() => mergeReports([...slices(2), first!], references)).toThrow(
      "more than one result: a, c, e",
    );
  });

  it("shortens a long list", () => {
    const many = Array.from({ length: 12 }, (_, i) => `f${String(i).padStart(2, "0")}`);
    expect(() => mergeReports([], many)).toThrow("f09 and 2 more");
  });
});

describe("baselineFiles", () => {
  it("names a platform's baselines", () => {
    expect(baselineFiles("/f", "linux")).toEqual({
      visual: "/f/visual-baseline.linux.json",
      text: "/f/text-baseline.linux.json",
    });
  });

  it("keeps the hinting-on comparison's baselines apart", () => {
    expect(baselineFiles("/f", "linux", { hinting: true })).toEqual({
      visual: "/f/visual-baseline.linux-hinted.json",
      text: "/f/text-baseline.linux-hinted.json",
    });
  });
});

describe("changesAgainst", () => {
  const baseline = { same: 1, worse: 1, better: 3, failed: 1, "m/x@submit-errors": 1 };
  const results = [
    result("same", 1.05),
    result("worse", 2.5),
    result("better", 0.5),
    failed("failed"),
    result("new", 4),
    result("m/x@submit-errors", 9),
  ];

  it("sorts each fixture by how far it moved beyond the tolerance", () => {
    expect(changesAgainst(results, baseline, 0.1)).toEqual({
      worse: [{ name: "worse", before: 1, after: 2.5 }],
      better: [{ name: "better", before: 3, after: 0.5 }],
      failed: ["failed"],
      unrecorded: ["new"],
      compared: 3,
    });
  });

  it("counts a move of exactly the tolerance as no change, on either side", () => {
    const changes = changesAgainst(
      [result("up", 1.1), result("down", 0.9)],
      { up: 1, down: 1 },
      0.1,
    );
    expect(changes.worse).toEqual([]);
    expect(changes.better).toEqual([]);
    expect(changesAgainst([result("down", 0.89)], { down: 1 }, 0.1).better).toEqual([
      { name: "down", before: 1, after: 0.89 },
    ]);
  });

  it("reports nothing as changed without a baseline, only as unrecorded", () => {
    const changes = changesAgainst([result("a", 1)], undefined, 0.1);
    expect(changes.unrecorded).toEqual(["a"]);
    expect(changes.worse).toEqual([]);
  });
});

describe("changesMarkdown", () => {
  it("lists the regressions first, largest move first", () => {
    const md = changesMarkdown("Hinting on", {
      worse: [
        { name: "small", before: 1, after: 1.5 },
        { name: "large", before: 1, after: 4 },
      ],
      better: [{ name: "b", before: 3, after: 0.5 }],
      failed: [],
      unrecorded: [],
      compared: 3,
    });
    expect(md).toContain("### Hinting on");
    expect(md).toContain("2 worse, 1 better of 3 fixtures");
    expect(md.indexOf("`large`")).toBeLessThan(md.indexOf("`small`"));
    expect(md).toContain("| `large` | 1.00% | 4.00% | +3.00 |");
    expect(md).toContain("| `b` | 3.00% | 0.50% | -2.50 |");
  });

  it("names the fixtures that failed to render", () => {
    const md = changesMarkdown("Hinting on", {
      worse: [],
      better: [],
      failed: ["a/b", "c"],
      unrecorded: [],
      compared: 2,
    });
    expect(md).toContain("Failed to render: `a/b`, `c`");
  });

  it("says when there is no baseline to compare against yet", () => {
    const md = changesMarkdown("Hinting on", {
      worse: [],
      better: [],
      failed: [],
      unrecorded: ["a", "b"],
      compared: 0,
    });
    expect(md).toContain("No baseline entry for 2 fixtures");
    expect(md).not.toContain("of 0 fixtures");
  });
});
