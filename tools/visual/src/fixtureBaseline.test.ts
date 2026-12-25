import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { mkdirSync } from "node:fs";
import type { Compared, Failed, Result } from "./baseline";
import type { ColorPair } from "./colorPairs";
import {
  changesAgainstFixtures,
  type FixtureBaselines,
  fixtureChangesMarkdown,
  readFixtureBaselines,
  updateFixtureBaselines,
  writeFixtureBaselines,
} from "./fixtureBaseline";

const pair = (key: string): ColorPair => {
  const [slack = "", ours = ""] = key.split(">");
  return { slack, ours, length: 111, direction: "down", x: 11, y: 52 };
};
const LINE = "#eaeaea>#ffffff";
const FILL = "#f8f8f8>#f0f0f0";
const BORDER = "#dddddd>#e2e2e2";

const result = (name: string, keys?: string[]): Compared => ({
  name,
  reference: { width: 100, height: 100 },
  actual: { width: 100, height: 100 },
  mismatch: 0,
  ratio: 0,
  text: { matched: 0, differences: [], motion: [], missing: [], extra: [], findings: [] },
  ...(keys && { colors: keys.map(pair) }),
});
const failed = (name: string): Failed => ({
  name,
  reference: { width: 0, height: 0 },
  error: "render failed",
});

describe("changesAgainstFixtures", () => {
  const known: FixtureBaselines = { "a/plan": { colors: [FILL] }, "a/plan@dark": { colors: [] } };
  const changes = (...results: Result[]) => changesAgainstFixtures(results, known);

  it("passes a reference whose pairs are all recorded", () => {
    expect(changes(result("a/plan", [FILL]), result("a/plan@dark", []))).toEqual({
      added: [],
      gone: [],
      unrecorded: [],
      unseen: [],
      compared: 2,
    });
  });

  it("finds a new pair, also when another one of the same reference disappeared", () => {
    expect(changes(result("a/plan", [LINE]))).toMatchObject({
      added: [{ name: "a/plan", finding: LINE, detail: "111px down from 11,52" }],
      gone: [{ name: "a/plan", finding: FILL }],
    });
  });

  it("finds a pair in a reference recorded without any", () => {
    expect(changes(result("a/plan@dark", [LINE])).added).toHaveLength(1);
  });

  it("only lists a reference without an entry, and what is in it", () => {
    expect(changes(result("a/new", [LINE]))).toMatchObject({
      added: [],
      unrecorded: ["a/new"],
      unseen: [{ name: "a/new", finding: LINE }],
    });
  });

  it("leaves out what wasn't measured or failed to render", () => {
    expect(changes(result("a/plan"), failed("a/plan@dark"))).toMatchObject({
      gone: [],
      compared: 0,
    });
  });
});

describe("sizes", () => {
  const sized = (ours: number): Compared => ({
    ...result("a/emoji", [FILL]),
    sizes: [{ box: "preview", side: "height", slack: 56.5, ours }],
  });

  it("finds a size that isn't recorded, next to the colors", () => {
    const known = { "a/emoji": { colors: [FILL], sizes: ["preview height 56.5>58"] } };
    expect(changesAgainstFixtures([sized(62)], known)).toEqual({
      added: [{ name: "a/emoji", finding: "preview height 56.5>62", detail: "ours 5.5px taller" }],
      gone: [{ name: "a/emoji", finding: "preview height 56.5>58" }],
      unrecorded: [],
      unseen: [],
      compared: 2,
    });
    expect(changesAgainstFixtures([sized(56)], known).added[0]!.detail).toBe("ours 0.5px shorter");
  });

  it("records them for references that have only colors so far, instead of failing those", () => {
    const known = { "a/emoji": { colors: [FILL] } };
    expect(changesAgainstFixtures([sized(62)], known)).toMatchObject({
      added: [],
      unrecorded: ["a/emoji"],
    });
    expect(updateFixtureBaselines(known, [sized(62)], { full: true, lowerOnly: true })).toEqual({
      "a/emoji": { colors: [FILL], sizes: ["preview height 56.5>62"] },
    });
  });

  it("counts a reference without an entry once", () => {
    expect(changesAgainstFixtures([sized(62)], {}).unrecorded).toEqual(["a/emoji"]);
  });
});

describe("updateFixtureBaselines", () => {
  const before: FixtureBaselines = {
    "a/plan": { colors: [FILL, BORDER] },
    "a/broken": { colors: [FILL] },
    "a/removed": { colors: [FILL] },
  };
  const results = [result("a/plan", [BORDER, LINE]), failed("a/broken"), result("a/new", [LINE])];

  it("with lowerOnly drops pairs that disappeared, adds new references and never a pair to a known one", () => {
    expect(updateFixtureBaselines(before, results, { full: true, lowerOnly: true })).toEqual({
      "a/broken": { colors: [FILL] },
      "a/new": { colors: [LINE] },
      "a/plan": { colors: [BORDER] },
    });
  });

  it("otherwise records what a full run found", () => {
    expect(updateFixtureBaselines(before, results, { full: true, lowerOnly: false })).toEqual({
      "a/broken": { colors: [FILL] },
      "a/new": { colors: [LINE] },
      "a/plan": { colors: [BORDER, LINE] },
    });
  });

  it("keeps the references a partial run didn't compare", () => {
    expect(
      updateFixtureBaselines(before, [result("a/plan", [])], { full: false, lowerOnly: false }),
    ).toEqual({ ...before, "a/plan": { colors: [] } });
  });
});

describe("the files", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "fixture-baseline-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const paths = async () =>
    (await Array.fromAsync(new Bun.Glob("**/*").scan(dir))).toSorted((a, b) => a.localeCompare(b));

  const baselines: FixtureBaselines = {
    "a/plan": { colors: [FILL] },
    "a/plan@open+dark": { colors: [] },
    "a/plan-long": { colors: [LINE] },
  };

  it("keeps one file per fixture, so repairs of two fixtures don't touch the same file", async () => {
    await writeFixtureBaselines(baselines, dir, "linux");
    expect(await paths()).toEqual([
      "a/plan-long.linux.baseline.json",
      "a/plan.linux.baseline.json",
    ]);
    expect(await Bun.file(join(dir, "a/plan.linux.baseline.json")).json()).toEqual({
      "": { colors: [FILL] },
      "@open+dark": { colors: [] },
    });
    expect(await readFixtureBaselines(dir, "linux")).toEqual(baselines);
  });

  it("deletes the file of a fixture that is gone, and leaves another platform's alone", async () => {
    await writeFixtureBaselines(baselines, dir, "linux");
    await writeFixtureBaselines(baselines, dir, "darwin");
    await writeFixtureBaselines({ "a/plan": { colors: [FILL] } }, dir, "linux");
    expect(await paths()).toEqual([
      "a/plan-long.darwin.baseline.json",
      "a/plan.darwin.baseline.json",
      "a/plan.linux.baseline.json",
    ]);
  });

  it("doesn't write a file that already says it", async () => {
    await writeFixtureBaselines(baselines, dir, "linux");
    const file = join(dir, "a/plan.linux.baseline.json");
    utimesSync(file, 1, 1);
    await writeFixtureBaselines(baselines, dir, "linux");
    expect(statSync(file).mtimeMs).toBe(1000);
  });

  it("reads nothing where there are no files yet", async () => {
    mkdirSync(dirname(join(dir, "a/plan.json")), { recursive: true });
    writeFileSync(join(dir, "a/plan.json"), "{}");
    expect(await readFixtureBaselines(dir, "linux")).toEqual({});
    expect(await readFixtureBaselines(join(dir, "missing"), "linux")).toEqual({});
  });
});

describe("fixtureChangesMarkdown", () => {
  it("is empty when nothing changed", () => {
    const none = { added: [], gone: [], unrecorded: [], unseen: [], compared: 3 };
    expect(fixtureChangesMarkdown("T", none)).toBe("");
  });

  it("lists each new pair by reference and sums up the ones that disappeared", () => {
    const names = Array.from({ length: 12 }, (_, i) => `a/f${i}`);
    const markdown = fixtureChangesMarkdown("Slice 1", {
      added: [{ name: "a/plan", finding: LINE, detail: "111px down from 11,52" }],
      gone: names.map((name) => ({ name, finding: FILL })),
      unrecorded: ["a/new"],
      unseen: [{ name: "a/new", finding: BORDER }],
      compared: 13,
    });
    expect(markdown).toBe(`### Slice 1

**New differences**

| Fixture | Slack > ours | Where |
| --- | --- | --- |
| \`a/plan\` | \`#eaeaea>#ffffff\` | 111px down from 11,52 |

**Differences that disappeared**

| Slack > ours | Fixtures |
| --- | --- |
| \`#f8f8f8>#f0f0f0\` | 12: \`a/f0\`, \`a/f1\`, \`a/f2\`, \`a/f3\`, \`a/f4\` and 7 more |

No baseline entry for 1 fixture.
Main will record for them:

| Slack > ours | Fixtures |
| --- | --- |
| \`#dddddd>#e2e2e2\` | 1: \`a/new\` |
`);
  });
});
