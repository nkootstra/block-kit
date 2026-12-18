/**
 * Records the baselines from the reports of a sharded comparison, as one full run of compare.ts
 * with --update-baseline would. CI compares main's fixtures in parallel slices, each writing its
 * results to report.json, and merges them here.
 *
 *   bun tools/visual/src/merge-baseline.ts --update-baseline[=lower] [--tolerance=0.1]
 *     [--platform=linux] [--hinting] [--sample=1/<count>] [--fixtures=<dir>] <report.json>...
 *
 * Fails, writing nothing, unless the reports together hold exactly one result for every reference
 * (baseline.ts `mergeReports`), so a missing slice can't drop fixtures from the baselines.
 * --platform names the baselines to update (default: this machine's), which must be the platform
 * the slices ran on. --hinting updates the `<platform>-hinted` baselines of compare.ts --hinting.
 * --sample says the reports cover only that sample of the references (sample.ts; CI's hinting-on
 * comparison runs --sample=1/4 in two slices): they must cover it exactly, and a rewrite keeps only
 * its fixtures. --fixtures reads the references and writes the baselines in another directory.
 */
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  type Baseline,
  baselineFiles,
  mergeReports,
  referenceNames,
  type Result,
  TOLERANCE,
  updateBaselines,
} from "./baseline";
import type { TextBaseline } from "./textRuns";
import { numberOption, option, positional } from "./args";
import { FIXTURES as DEFAULT_FIXTURES } from "./paths";
import { sample } from "./sample";

const args = process.argv.slice(2);
const updateBaseline = args.find((a) => /^--update-baseline(=lower)?$/.test(a));
if (!updateBaseline) throw new Error("pass --update-baseline or --update-baseline=lower");
const lowerOnly = updateBaseline === "--update-baseline=lower";
const tolerance = numberOption(args, "tolerance", TOLERANCE);
const platform = option(args, "platform") ?? process.platform;
const files = positional(args);
if (files.length === 0) throw new Error("pass the slices' report.json files");

const reports: Result[][] = await Promise.all(files.map((file) => Bun.file(resolve(file)).json()));
const FIXTURES = resolve(option(args, "fixtures") ?? DEFAULT_FIXTURES);
const results = mergeReports(
  reports,
  sample(await referenceNames(FIXTURES), option(args, "sample")),
);

const { visual: BASELINE, text: TEXT_BASELINE } = baselineFiles(FIXTURES, platform, {
  hinting: args.includes("--hinting"),
});
const read = async <T>(file: string, empty: T): Promise<T> =>
  existsSync(file) ? await Bun.file(file).json() : empty;
const next = updateBaselines(
  {
    visual: await read<Baseline>(BASELINE, {}),
    text: await read<TextBaseline>(TEXT_BASELINE, {}),
  },
  results,
  { full: true, lowerOnly, tolerance },
);
await writeFile(BASELINE, `${JSON.stringify(next.visual, null, 2)}\n`);
console.log(`baseline: ${BASELINE}`);
await writeFile(TEXT_BASELINE, `${JSON.stringify(next.text, null, 2)}\n`);
console.log(`text baseline: ${TEXT_BASELINE}`);
console.log(`${results.length} fixtures from ${files.length} reports`);
