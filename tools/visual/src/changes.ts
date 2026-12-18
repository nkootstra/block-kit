/**
 * Prints, as Markdown, how the fixtures of one or more compare.ts reports moved against a baseline:
 * what CI's hinting-on comparison writes to its step summary instead of failing.
 *
 *   bun tools/visual/src/changes.ts --title=<heading> [--baseline=<file>] [--tolerance=0.1]
 *     <report.json>...
 *
 * Without a baseline file, every fixture is listed as having no baseline entry.
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { type Baseline, changesAgainst, changesMarkdown, type Result, TOLERANCE } from "./baseline";
import { numberOption, option, positional } from "./args";

const args = process.argv.slice(2);
const files = positional(args);
if (files.length === 0) throw new Error("pass the report.json files");
const baselineFile = option(args, "baseline");
const baseline: Baseline | undefined =
  baselineFile && existsSync(baselineFile) ? await Bun.file(baselineFile).json() : undefined;
const reports: Result[][] = await Promise.all(files.map((file) => Bun.file(resolve(file)).json()));
const changes = changesAgainst(
  reports.flat(),
  baseline,
  numberOption(args, "tolerance", TOLERANCE),
);
process.stdout.write(changesMarkdown(option(args, "title") ?? "Changes", changes));
