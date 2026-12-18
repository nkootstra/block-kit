// Runs changes.ts and merge-baseline.ts as CI does, on files in a temporary directory.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Result } from "./baseline";
import { sample } from "./sample";

const result = (name: string, percent: number, error?: string): Result => ({
  name,
  reference: { width: 1, height: 1 },
  actual: { width: 1, height: 1 },
  mismatch: 0,
  ratio: percent / 100,
  ...(error
    ? { error }
    : { text: { matched: 0, differences: [], motion: [], missing: [], extra: [], findings: [] } }),
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "visual-cli-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (script: string, args: string[]) => {
  const proc = Bun.spawnSync(["bun", join(import.meta.dir, script), ...args], { cwd: dir });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
};
const write = (name: string, value: unknown) => {
  writeFileSync(join(dir, name), JSON.stringify(value));
  return join(dir, name);
};

describe("changes.ts", () => {
  it("compares the reports against the baseline it's given, with its tolerance", () => {
    const report = write("report.json", [result("a", 1.3), result("b", 0.5), result("c", 9, "x")]);
    const baseline = write("baseline.json", { a: 1, b: 1 });
    const loose = run("changes.ts", [
      "--title=T",
      `--baseline=${baseline}`,
      "--tolerance=0.5",
      report,
    ]);
    expect(loose.code).toBe(0);
    expect(loose.out).toContain("0 worse, 0 better of 2 fixtures");
    expect(loose.out).toContain("Failed to render: `c`");
    const tight = run("changes.ts", ["--title=T", `--baseline=${baseline}`, report]);
    expect(tight.out).toContain("1 worse, 1 better of 2 fixtures");
  });

  it("fails without reports, so CI's step can't pass with an empty summary", () => {
    expect(run("changes.ts", ["--title=T"]).code).not.toBe(0);
  });
});

describe("merge-baseline.ts", () => {
  const names = Array.from({ length: 40 }, (_, i) => `catalog/block-${i}`);
  beforeEach(() => {
    for (const name of names) {
      mkdirSync(join(dir, "fixtures/catalog"), { recursive: true });
      writeFileSync(join(dir, `fixtures/${name}.reference.html.br`), "");
    }
  });
  const merge = (args: string[], reports: Result[][]) =>
    run("merge-baseline.ts", [
      "--update-baseline",
      "--platform=linux",
      `--fixtures=${join(dir, "fixtures")}`,
      ...args,
      ...reports.map((r, i) => write(`report-${i}.json`, r)),
    ]);

  it("records the hinted sample's baseline from slices that cover the sample", () => {
    const sampled = sample(names, "1/4");
    const half = Math.ceil(sampled.length / 2);
    const out = merge(
      ["--hinting", "--sample=1/4"],
      [
        sampled.slice(0, half).map((n) => result(n, 1)),
        sampled.slice(half).map((n) => result(n, 2)),
      ],
    );
    expect(out.code).toBe(0);
    const written = JSON.parse(
      readFileSync(join(dir, "fixtures/visual-baseline.linux-hinted.json"), "utf8"),
    );
    expect(Object.keys(written).toSorted()).toEqual(sampled.toSorted());
  });

  it("refuses reports that miss part of the sample, writing nothing", () => {
    const sampled = sample(names, "1/4");
    const out = merge(["--hinting", "--sample=1/4"], [sampled.slice(1).map((n) => result(n, 1))]);
    expect(out.code).not.toBe(0);
    expect(() => readFileSync(join(dir, "fixtures/visual-baseline.linux-hinted.json"))).toThrow();
  });
});
