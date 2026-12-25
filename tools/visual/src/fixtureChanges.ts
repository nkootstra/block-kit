/**
 * Prints, as Markdown, which findings of one or more compare.ts reports aren't in the fixtures'
 * baselines (fixtureBaseline.ts) and which recorded ones disappeared: what CI writes to a pull
 * request's step summary. Prints nothing when nothing changed.
 *
 *   bun tools/visual/src/fixtureChanges.ts --title=<heading> [--platform=linux] [--fixtures=<dir>]
 *     <report.json>...
 *
 * --fixtures reads the baselines from another directory, such as the base branch's.
 */
import { resolve } from "node:path";
import { option, positional } from "./args";
import type { Result } from "./baseline";
import {
  changesAgainstFixtures,
  fixtureChangesMarkdown,
  readFixtureBaselines,
} from "./fixtureBaseline";
import { FIXTURES } from "./paths";

const args = process.argv.slice(2);
const files = positional(args);
if (files.length === 0) throw new Error("pass the report.json files");
const reports: Result[][] = await Promise.all(files.map((file) => Bun.file(resolve(file)).json()));
const baselines = await readFixtureBaselines(
  resolve(option(args, "fixtures") ?? FIXTURES),
  option(args, "platform") ?? process.platform,
);
process.stdout.write(
  fixtureChangesMarkdown(
    option(args, "title") ?? "Changes",
    changesAgainstFixtures(reports.flat(), baselines),
  ),
);
