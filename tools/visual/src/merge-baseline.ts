/**
 * Records the baselines from the reports of a sharded comparison, as one full run of compare.ts
 * with --update-baseline would. CI compares main's fixtures in parallel slices, each writing its
 * results to report.json, and merges them here.
 *
 *   bun tools/visual/src/merge-baseline.ts --update-baseline[=lower] [--tolerance=0.1]
 *     [--platform=linux] [--hinting] [--sample=1/<count>] [--compared=<commit>]
 *     [--fixtures=<dir>] [--summary=<file>] <report.json>...
 *
 * Fails, writing nothing, unless the reports together hold exactly one result for every reference
 * (baseline.ts `mergeReports`), so a missing slice can't drop fixtures from the baselines.
 * --platform names the baselines to update (default: this machine's), which must be the platform
 * the slices ran on. --hinting updates the `<platform>-hinted` baselines of compare.ts --hinting.
 * --sample says the reports cover only that sample of the references (sample.ts; CI's hinting-on
 * comparison runs --sample=1/4 in two slices): they must cover it exactly, and a rewrite keeps only
 * its fixtures. --compared names the commit the slices compared, when another is checked out since:
 * the reports must cover that commit's references, and when the ones checked out differ from them,
 * nothing is written and the exit code is 3. The run for the newer commit records those.
 * Without --hinting it also records each fixture's own baseline (fixtureBaseline.ts), with what is
 * new also for =lower: it is on main, where failing the pull requests after it helps nobody.
 * --summary appends what is new there and what disappeared to a file, as Markdown.
 * --fixtures reads the references and writes the baselines in another directory.
 */
import { existsSync } from "node:fs";
import { appendFile, writeFile } from "node:fs/promises";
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
import {
  changesAgainstFixtures,
  fixtureChangesMarkdown,
  readFixtureBaselines,
  updateFixtureBaselines,
  writeFixtureBaselines,
} from "./fixtureBaseline";
import type { TextBaseline } from "./textRuns";
import { numberOption, option, positional } from "./args";
import { FIXTURES as DEFAULT_FIXTURES } from "./paths";
import { REFERENCE_SUFFIX } from "./referenceFile";
import { sample } from "./sample";

/** The references committed at `commit`, by name, with the id of what each holds. */
function referencesAt(commit: string): Map<string, string> {
  const git = Bun.spawnSync(["git", "ls-tree", "-r", "-z", commit, "."], { cwd: FIXTURES });
  if (git.exitCode !== 0) throw new Error(git.stderr.toString());
  const references = new Map<string, string>();
  for (const line of git.stdout.toString().split("\0")) {
    const [entry = "", path = ""] = line.split("\t");
    if (path.endsWith(REFERENCE_SUFFIX))
      references.set(path.slice(0, -REFERENCE_SUFFIX.length), entry);
  }
  return references;
}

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
const compared = option(args, "compared");
const then = compared === undefined ? undefined : referencesAt(compared);
const results = mergeReports(
  reports,
  sample(then ? [...then.keys()] : await referenceNames(FIXTURES), option(args, "sample")),
);
if (then) {
  const now = referencesAt("HEAD");
  const moved = [...new Set([...then.keys(), ...now.keys()])].filter(
    (name) => then.get(name) !== now.get(name),
  );
  if (moved.length > 0) {
    console.log(
      `Nothing recorded: ${moved.length} ${moved.length === 1 ? "reference" : "references"} changed on main since ${compared!.slice(0, 7)}, which this run compared. The run for the newer commit records the baseline, for this one too.`,
    );
    process.exit(3);
  }
}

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
// The hinting-on comparison doesn't look for what these record.
if (!args.includes("--hinting")) {
  const recorded = await readFixtureBaselines(FIXTURES, platform);
  await writeFixtureBaselines(
    updateFixtureBaselines(recorded, results, { full: true, lowerOnly: false }),
    FIXTURES,
    platform,
  );
  console.log(`fixture baselines: ${FIXTURES}/**/*.${platform}.baseline.json`);
  const summary = option(args, "summary");
  if (summary) {
    const changes = changesAgainstFixtures(results, recorded);
    await appendFile(
      summary,
      fixtureChangesMarkdown("Color differences recorded", changes, { recording: true }),
    );
  }
}
console.log(`${results.length} fixtures from ${files.length} reports`);
